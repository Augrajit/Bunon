"""Order logic for the app, with NO Streamlit import (PLAN_V2 decision C).

The UI (app.py) only renders and collects clicks; every order action and every engine call it makes goes
through here, so a web or WhatsApp front end could later drive the same functions.

- `PlanSettings` + `compute_plans`: the planning settings and the three-plan comparison (pure, cacheable).
- `replan_after_decline`, `replan_after_reply`, `assess_news`, `analyst_toolbox`: engine calls for the
  follow-up steps, keyed on a computed `PlanBundle`.
- `OrderBook`: the order's state and timeline in the per-session `Store` (story clock, allocations,
  approvals). Every approval or rejection is also written to the decision log (`decisions.py`).
- `factory_record`: a factory's own track record from the SYNTHETIC history (labelled so).
Nothing here sends anything to a factory.
"""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Literal

import pandas as pd
from pydantic import BaseModel, ConfigDict

from bunon import agent as ag
from bunon import analyst
from bunon import attribution as at
from bunon import config as C
from bunon import decisions as dl
from bunon import loop as lp
from bunon import personas as ps
from bunon import optimizer as op
from bunon import reliability as rl
from bunon.schemas import BufferPoint, Candidate, OptimizerParams, OrderConstraints, ReplanResult
from bunon.store import EXPORTER_ROLES, FACTORY_ROLES, FLOOR_REP_ROLE, Store

DECLINE_DAY = 3  # the scripted decline and the demo replies arrive on story day 3


# --- planning settings and the three-plan comparison ---------------------------------------------------

class PlanSettings(BaseModel):
    """The manager's planning settings (sidebar). Frozen and hashable, so the UI can cache on them."""
    model_config = ConfigDict(frozen=True, extra="forbid")
    slack: int = C.PLANNED_SLACK_DAYS
    target: float = C.TARGET_P_MEET
    unproven: float = C.UNPROVEN_CAP_PCT
    dcap: float | None = C.DISTRICT_CAP_SHARE          # None = no district cap
    partial: bool = C.PARTIAL_LOTS_DEFAULT
    shocks: bool = True
    max_f: int = C.MAX_FACTORIES
    excluded: tuple[str, ...] = ()
    tol: float = C.DELIVERY_TOLERANCE_PCT
    margin: float = C.SAFETY_MARGIN_DEFAULT_PCT
    loss: float = C.DEFAULT_LOSS_ON_FAILURE_BDT

    def apply(self, order: OrderConstraints) -> tuple[OrderConstraints, OptimizerParams]:
        order = order.model_copy(update={"loss_on_failure_bdt": self.loss})
        p = op.default_params(order, planned_slack_days=self.slack, unproven_cap_pct=self.unproven,
                              max_district_share=self.dcap, max_factories=self.max_f,
                              excluded_ids=list(self.excluded), tolerance_pct=self.tol, min_buffer_pct=self.margin)
        return order, p


@dataclass
class PlanBundle:
    order: OrderConstraints
    settings: PlanSettings
    params: OptimizerParams
    cands: list[Candidate]
    comp: dict
    match: BufferPoint | None
    frontier: list[dict]
    facts: dict | None
    complete: bool = True   # False: the first answer (the three plans); the naive match, the over-cut curve and the
                            # memo's facts follow from `refine` (D41). The three plans' numbers are the same in both.

    @property
    def rec(self) -> BufferPoint:
        return self.comp["ours"].recommended

    @property
    def feasible(self) -> bool:
        return self.rec.risk is not None


def compute_plans(world: op.World, order: OrderConstraints, s: PlanSettings, n_compliant: int,
                  quick: bool = False, progress=None) -> PlanBundle:
    """Naive, naive + same buffer, and Bunon's plan, the buffer frontier, and the memo's fact sheet. With `quick`, only
    the three plans (about a third of the time, D41): `refine` adds the rest. `progress(stage, fraction)` is told as it
    goes."""
    say = progress or (lambda stage, fraction: None)
    order, p = s.apply(order)
    say("finding the candidate factories", 0.02)
    cands = op.build_candidates(world, order, p)
    say("comparing the naive plan, the naive plan with an over-cut, and Bunon's plan", 0.05)
    comp = op.compare_three(world, order, p, target_p=s.target, shocks=s.shocks, partial_lots=s.partial)
    if quick:
        say("the three plans are ready", 0.35)
        return PlanBundle(order, s, p, cands, comp, None, [], None, complete=False)
    return refine(world, PlanBundle(order, s, p, cands, comp, None, [], None, complete=False), n_compliant, say)


def refine(world: op.World, b: PlanBundle, n_compliant: int, progress=None) -> PlanBundle:
    """The rest of compute_plans after the first answer: the over-cut the naive plan needs to match Bunon's chance, the
    over-cut curve, and the memo's facts. Returns a new, complete bundle; the three plans are unchanged."""
    say = progress or (lambda stage, fraction: None)
    order, s, p, cands, comp = b.order, b.settings, b.params, b.cands, b.comp
    rec = comp["ours"].recommended
    say("how much over-cut the naive plan would need to match", 0.4)
    match = (op.baseline_to_match(world, order, p, rec.risk.p_meet_qty, shocks=s.shocks, partial_lots=s.partial)
             if rec.risk else None)
    frontier = []
    say("the over-cut curve", 0.8)
    for pt in comp["ours"].frontier:
        bb = op.solve_baseline(cands, order.subcontract_qty, p, pt.buffer_pct)
        bp = op.evaluate(bb, cands, world, s.shocks, partial_lots=s.partial) if bb.status == "optimal" else None
        frontier.append({"buffer": pt.buffer_pct, "ours": pt.risk.p_meet_qty if pt.risk else None,
                         "baseline": bp.p_meet_qty if bp else None})
    facts = ag.factsheet_for_plan(order, comp, match, cands, s.slack, s.target, n_compliant) if rec.risk else None
    say("done", 1.0)
    return PlanBundle(order, s, p, cands, comp, match, frontier, facts, complete=True)


# --- follow-up steps (engine only) --------------------------------------------------------------------

def _late_candidates(world: op.World, b: PlanBundle, excluded_id: str, days: int) -> list[Candidate]:
    p_late = b.params.model_copy(update={"excluded_ids": [excluded_id]})
    return op.build_candidates(world, b.order, p_late, as_of=C.AS_OF + timedelta(days=days))


def new_entrants(b: PlanBundle) -> list:
    """D31: candidates with no past jobs that are eligible through a vouch and a recent site visit."""
    from bunon import profiles as pf
    profs = pf.load()
    return [c for c in b.cands if c.factory_id in profs and pf.eligible_new_entrant(profs[c.factory_id])]


def trial_style(world: op.World, b: PlanBundle, factory_id: str):
    """D31: the recommended plan with ONE style given to an eligible new entrant as a trial (the smallest style it
    can take whole, within its capacity, minimum batch and the unproven cap), every other choice left to the
    optimiser at the same over-cut. Returns (style_id, BufferPoint) or None. Shown for comparison; nothing is
    chosen automatically."""
    c = next((x for x in b.cands if x.factory_id == factory_id), None)
    if c is None or not b.params.styles:
        return None
    bpct = b.rec.buffer_pct
    cap = min(c.window_capacity_risk_adj, b.params.unproven_cap_pct * sum(op.cut_qty(q, bpct) for _, q in b.params.styles))
    fits = sorted((op.cut_qty(q, bpct), s) for s, q in b.params.styles if c.min_batch <= op.cut_qty(q, bpct) <= cap)
    for _, s in fits:
        p = b.params.model_copy(update={"buffer_pct": bpct, "locked_styles": {s: factory_id}})
        plan = op.solve_mip(b.cands, b.order.subcontract_qty, p)
        if plan.status == "optimal":
            risk = op.evaluate(plan, b.cands, world, b.settings.shocks, partial_lots=b.settings.partial)
            return s, BufferPoint(buffer_pct=bpct, plan=plan, risk=risk)
    return None


def replan_after_decline(world: op.World, b: PlanBundle, days: int = DECLINE_DAY) -> tuple[ReplanResult, list]:
    """The factory with the largest allocation declines on `days`; confirmed factories are locked."""
    rp = op.replan_locked(world, b.order, b.params, b.rec, op.largest_line(b.rec), days_elapsed=days,
                          target_p=b.settings.target, shocks=b.settings.shocks, partial_lots=b.settings.partial)
    return rp, _late_candidates(world, b, rp.excluded_id, days)


def replan_after_reply(world: op.World, b: PlanBundle, factory_id: str, decision: str, qty: int | None,
                       delay: int | None, days: int = DECLINE_DAY) -> tuple[ReplanResult, list]:
    rp = op.replan_from_reply(world, b.order, b.params, b.rec, factory_id, decision, qty, delay,
                              days_elapsed=days, target_p=b.settings.target, shocks=b.settings.shocks,
                              partial_lots=b.settings.partial)
    return rp, _late_candidates(world, b, rp.excluded_id, days)


def assess_news(world: op.World, b: PlanBundle, area: str, severity: str, duration: int | None) -> dict:
    ev = op.event_from_severity(area, severity, duration)
    return op.assess_news(world, b.order, b.params, b.rec, ev, target_p=b.settings.target,
                          shocks=b.settings.shocks, partial_lots=b.settings.partial)


def analyst_toolbox(world: op.World, b: PlanBundle) -> analyst.Toolbox:
    return analyst.Toolbox(world, b.order, b.params, b.comp, b.facts, b.settings.target, b.settings.shocks,
                           b.settings.partial)


# --- a factory's own record (synthetic history) ---------------------------------------------------------

# --- The order flow for the user interfaces (D35, Step A of FRONTEND_PLAN.md) -----------------------------------------
# Streamlit (app.py) and the FastAPI layer call these same functions; neither computes anything itself. Every number
# comes from the engine; every LLM step keeps its cache, quote and placeholder rules (client passed in).

def read_email(email: str, client=None):
    """The buyer's email → order terms (quote rule; agent.parse_order)."""
    return ag.parse_order(email, C.DEMO_OWN_CAPACITY, client)


def read_reply(text: str, planned_qty: int, client=None, planned_price: float | None = None):
    return ag.parse_reply(text, planned_qty, client, planned_price=planned_price)


def read_update(text: str, planned_qty: int, client=None):
    return ag.parse_update(text, planned_qty, client)


def read_news(text: str, client=None):
    return ag.parse_news(text, client)


def plan_memo(b: PlanBundle, client=None):
    """The decision memo for the recommended plan (None when no plan is feasible)."""
    return ag.write_memo(b.facts, "initial", client) if b.facts else None


def replan_memo(b: PlanBundle, rp: ReplanResult, client=None):
    return ag.write_memo(ag.factsheet_for_replan(b.facts, rp), "replan", client) if rp.new.risk is not None else None


def ask(world: op.World, b: PlanBundle, question: str, client=None, on_step=None, should_stop=None):
    """A what-if question to the analyst (tool loop over the engine; placeholder rule). `on_step` and `should_stop`:
    progress and a time limit for the API (D41)."""
    return analyst.answer(question, analyst_toolbox(world, b), client, on_step, should_stop)


def split(world: op.World, b: PlanBundle, offers: list) -> tuple:
    """The best split over the factories that said yes (loop.split_from_offers)."""
    return lp.split_from_offers(world, b, list(offers))


@dataclass(frozen=True)
class ForecastView:
    """Everything the follow-up step shows after the daily updates: one forecast per updated factory (furthest behind
    first), the last rescue day and the factory that could still help, and the rescue options for the factory
    furthest behind, all scored with every update."""
    forecasts: list
    last_day: int | None
    last_by: str | None
    options: list
    point: BufferPoint
    cands: list
    # D52, for the screen only: the loss expected even with every updated factory on target, and, when unstarted styles
    # exist but no move is offered, the outside factory with the most room
    normal_loss_bdt: float | None = None
    move_room: dict | None = None


def _normal_loss(world: op.World, b: PlanBundle, pt: BufferPoint, cands: list, fc) -> float | None:
    """The same simulation with every updated factory making all its planned pieces: the short pieces and rejects
    expected anyway, so they are not blamed on the delay."""
    if not fc.whole_styles:
        return None
    qty = {ln.factory_id: ln.qty for ln in pt.plan.lines if ln.factory_id in fc.projections}
    return op.quality_cost_bdt(lp._risk_with(world, b, pt, cands, qty), b.params)


def _move_room(world: op.World, b: PlanBundle, pt: BufferPoint, fc, opts: list, excl: set, last_by: str | None) -> dict | None:
    if fc.shortfall <= 0 or not fc.whole_styles or any(o.kind == "move" and o.allowed for o in opts):
        return None
    left = lp.unstarted_styles(pt, fc.factory_id, fc.pieces_done)
    if not left:
        return None
    p = b.params.model_copy(update={"excluded_ids": sorted(set(b.params.excluded_ids) | set(excl))})
    room = {c.factory_id: c.window_capacity_risk_adj
            for c in op.build_candidates(world, b.order, p, as_of=C.AS_OF + timedelta(days=fc.day))}
    if not room:
        return None
    f = last_by if last_by in room else max(sorted(room), key=room.get)
    total = sum(q for _, q in left)
    return {"factory_id": f, "room": int(room[f]), "styles": [s for s, _ in left], "pieces": int(total)} \
        if room[f] < total else None


def forecast_view(world: op.World, b: PlanBundle, offers: list, updates: list) -> ForecastView:
    res, cands = split(world, b, offers)
    pt = res.recommended
    declined = [o.factory_id for o in offers if o.decision == "reject"]
    fcs = lp.forecast_from_updates(world, b, pt, cands, list(updates))
    fc = fcs[0]
    excl = {ln.factory_id for ln in pt.plan.lines} | set(declined)
    if b.params.styles:  # whole styles: the last day an outside factory can still take an unstarted style whole
        last, last_by = lp.last_style_rescue_day(world, b, pt, fc, excl, today=fc.day)
    else:
        last, last_by = lp.last_rescue_day(world, b, fc.order_shortfall, excl, today=fc.day)
    opts = lp.rescue_options(world, b, pt, cands, fc, declined, fc.day)
    return ForecastView(fcs, last, last_by, opts, pt, cands, _normal_loss(world, b, pt, cands, fc),
                        _move_room(world, b, pt, fc, opts, excl, last_by))


def _short_styles(v: ForecastView) -> str | None:
    fc = v.forecasts[0]
    rows = [(f, s, got, v.point.plan.style_qty.get(s, 0)) for f, s, got, _ in lp.projected_by_style(v.point, fc.projections)]
    return "; ".join(f"{s} at {f} ({got:,} of {q:,})" for f, s, got, q in rows if got < q) or None


def warning(b: PlanBundle, v: ForecastView, updates: list, prev_p: float | None, factory_count: int | None = None,
            client=None):
    """The warning text (warning_v1, placeholder rule; template fallback). `factory_count`: the factory's own count the
    same day when the forecast uses the floor representative's (D35: the facts then say who counted)."""
    fc = v.forecasts[0]
    delay = next((u.delay_days for u in updates if u.factory_id == fc.factory_id), None)
    target = b.settings.target
    short_styles, short_cost = None, None
    if fc.whole_styles:
        short_styles = _short_styles(v)
        short_cost = next((o.quality_cost_bdt for o in v.options if o.kind == "accept_shortfall"), None)
    fs = ag.warning_facts(fc, delay, target, v.last_day, OrderBook.date_of(v.last_day) if v.last_day is not None else None,
                          v.last_by, lp.warning_level(fc, target, prev_p), prev_p, short_styles, short_cost, factory_count)
    return ag.write_warning(fs, client)


def brief(v: ForecastView, mismatch: bool, client=None, *, loss=None, above: bool = False):
    """The short "What it means" box for whole styles (brief_v1): one decision line and at most two bullets, no
    numbers. Which option is cheapest without the buyer is decided by code, not the LLM. `loss` (outlook.Losses, D52): when
    it names no winner, or no move can be offered, the box is written by code, so no AI text can name one. `above`: the
    floor count is higher than the factory's own (the AI's facts only know "fewer")."""
    fc = v.forecasts[0]
    if loss is not None and (above or loss.verdict in ("same", "depends", "none") or v.move_room is not None):
        return ag.code_brief(loss, v.move_room is not None, mismatch, above)
    own = [o for o in v.options if o.allowed and o.quality_cost_bdt is not None and o.kind != "renegotiate_date"]
    cheapest = min(own, key=lambda o: (o.cost_delta_bdt or 0.0) + o.quality_cost_bdt).title if own else None
    buyer = any(o.kind == "renegotiate_date" and o.allowed for o in v.options)
    fs = ag.brief_facts(fc, v.last_day, OrderBook.date_of(v.last_day) if v.last_day is not None else None, mismatch,
                        cheapest, buyer)
    return ag.write_brief(fs, client)


def order_message(order: OrderConstraints, kind: str, extra: int, total: int, language: str, template: str,
                  styles: tuple = (), client=None):
    """A message to a factory (request / rescue / overtime) under the placeholder rule; template fallback."""
    fs = ag.message_facts(kind, order, extra=extra, total=total, styles=styles)
    return ag.write_message(kind, fs, language, template, client)


def suggest_cause(delay, events: list, client=None, fabric=None):
    """The AI's suggestion under the code rules; with `fabric` (attribution.FabricEvidence, D45) a stated fabric cause
    is checked against the challans: 'our side (exporter)' only if one shows the fabric late."""
    res = ag.suggest_attribution(delay, list(events), client)
    res.category, res.notes = at.apply_fabric_rule(res.category, res.notes, fabric)
    res.category, res.notes = at.apply_power_rule(res.category, res.notes, delay.cause_quote or delay.update_text)
    return res


def factory_record(history: pd.DataFrame, factory_id: str) -> dict:
    """What a factory sees about itself. Source: the SYNTHETIC history only (labelled so in the UI);
    platform-verified records start with the track-record milestone."""
    h = history[history["factory_id"] == factory_id]
    offers = len(h)
    jobs = rl.clean_jobs(h) if offers else h
    n = len(jobs)
    if not n:
        return {"offers": offers, "jobs": 0, "accept_rate": None, "on_time_rate": None, "full_rate": None,
                "qc_pass_rate": None, "source": "synthetic_history"}
    rej = pd.to_numeric(jobs.get("qc_rejected_qty"), errors="coerce").fillna(0)
    deliv = jobs["delivered_qty"].astype(float)
    return {"offers": offers, "jobs": n, "accept_rate": n / offers if offers else None,
            "on_time_rate": float((jobs["delay_days"] <= 0).mean()),
            "full_rate": float((jobs["fill"] >= C.FULL_FILL_THRESHOLD).mean()),
            "qc_pass_rate": float(1 - rej.sum() / deliv.sum()) if deliv.sum() else None,
            "source": "synthetic_history"}


def order_from_intake(intake, total: int, own: int, deadline: date, fob: float | None, penalty: float | None,
                      aql: float | None, styles=None) -> OrderConstraints:
    """The order the human confirmed: their form values, plus the text fields and quotes that passed the
    intake checks (unverified fields stay empty). `styles`: a programme's styles from its delivery orders
    (code-parsed, SPEC.md D30); they then set the subcontracted quantity."""
    def ok(name):
        f = intake.fields.get(name)
        return f.value if f is not None and f.status == "ok" else None
    return OrderConstraints(
        total_qty=int(total), own_capacity_qty=int(own), deadline=deadline, delivery_point=ok("delivery_terms"),
        fabric=ok("fabric"), gsm=ok("gsm"), quality_aql=aql or None, fob_usd_per_piece=fob or None,
        late_penalty_pct_per_week=penalty or None, penalty_text=ok("penalty_text"),
        compliance_required=ok("compliance_required") or ["RSC", "BSCI"],
        source_spans={k: v.source_span for k, v in intake.fields.items() if v.status == "ok" and v.source_span},
        styles=list(styles or []))


def reply_terms(res) -> tuple[int | None, int | None]:
    """Quantity and delay from a parsed reply, only where the quote check passed."""
    return (res.quantity.value if res.quantity.status == "ok" else None,
            res.delay_days.value if res.delay_days.status == "ok" else None)


def _require_exporter(role: str, what: str) -> None:
    if role not in EXPORTER_ROLES:
        raise PermissionError(f"only an exporter role can {what} (got {role!r})")


def _require_factory(role: str, what: str) -> None:
    if role not in FACTORY_ROLES:
        raise PermissionError(f"only a factory role can {what} (got {role!r})")


FACTORY_FORM = "factory_form"  # messages.draft_of for text a factory typed into the app's form (no LLM involved)
REGISTER_PHOTO = "register_photo"  # D43: a register page confirmed field by field by a person (no LLM reads it again)
TYPED_SOURCES = (FACTORY_FORM, REGISTER_PHOTO)


def settle_decision(decision: str, qty: int | None, delay: int | None, requested: int) -> str:
    """The code settles the decision (same rule as agent.validate_reply): a yes with fewer pieces or a delay is a
    counter-offer; zero pieces is a rejection."""
    if decision == "reject" or qty == 0:
        return "reject"
    if decision == "accept" and ((qty is not None and qty < requested) or (delay or 0) > 0):
        return "counter"
    return decision


# --- the order's state and timeline ------------------------------------------------------------------------

class OrderBook:
    """One visitor's orders, approvals and timeline. Roles only, never names."""

    def __init__(self, store: Store):
        self.store = store

    # orders and the story clock
    def confirm_order(self, order: OrderConstraints, role: str, s: PlanSettings, intake_source: str | None,
                      buyer: str | None = None) -> str:
        _require_exporter(role, "confirm an order")
        digest = hashlib.sha1(order.model_dump_json().encode()).hexdigest()[:6]
        n = sum(1 for _ in self.store.order_ids())
        order_id = f"ORD-{C.AS_OF:%y%m%d}-{digest}-{n + 1}"  # a re-confirm is a new order on day 0
        self.store.insert_order({
            "order_id": order_id, "created_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "buyer": buyer, "product": order.product, "total_qty": order.total_qty,
            "own_capacity_qty": order.own_capacity_qty, "subcontract_qty": order.subcontract_qty,
            "order_date": C.AS_OF.isoformat(), "deadline": order.deadline.isoformat(), "tolerance_pct": s.tol,
            "safety_margin_pct": s.margin, "loss_on_failure_bdt": s.loss,
            "quality_terms": f"AQL {order.quality_aql}" if order.quality_aql else None,
            "source_spans": json.dumps(order.source_spans), "order_json": order.model_dump_json(),
            "status": "confirmed", "story_day": 0})
        summary = (f"{order.total_qty:,} pcs, own {order.own_capacity_qty:,}, subcontract {order.subcontract_qty:,}, "
                   f"deadline {order.deadline:%d %b %Y}")
        self._event(order_id, "order_confirmed", summary, role,
                    payload={"intake": intake_source, "quoted_fields": sorted(order.source_spans)})
        dl.log_decision("order", "confirmed", role, None, summary)
        return order_id

    def order(self, order_id: str) -> OrderConstraints:
        return OrderConstraints.model_validate_json(self.store.order(order_id)["order_json"])

    def day(self, order_id: str) -> int:
        return int(self.store.order(order_id)["story_day"])

    @staticmethod
    def date_of(day: int) -> date:
        return Store.story_date(C.AS_OF, day)

    def advance_to(self, order_id: str, day: int, reason: str, role: str | None = None) -> int:
        """Move the story clock forward (never back) and log why."""
        now = self.day(order_id)
        if day > now:
            self.store.set_order(order_id, story_day=day)
            self._event(order_id, "clock", f"Day {day}: {reason}", role, day=day)
        return max(day, now)

    # plans and approvals
    def propose(self, order_id: str, point: BufferPoint, label: str) -> int:
        """Record a proposed allocation once per plan id (re-renders do not duplicate it)."""
        found = self.store.find_allocation(order_id, point.plan.plan_id)
        if found:
            return found["version"]
        lines = [{"factory_id": ln.factory_id, "qty": ln.qty, "unit_price_bdt": ln.unit_price_bdt}
                 for ln in point.plan.lines]
        v = self.store.add_allocation(order_id, point.plan.plan_id, label, lines,
                                      point.risk.p_meet_qty if point.risk else None, point.plan.cost_total,
                                      self.day(order_id))
        self._event(order_id, "plan_proposed", f"{label}: {len(lines)} factories, "
                    f"{point.plan.total_allocated:,} pcs", None, subject=point.plan.plan_id)
        return v

    def decide(self, order_id: str, step: str, point: BufferPoint, label: str,
               decision: Literal["approved", "rejected"], role: str, summary: str) -> None:
        """A human approves or rejects a plan. Nothing is sent: approval only unlocks the draft text."""
        _require_exporter(role, ("approve" if decision == "approved" else "reject") + " a plan")
        v = self.propose(order_id, point, label)
        self.store.set_allocation_status(order_id, v, decision, role)
        self._event(order_id, f"plan_{decision}", f"{label} {decision} ({summary})", role,
                    subject=point.plan.plan_id)
        dl.log_decision(step, decision, role, point.plan.plan_id, summary)

    def record_steer(self, order_id: str | None, instruction: str, accepted: list[dict], role: str) -> None:
        """A manager applied plain-language changes to the planning settings (the values were quoted from
        their own words and checked in agent.steer)."""
        _require_exporter(role, "change the planning settings")
        summary = f"{instruction} -> " + "; ".join(f"{a['field']}={a['value']}" for a in accepted)
        if order_id is not None:
            self._event(order_id, "settings_changed", summary, role, payload={"accepted": accepted})
        dl.log_decision("steer", "confirmed", role, None, summary)

    def timeline(self, order_id: str) -> list[dict]:
        return self.store.events(order_id)

    # --- the loop: sourcing round -------------------------------------------------------------------
    def draft_round(self, order_id: str, b: PlanBundle, pf: ps.PersonaFile, client=None) -> list[dict]:
        """Create the sourcing round's request drafts once. Not sent. With an LLM client, each draft is written by
        the LLM under the placeholder rule (`agent.write_message`; numbers from the plan); otherwise, or if the
        LLM's draft fails the checks, the deterministic template."""
        self.record_persona_choices(pf)
        if not self.store.rows("sourcing_rounds", order_id):
            reqs = lp.sourcing_list(b)
            lang = {p.factory_id: p.language for p in pf.personas}
            day = self.day(order_id)
            self.store.insert("sourcing_rounds", {
                "round_id": f"{order_id}-R1", "order_id": order_id, "story_day": day,
                "factory_ids": json.dumps([r.factory_id for r in reqs]),
                "requested_qty": json.dumps({r.factory_id: r.qty for r in reqs}),
                "requested_date": json.dumps({r.factory_id: r.finish_by.isoformat() for r in reqs})})
            for r in reqs:
                language = lang.get(r.factory_id, "English")
                text, source = lp.draft_request(r, language, b.order), "template"
                if client is not None:
                    fs = ag.message_facts("request", b.order, qty=r.qty, finish_by=r.finish_by, styles=r.styles)
                    d = ag.write_message("request", fs, language, text, client)
                    text, source = d.text, ("llm" if d.source != "template" else "template")
                self.store.insert("messages", {
                    "msg_id": f"{order_id}:req-{r.factory_id}", "order_id": order_id, "factory_id": r.factory_id,
                    "direction": "out", "kind": "request", "text": text,
                    "language": language, "draft_of": source, "story_day": day, "is_simulated": 0})
            self._event(order_id, "requests_drafted", f"{len(reqs)} request drafts ready for approval", None)
        return [m for m in self.store.messages(order_id) if m["kind"] == "request"]

    def requests(self, order_id: str) -> dict[str, dict]:
        r = self.store.rows("sourcing_rounds", order_id)
        if not r:
            return {}
        qty, when = json.loads(r[0]["requested_qty"]), json.loads(r[0]["requested_date"])
        return {f: {"qty": qty[f], "finish_by": when[f]} for f in json.loads(r[0]["factory_ids"])}

    def approve_round(self, order_id: str, role: str) -> None:
        """A human approves the drafts; only then are they 'sent' (shown in the factories' in-app inbox)."""
        _require_exporter(role, "approve and send requests")
        drafts = [m["msg_id"] for m in self.store.messages(order_id)
                  if m["kind"] == "request" and m["sent_day"] is None]
        if not drafts:
            return
        d = self.day(order_id)
        self.store.update_messages(order_id, drafts, approved_by_role=role, approved_day=d, sent_day=d)
        self._event(order_id, "requests_sent", f"{len(drafts)} requests approved and sent in the app", role)

    def round_sent(self, order_id: str) -> bool:
        msgs = [m for m in self.store.messages(order_id) if m["kind"] == "request"]
        return bool(msgs) and all(m["sent_day"] is not None for m in msgs)

    def receive(self, order_id: str, pf: ps.PersonaFile, kind: str, factory_ids: list[str]) -> list[dict]:
        """Simulated factories answer: persona messages of this kind up to today's story day become inbound
        messages (labelled simulated). Returns the new ones."""
        msgs = self.store.messages(order_id)
        d, have = self.day(order_id), {m["msg_id"] for m in msgs}
        own = {m["factory_id"] for m in msgs if m["kind"] == kind and m["draft_of"] == FACTORY_FORM}
        lang = {p.factory_id: p.language for p in pf.personas}
        new = []
        for fid in factory_ids:
            if fid in own:  # the factory answered for itself in the app: its scripted message is not used
                continue
            for m in ps.messages_for(pf, fid, kind):
                mid = f"{order_id}:{m.msg_id}"
                if m.story_day <= d and mid not in have:
                    row = {"msg_id": mid, "order_id": order_id, "factory_id": fid, "direction": "in", "kind": kind,
                           "text": m.text, "language": lang.get(fid), "story_day": m.story_day, "is_simulated": 1,
                           "draft_of": "placeholder" if m.placeholder else None}
                    self.store.insert("messages", row)
                    new.append(row)
        if new:
            self._event(order_id, f"{kind}_received", f"{len(new)} message(s) from simulated factories", None,
                        source="simulated_persona", payload={"msg_ids": [r["msg_id"] for r in new]})
        return new

    def record_offer(self, order_id: str, msg: dict, res) -> None:
        qty, delay = reply_terms(res)
        self.store.insert("offers", {
            "offer_id": f"{order_id}:offer-{msg['factory_id']}", "order_id": order_id, "msg_id": msg["msg_id"],
            "factory_id": msg["factory_id"], "decision": res.decision or "none", "qty": qty,
            "price_bdt_per_piece": res.price.value if res.price.status == "ok" else None,
            "ship_date": res.ship_date.value.isoformat() if res.ship_date.status == "ok" else None,
            "conditions": json.dumps([{"text": c.value, "quote": c.source_span, "status": c.status}
                                      for c in res.conditions], ensure_ascii=False),
            "quotes": json.dumps({"decision": res.decision_span, "qty": res.quantity.source_span,
                                  "delay": res.delay_days.source_span, "price": res.price.source_span,
                                  "ship_date": res.ship_date.source_span}, ensure_ascii=False),
            "parse_status": res.meta.source if res.meta else "unavailable", "story_day": msg["story_day"]})
        if delay is not None:
            self.store.insert("progress_updates", {
                "update_id": f"{order_id}:offer-delay-{msg['factory_id']}", "order_id": order_id,
                "factory_id": msg["factory_id"], "story_day": msg["story_day"], "text": msg["text"],
                "delay_days": delay, "is_simulated": 1, "parse_status": "from offer"})

    # --- the factory side (phone view): numbers the factory types itself, so no LLM reads them -------------
    def factory_reply(self, order_id: str, factory_id: str, decision: str, qty: int | None, delay_days: int | None,
                      text: str, role: str) -> str:
        """A factory answers a request it was sent. Returns the decision the code settled."""
        _require_factory(role, "answer a request")
        req = self.requests(order_id).get(factory_id)
        sent = any(m["kind"] == "request" and m["factory_id"] == factory_id and m["sent_day"] is not None
                   for m in self.store.messages(order_id))
        if req is None or not sent:
            raise ValueError(f"{factory_id} has no request to answer")
        if decision not in ("accept", "reject", "counter"):
            raise ValueError(f"unknown decision {decision!r}")
        if (qty is not None and qty < 0) or (delay_days is not None and delay_days < 0):
            raise ValueError("pieces and days late cannot be negative")
        done = next((o for o in self.store.rows("offers", order_id) if o["factory_id"] == factory_id), None)
        if done is not None:
            return done["decision"]
        decision = settle_decision(decision, qty, delay_days, req["qty"])
        d = self.day(order_id)
        mid = f"{order_id}:form-offer-{factory_id}"
        self.store.insert("messages", {"msg_id": mid, "order_id": order_id, "factory_id": factory_id,
                                       "direction": "in", "kind": "offer_reply", "author_role": role,
                                       "text": text.strip() or f"{decision}", "draft_of": FACTORY_FORM,
                                       "story_day": d, "is_simulated": 0})
        self.store.insert("offers", {
            "offer_id": f"{order_id}:offer-{factory_id}", "order_id": order_id, "msg_id": mid,
            "factory_id": factory_id, "decision": decision, "qty": None if decision == "reject" else qty,
            "conditions": "[]", "quotes": "{}", "parse_status": "typed by factory", "story_day": d})
        if delay_days and decision != "reject":
            self.store.insert("progress_updates", {
                "update_id": f"{order_id}:offer-delay-{factory_id}", "order_id": order_id, "factory_id": factory_id,
                "story_day": d, "text": text, "delay_days": delay_days, "is_simulated": 0,
                "parse_status": "from offer"})
        self._event(order_id, "offer_reply_received", f"{factory_id} answered in the app: {decision}", role,
                    subject=factory_id)
        return decision

    # --- D43: records confirmed from a photo (or typed): a register page, fabric received ------------------------------
    def register_update(self, order_id: str, factory_id: str, pieces_done: int, workers_present: int | None,
                        workers_planned: int | None, line: str, note: str, role: str, register_date: date,
                        photo_sha256: str | None = None) -> str:
        """A page of the factory's own production register, read from a photo and CONFIRMED field by field by an
        exporter role (or the floor representative) in the app, becomes that factory's daily update: the same row the
        factory's typed form writes, marked as from its register. The forecast and the floor-count check use it as
        they use any factory update. Nothing reaches here unconfirmed."""
        if role not in EXPORTER_ROLES and role != FLOOR_REP_ROLE:
            raise PermissionError(f"only an exporter role or the floor representative confirms a register page (got {role!r})")
        if factory_id not in self.requests(order_id):
            raise ValueError(f"{factory_id} has no work on this order")
        if pieces_done < 0 or (workers_present or 0) < 0 or (workers_planned or 0) < 0:
            raise ValueError("counts cannot be negative")
        day = (register_date - C.AS_OF).days
        if day < 0 or day > self.day(order_id):
            raise ValueError(f"the register's date ({register_date:%d %b %Y}) is not between the order date and today "
                             f"(day {self.day(order_id)})")
        uid = f"{order_id}:register-{factory_id}-day{day}"
        if any(u["update_id"] == uid for u in self.store.rows("progress_updates", order_id)):
            raise ValueError(f"a register page for {factory_id} on day {day} is already recorded")
        att = (f", {workers_present} of {workers_planned} workers present" if workers_present is not None
               and workers_planned else "")
        text = (f"Register page{f' ({line.strip()})' if line.strip() else ''}: {pieces_done:,} pieces finished{att}"
                + (f": {note.strip()}" if note.strip() else ""))
        self.store.insert("messages", {"msg_id": uid, "order_id": order_id, "factory_id": factory_id,
                                       "direction": "in", "kind": "progress_update", "author_role": role, "text": text,
                                       "draft_of": REGISTER_PHOTO, "story_day": day, "is_simulated": 0})
        self.store.insert("progress_updates", {
            "update_id": uid, "order_id": order_id, "factory_id": factory_id, "story_day": day, "text": text,
            "pieces_done_cum": pieces_done, "delay_days": None, "cause_text": note.strip() or None,
            "quotes": json.dumps({"photo_sha256": photo_sha256}), "parse_status": "register photo, confirmed",
            "is_simulated": 0, "workers_present": workers_present, "workers_planned": workers_planned,
            "reporter": "factory"})
        self._event(order_id, "register_confirmed", f"{factory_id}'s register page for day {day} confirmed: "
                    f"{pieces_done:,} pieces", role, subject=factory_id, day=self.day(order_id),
                    payload={"photo_sha256": photo_sha256})
        return uid

    def record_fabric_receipt(self, order_id: str, factory_id: str, received_date: date, challan_no: str,
                              rows: list[dict], role: str, photo_sha256: str | None = None,
                              date_as_written: str | None = None) -> int:
        """Fabric the exporter delivered to a factory, from a challan (typed, or read from a photo and confirmed field
        by field). One row per style and colour line. Exporter roles only."""
        _require_exporter(role, "record fabric received")
        if factory_id not in self.requests(order_id):
            raise ValueError(f"{factory_id} has no work on this order")
        if not rows:
            raise ValueError("a challan needs at least one row")
        day = (received_date - C.AS_OF).days
        if day > self.day(order_id):
            raise ValueError(f"the challan's date ({received_date:%d %b %Y}) is after today (day {self.day(order_id)})")
        n0 = len(self.store.rows("fabric_receipts", order_id))
        for i, r in enumerate(rows):
            kg, rolls = float(r["kg"]), (int(r["rolls"]) if r.get("rolls") is not None else None)
            if kg <= 0 or (rolls is not None and rolls < 0):
                raise ValueError("kg must be above 0 and rolls cannot be negative")
            self.store.insert("fabric_receipts", {
                "receipt_id": f"{order_id}:fabric-{n0 + i + 1}", "order_id": order_id, "factory_id": factory_id,
                "received_date": received_date.isoformat(), "story_day": day, "challan_no": challan_no.strip() or None,
                "style": str(r["style"]).upper(), "colour": (r.get("colour") or "").strip() or None, "rolls": rolls,
                "kg": kg, "source": "photo, confirmed" if photo_sha256 else "typed", "photo_sha256": photo_sha256,
                "confirmed_by_role": role, "date_as_written": (date_as_written or "").strip() or None})
        total = sum(float(r["kg"]) for r in rows)
        self._event(order_id, "fabric_received", f"Fabric to {factory_id}: {total:,.1f} kg in {len(rows)} line(s)"
                    + (f", challan {challan_no.strip()}" if challan_no.strip() else ""), role, subject=factory_id,
                    payload={"photo_sha256": photo_sha256})
        return len(rows)

    def fabric_status(self, order_id: str, booking: dict[str, tuple[str, float]], needed_by_day: int) -> list[dict]:
        """Fabric received against the delivery orders' booking, per style (code): `booking` maps style -> (factory,
        booked kg). Short, over (above FABRIC_OVER_RECEIPT_PCT, a placeholder), late (after `needed_by_day`), or on
        the wrong factory are flagged."""
        got: dict[str, list[dict]] = {}
        for r in self.store.rows("fabric_receipts", order_id):
            got.setdefault(r["style"], []).append(r)
        out = []
        for style, (fid, booked) in sorted(booking.items()):
            rs = got.get(style, [])
            kg = sum(r["kg"] for r in rs)
            flags = []
            if not rs:
                flags.append("not received")
            elif kg < booked - 1e-6:
                flags.append(f"short by {booked - kg:,.1f} kg")
            elif kg > booked * (1 + C.FABRIC_OVER_RECEIPT_PCT):
                flags.append(f"{kg - booked:,.1f} kg above the booking")
            if any(r["story_day"] > needed_by_day for r in rs):
                flags.append(f"received after day {needed_by_day}")
            if any(r["factory_id"] != fid for r in rs):
                flags.append(f"some went to {', '.join(sorted({r['factory_id'] for r in rs if r['factory_id'] != fid}))}, "
                             f"not {fid}")
            out.append({"style": style, "factory_id": fid, "booked_kg": round(booked, 1), "received_kg": round(kg, 1),
                        "rolls": sum(r["rolls"] or 0 for r in rs), "last_day": max((r["story_day"] for r in rs), default=None),
                        "status": "; ".join(flags) or "received in full"})
        for style in sorted(set(got) - set(booking)):
            out.append({"style": style, "factory_id": got[style][0]["factory_id"], "booked_kg": 0.0,
                        "received_kg": round(sum(r["kg"] for r in got[style]), 1),
                        "rolls": sum(r["rolls"] or 0 for r in got[style]),
                        "last_day": max(r["story_day"] for r in got[style]), "status": "not on the plan"})
        return out

    def factory_form(self, order_id: str, factory_id: str) -> dict:
        """D46: what the factory's daily-update form starts from: its pieces on this order, its latest update (its own
        or one the exporter recorded; never the floor representative's count), and whether today's is already posted."""
        req = self.requests(order_id).get(factory_id)
        if req is None:
            raise ValueError(f"{factory_id} has no work on this order")
        d = self.day(order_id)
        ups = sorted((u for u in self.store.rows("progress_updates", order_id)
                      if u["factory_id"] == factory_id and u["reporter"] != "floor_rep"
                      and u["parse_status"] != "from offer"), key=lambda u: u["story_day"])
        last = ups[-1] if ups else None
        mid = f"{order_id}:form-update-{factory_id}-day{d}"
        return {"day": d, "pieces_planned": int(req["qty"]),
                "posted_today": any(m["msg_id"] == mid for m in self.store.messages(order_id)),
                "last_day": last["story_day"] if last else None,
                "last_pieces": last["pieces_done_cum"] if last else None,
                "workers_planned": last["workers_planned"] if last else None}

    def factory_update(self, order_id: str, factory_id: str, pieces_done: int, delay_days: int, cause_text: str,
                       role: str, workers_present: int | None = None, workers_planned: int | None = None) -> None:
        """A factory posts its daily update in the app (once per factory per story day)."""
        _require_factory(role, "post a daily update")
        if factory_id not in self.requests(order_id):
            raise ValueError(f"{factory_id} has no work on this order")
        if pieces_done < 0 or delay_days < 0:
            raise ValueError("pieces and days late cannot be negative")
        d = self.day(order_id)
        mid = f"{order_id}:form-update-{factory_id}-day{d}"
        if any(m["msg_id"] == mid for m in self.store.messages(order_id)):
            return
        cause = cause_text.strip() or None
        att = (f", {workers_present} of {workers_planned} workers present" if workers_present is not None
               and workers_planned else "")
        text = f"{pieces_done:,} pieces finished{att}" + (f", {delay_days} days late" if delay_days else ", on time")             + (f": {cause}" if cause else "")
        self.store.insert("messages", {"msg_id": mid, "order_id": order_id, "factory_id": factory_id,
                                       "direction": "in", "kind": "progress_update", "author_role": role,
                                       "text": text, "draft_of": FACTORY_FORM, "story_day": d, "is_simulated": 0})
        self.store.insert("progress_updates", {
            "update_id": mid, "order_id": order_id, "factory_id": factory_id, "story_day": d, "text": text,
            "pieces_done_cum": pieces_done, "delay_days": delay_days, "cause_text": cause, "cause_category": cause,
            "quotes": "{}", "parse_status": "typed by factory", "is_simulated": 0,
            "workers_present": workers_present, "workers_planned": workers_planned})
        self._event(order_id, "progress_update_received", f"{factory_id} posted an update in the app", role,
                    subject=factory_id)

    def offer_terms(self, order_id: str) -> list[lp.OfferTerms]:
        offers = {o["factory_id"]: o for o in self.store.rows("offers", order_id)}
        delays = {u["factory_id"]: u["delay_days"] for u in self.store.rows("progress_updates", order_id)
                  if u["parse_status"] == "from offer"}
        out = []
        for f, r in self.requests(order_id).items():
            o = offers.get(f)
            delay = delays.get(f)
            if o and o["ship_date"] and o["decision"] != "reject":
                # a stated ship date after the asked finish date is a delay, counted in days by code
                late = (date.fromisoformat(o["ship_date"]) - date.fromisoformat(r["finish_by"])).days
                if late > 0 and (delay or 0) < late:
                    delay = late
            out.append(lp.OfferTerms(f, o["decision"] if o else "none", o["qty"] if o else None, delay, r["qty"],
                                     o["price_bdt_per_piece"] if o else None))
        return out

    # --- the loop: follow-up, rescue, QC, record ------------------------------------------------------
    def record_update(self, order_id: str, msg: dict, res) -> None:
        self.store.insert("progress_updates", {
            "update_id": msg["msg_id"], "order_id": order_id, "factory_id": msg["factory_id"],
            "story_day": msg["story_day"], "text": msg["text"],
            "pieces_done_cum": res.pieces_done.value if res.pieces_done.status == "ok" else None,
            "delay_days": res.delay_days.value if res.delay_days.status == "ok" else None,
            "cause_text": res.cause.source_span if res.cause.status == "ok" else None,
            "cause_category": res.cause.value if res.cause.status == "ok" else None,
            "quotes": json.dumps({"pieces_done": res.pieces_done.source_span, "delay": res.delay_days.source_span,
                                  "workers_present": res.workers_present.source_span,
                                  "workers_planned": res.workers_planned.source_span}, ensure_ascii=False),
            "workers_present": res.workers_present.value if res.workers_present.status == "ok" else None,
            "workers_planned": res.workers_planned.value if res.workers_planned.status == "ok" else None,
            "parse_status": res.meta.source if res.meta else "unavailable", "is_simulated": 1})

    def floor_report(self, order_id: str, factory_id: str, pieces_done: int, workers_present: int | None,
                     workers_planned: int | None, note: str, role: str) -> None:
        """D31: the exporter's floor representative posts the day's count from inside the factory (typed numbers,
        no LLM). The forecast prefers it over the factory's own report. D52: a later count on the same day corrects the
        earlier one: both stay in the store and on the timeline, and everything is recalculated from the latest. The
        same count twice is one count; no correction once a rescue was chosen from today's count."""
        if role != FLOOR_REP_ROLE:
            raise PermissionError(f"only the {FLOOR_REP_ROLE.lower()} posts a floor report (got {role!r})")
        if factory_id not in self.requests(order_id):
            raise ValueError(f"{factory_id} has no work on this order")
        if pieces_done < 0 or (workers_present or 0) < 0 or (workers_planned or 0) < 0:
            raise ValueError("counts cannot be negative")
        alloc = self.approved_allocation(order_id)
        given = next((int(ln["qty"]) for ln in (alloc["lines"] if alloc else []) if ln["factory_id"] == factory_id), None)
        if given is not None and pieces_done > given:
            raise ValueError(f"{factory_id} was given {given:,} pieces, so it cannot have finished {pieces_done:,}; "
                             "check the count")
        d = self.day(order_id)
        today = [u for u in self.store.rows("progress_updates", order_id) if u["reporter"] == "floor_rep"
                 and u["factory_id"] == factory_id and u["story_day"] == d]
        last = today[-1] if today else None
        if last is not None and (last["pieces_done_cum"], last["workers_present"], last["workers_planned"]) == \
                (pieces_done, workers_present, workers_planned):
            return
        if last is not None and self.chosen_rescue(order_id) is not None:
            raise ValueError("a rescue was already chosen from today's count, so it can no longer be corrected")
        uid = f"{order_id}:floor-{factory_id}-day{d}" + (f"-{len(today) + 1}" if today else "")
        att = (f", {workers_present} of {workers_planned} workers present" if workers_present is not None
               and workers_planned else "")
        text = f"{pieces_done:,} pieces counted on the floor{att}" + (f": {note.strip()}" if note.strip() else "")
        self.store.insert("progress_updates", {
            "update_id": uid, "order_id": order_id, "factory_id": factory_id, "story_day": d, "text": text,
            "pieces_done_cum": pieces_done, "delay_days": None, "cause_text": note.strip() or None,
            "quotes": "{}", "parse_status": "floor representative", "is_simulated": 0,
            "workers_present": workers_present, "workers_planned": workers_planned, "reporter": "floor_rep"})
        self._event(order_id, "floor_report_posted" if last is None else "floor_report_corrected",
                    f"floor representative counted {pieces_done:,} at {factory_id}" if last is None else
                    f"floor representative corrected the count at {factory_id}: {last['pieces_done_cum']:,} -> {pieces_done:,}",
                    role, subject=factory_id)

    def report_mismatches(self, order_id: str) -> list[dict]:
        """D31: where the floor representative and the factory both reported on the same day, every difference in
        pieces above REPORT_MISMATCH_PCT (placeholder) of the larger count. Both are shown; nobody is overruled."""
        rows = [u for u in self.store.rows("progress_updates", order_id)
                if u["parse_status"] != "from offer" and u["pieces_done_cum"] is not None]
        latest = {(u["factory_id"], u["story_day"]): i for i, u in enumerate(rows) if u["reporter"] == "floor_rep"}
        rows = [u for i, u in enumerate(rows) if u["reporter"] != "floor_rep"   # D52: a corrected count replaces the
                or latest[(u["factory_id"], u["story_day"])] == i]              # earlier one the same day
        out = []
        for u in rows:
            if u["reporter"] != "floor_rep":
                continue
            for f in rows:
                if f["reporter"] != "floor_rep" and f["factory_id"] == u["factory_id"] and \
                        f["story_day"] == u["story_day"]:
                    big = max(u["pieces_done_cum"], f["pieces_done_cum"], 1)
                    diff = abs(u["pieces_done_cum"] - f["pieces_done_cum"]) / big
                    out.append({"factory_id": u["factory_id"], "day": u["story_day"],
                                "factory_count": f["pieces_done_cum"], "floor_count": u["pieces_done_cum"],
                                "diff_pct": diff, "flagged": diff > C.REPORT_MISMATCH_PCT + 1e-12})
        return out

    def updates(self, order_id: str) -> list[lp.Update]:
        """Every daily update with a verified (or typed) piece count, oldest first; delays stated with an offer
        are not updates. `loop.latest_updates` keeps the latest per factory."""
        rows = [u for u in self.store.rows("progress_updates", order_id)
                if u["parse_status"] != "from offer" and u["pieces_done_cum"] is not None]
        # D31: on the same day the floor representative's count comes last, so it is the one the forecast uses;
        # a delay the factory stated that day still counts.
        delay = {(u["factory_id"], u["story_day"]): u["delay_days"] for u in rows if u["delay_days"]}
        rows = sorted(rows, key=lambda u: (u["story_day"], u["reporter"] == "floor_rep"))
        return [lp.Update(u["factory_id"], u["pieces_done_cum"],
                          u["delay_days"] or delay.get((u["factory_id"], u["story_day"])) or None, u["story_day"],
                          u["workers_present"], u["workers_planned"], u["reporter"]) for u in rows]

    def previous_p(self, order_id: str, day: int) -> float | None:
        """The order's chance at the latest forecast from updates made before `day` (None if there was none)."""
        rows = [f for f in self.store.rows("forecasts", order_id) if f["story_day"] < day]
        return max(rows, key=lambda f: f["story_day"])["p_meet_order"] if rows else None

    def record_forecast(self, order_id: str, fc: lp.Forecast, last_day: int | None) -> None:
        old = [f for f in self.store.rows("forecasts", order_id) if f["story_day"] == fc.day
               and f["factory_id"] == fc.factory_id]
        if old and old[-1]["projected"] == fc.projected:   # D52: a new count the same day is a new forecast
            return
        self.store.insert("forecasts", {
            "order_id": order_id, "story_day": fc.day, "factory_id": fc.factory_id,
            "expected_good_by_deadline": fc.expected_good_after, "p_meet_order": fc.p_after,
            "last_rescue_day": last_day, "projected": fc.projected})
        self._event(order_id, "warning", f"{fc.factory_id} projected short by {fc.shortfall:,} pcs (chance every "
                    f"factory ships on its date {fc.p_before:.1%} -> {fc.p_after:.1%})"
                    + (f"; last day to rescue: day {last_day}" if last_day is not None else ""), None,
                    subject=fc.factory_id)

    def choose_rescue(self, order_id: str, opt: lp.RescueOption, role: str) -> None:
        """A human picks a rescue option (the 'move' plan itself is approved with `decide`)."""
        _require_exporter(role, "choose a rescue option")
        d = self.day(order_id)
        if any(r["chosen"] and r["kind"] == opt.kind and r["story_day"] == d
               for r in self.store.rows("rescue_options", order_id)):
            return
        self.store.insert("rescue_options", {
            "option_id": f"{order_id}:rescue-{d}-{opt.kind}", "order_id": order_id, "story_day": d, "kind": opt.kind,
            "details": opt.note, "p_meet_after": opt.p_after, "cost_delta_bdt": opt.cost_delta_bdt, "chosen": 1,
            "approved_by_role": role})
        self._event(order_id, "rescue_chosen", f"Rescue chosen: {opt.title} ({opt.note})", role)

    def rescue_day(self, order_id: str) -> int | None:
        """The story day a rescue was first chosen (None if none yet). Updates after it do not change that
        forecast, so an approved rescue stays the one that was approved (D25)."""
        days = [r["story_day"] for r in self.store.rows("rescue_options", order_id) if r["chosen"]]
        return min(days) if days else None

    def expected_pieces(self, order_id: str, fc: lp.Forecast | None) -> dict[str, int]:
        """What each factory in the approved plan is expected to deliver (code; the QC pre-fill, D27): its
        approved pieces, capped at the latest projection from its updates; with overtime chosen and the request
        sent, the late factory's projection plus the overtime pieces (`loop.surge_pieces`, placeholder model),
        never above its approved pieces."""
        alloc = self.approved_allocation(order_id)
        if alloc is None:
            return {}
        proj: dict[str, int] = {}
        for f in sorted(self.store.rows("forecasts", order_id), key=lambda r: r["story_day"]):
            if f["projected"] is not None:
                proj[f["factory_id"]] = int(f["projected"])
        surge = 0
        if fc is not None and self.chosen_rescue(order_id) == "surge" and any(
                m["kind"] == "surge_request" and m["factory_id"] == fc.factory_id and m["sent_day"] is not None
                for m in self.store.messages(order_id)):
            surge = lp.surge_pieces(fc)
        out = {}
        for ln in alloc["lines"]:
            f, q = ln["factory_id"], ln["qty"]
            can = min(q, proj[f]) if f in proj else q
            if surge and fc is not None and f == fc.factory_id:
                can = min(q, can + surge)
            out[f] = can
        return out

    def chosen_rescue(self, order_id: str) -> str | None:
        rows = [r for r in self.store.rows("rescue_options", order_id) if r["chosen"]]
        return rows[-1]["kind"] if rows else None

    # --- D49: each factory confirms its order after the split is approved -----------------------------------------
    def send_order_confirmations(self, order_id: str, lines: list[dict], role: str) -> int:
        """After an exporter role approves the split: one order for each factory in it (its styles, pieces, rate and
        finish-by date, from the approved plan; template text, no AI), shown in the factory's app to confirm.
        Production (day 12) waits until every one is confirmed (flow.advance)."""
        _require_exporter(role, "send the orders")
        reqs, d, n = self.requests(order_id), self.day(order_id), 0
        sent = {m["factory_id"] for m in self.store.messages(order_id) if m["kind"] == "order_confirmation"}
        for ln in lines:
            f = ln["factory_id"]
            if f in sent:
                continue
            styles = ", ".join(s for s, _ in ln.get("styles") or []) or "the order"
            finish = reqs.get(f, {}).get("finish_by")
            text = (f"Order confirmation: styles {styles}, {int(ln['qty']):,} pieces to cut at "
                    f"BDT {float(ln['unit_price_bdt']):.2f} a piece"
                    + (f", finished by {date.fromisoformat(finish):%d %b %Y}" if finish else "")
                    + ". Please confirm the order, or raise an issue, before production starts.")
            self.store.insert("messages", {
                "msg_id": f"{order_id}:order-{f}", "order_id": order_id, "factory_id": f, "direction": "out",
                "kind": "order_confirmation", "author_role": role, "text": text, "draft_of": "template",
                "approved_by_role": role, "approved_day": d, "sent_day": d, "story_day": d, "is_simulated": 0})
            n += 1
        if n:
            self._event(order_id, "orders_sent", f"{n} order(s) sent to the factories to confirm", role)
        return n

    def answer_order(self, order_id: str, factory_id: str, decision: Literal["confirm", "issue"], note: str,
                     role: str) -> None:
        """A factory confirms its order, or raises an issue (then it can still confirm later). Factory roles only."""
        _require_factory(role, "confirm an order")
        if decision not in ("confirm", "issue"):
            raise ValueError("confirm or raise an issue")
        if not any(m["kind"] == "order_confirmation" and m["factory_id"] == factory_id
                   for m in self.store.messages(order_id)):
            raise ValueError(f"{factory_id} has no order to confirm on this order")
        if decision == "issue" and not note.strip():
            raise ValueError("say what the issue is")
        d = self.day(order_id)
        text = "Order confirmed." if decision == "confirm" else f"Issue raised: {note.strip()}"
        self.store.insert("messages", {
            "msg_id": f"{order_id}:order-{factory_id}-answer", "order_id": order_id, "factory_id": factory_id,
            "direction": "in", "kind": f"order_{decision}", "author_role": role, "text": text,
            "draft_of": FACTORY_FORM, "story_day": d, "is_simulated": 0})
        self._event(order_id, "factory_order_confirmed" if decision == "confirm" else "factory_order_issue",
                    f"{factory_id} {'confirmed its order' if decision == 'confirm' else 'raised an issue'}", role,
                    subject=factory_id, payload={"note": note.strip()} if note.strip() else None)

    def order_confirmations(self, order_id: str) -> list[dict]:
        """Each factory's order and its answer: waiting, confirmed or issue (the latest answer counts)."""
        msgs = self.store.messages(order_id)
        out = []
        for m in (m for m in msgs if m["kind"] == "order_confirmation"):
            ans = next((a for a in msgs if a["factory_id"] == m["factory_id"]
                        and a["kind"] in ("order_confirm", "order_issue")), None)
            out.append({"factory_id": m["factory_id"], "text": m["text"], "sent_day": m["sent_day"],
                        "status": "waiting" if ans is None else ("confirmed" if ans["kind"] == "order_confirm" else "issue"),
                        "note": None if ans is None or ans["kind"] == "order_confirm" else ans["text"].removeprefix("Issue raised: "),
                        "answered_day": ans["story_day"] if ans else None})
        return out

    def approved_allocation(self, order_id: str) -> dict | None:
        rows = [a for a in self.store.allocations(order_id) if a["status"] == "approved"]
        return rows[-1] if rows else None

    def send_message(self, order_id: str, factory_id: str, text: str, role: str, msg_id: str,
                     kind: str = "rescue_request", draft_of: str = "template") -> None:
        """A human-approved message to one factory (shown in its in-app inbox). Never sent automatically."""
        _require_exporter(role, "send a message")
        d = self.day(order_id)
        msg_id = f"{order_id}:{msg_id}"
        if any(m["msg_id"] == msg_id for m in self.store.messages(order_id)):
            return
        self.store.insert("messages", {"msg_id": msg_id, "order_id": order_id, "factory_id": factory_id,
                                       "direction": "out", "kind": kind, "text": text,
                                       "draft_of": draft_of,
                                       "approved_by_role": role, "approved_day": d, "sent_day": d,
                                       "story_day": d, "is_simulated": 0})
        self._event(order_id, "message_sent", f"Message to {factory_id} approved and sent in the app", role,
                    subject=factory_id)

    def record_qc(self, order_id: str, factory_id: str, received: int, rejected: int, lot_rejected: bool,
                  role: str, day: int) -> None:
        if role != "Quality inspector":
            raise PermissionError(f"only the quality inspector records QC (got {role!r})")
        if not 0 <= rejected <= received:
            raise ValueError("rejected pieces must be between 0 and the pieces received")
        if any(q["factory_id"] == factory_id for q in self.store.rows("qc_records", order_id)):
            return
        good = 0 if lot_rejected else received - rejected
        self.store.insert("qc_records", {
            "qc_id": f"{order_id}:qc-{factory_id}", "order_id": order_id, "factory_id": factory_id, "story_day": day,
            "received": received, "good": good, "rejected": received - good, "lot_rejected": int(lot_rejected),
            "inspector_role": role})
        # The QC row keeps the delivery day (for on-time); the event sits on today's story clock.
        self._event(order_id, "qc_recorded", f"QC {factory_id} (delivered day {day}): {received:,} received, "
                    f"{good:,} good", role, subject=factory_id)

    def track_record(self, order_id: str) -> list[dict]:
        """Each factory's record on THIS order, from platform events only (requests, replies, updates, QC).
        Delivered on time = QC on or before the day goods are due at the exporter (deadline minus QC days)."""
        o = self.order(order_id)
        due = lp.deadline_day(o) - C.QC_DAYS
        offers = {x["factory_id"]: x for x in self.store.rows("offers", order_id)}
        qc = {x["factory_id"]: x for x in self.store.rows("qc_records", order_id)}
        delays: dict[str, int] = {}
        n_delays: dict[str, int] = {}
        no_cause: dict[str, int] = {}
        causes: dict[str, list[str]] = {}
        for u in self.store.rows("progress_updates", order_id):
            if u["delay_days"]:
                f = u["factory_id"]
                delays[f] = max(delays.get(f, 0), u["delay_days"])
                n_delays[f] = n_delays.get(f, 0) + 1
                if u["cause_category"]:
                    causes.setdefault(f, []).append(u["cause_category"].strip().lower())
                else:
                    no_cause[f] = no_cause.get(f, 0) + 1
        # causes decided by a person (D23), and how many the factory disputes
        decided: dict[str, dict[str, int]] = {}
        disputed: dict[str, int] = {}
        for a in self.store.rows("attributions", order_id):
            if a["human_decision"] and a["category"]:
                c = decided.setdefault(a["factory_id"], {})
                c[a["category"]] = c.get(a["category"], 0) + 1
                disputed[a["factory_id"]] = disputed.get(a["factory_id"], 0) + a["disputed_by_factory"]
        out = []
        # the factories asked in the round, plus any that delivered without being in it (a rescue's new factory)
        asked = self.requests(order_id)
        rescue_replied = {m["factory_id"] for m in self.store.messages(order_id)
                          if m["direction"] == "in" and m["kind"] == "rescue_reply"}
        for f in dict.fromkeys([*asked, *sorted(qc)]):
            off, q = offers.get(f), qc.get(f)
            if f not in asked:  # joined in a rescue: its answer was to the rescue request
                off_dec, answered = "took rescue work", f in rescue_replied
            else:
                off_dec, answered = None, off is not None
            out.append({"factory_id": f, "answered": answered,
                        "decision": off_dec or ("no reply" if off is None else
                                     "unreadable (read by hand)" if off["decision"] == "none" else off["decision"]),
                        "delay_reported_days": delays.get(f, 0),
                        # counted by code, never judged by the LLM: how many delays, how many without a stated
                        # cause, and how many repeat a cause already given on this order
                        "delays_reported": n_delays.get(f, 0),
                        "delays_without_cause": no_cause.get(f, 0),
                        "cause_repeats": len(causes.get(f, [])) - len(set(causes.get(f, []))),
                        "delay_causes": decided.get(f, {}),
                        "causes_disputed": disputed.get(f, 0),
                        "delivered_on_time": None if q is None else q["story_day"] <= due,
                        "qc_pass_rate": None if q is None or not q["received"] else q["good"] / q["received"],
                        "lot_rejected": None if q is None else bool(q["lot_rejected"])})
        return out

    def factory_platform_record(self, factory_id: str, order_ids: set[str] | None = None) -> dict:
        """One factory's record across every order in this store (or only `order_ids`), from platform rows only
        (requests it was sent, its answers, updates and QC). Simulated personas count here too, so the app labels
        the result simulated."""
        asked = answered = took = qc_n = on_time = delays = 0
        good = received = 0
        for oid in self.store.order_ids():
            if order_ids is not None and oid not in order_ids:
                continue
            tr = {r["factory_id"]: r for r in self.track_record(oid)}
            r = tr.get(factory_id)
            if r is None:
                continue
            asked += 1
            answered += r["answered"]
            took += r["decision"] in ("accept", "counter")
            delays += r["delays_reported"]
            if r["delivered_on_time"] is not None:
                qc_n += 1
                on_time += r["delivered_on_time"]
            for q in self.store.rows("qc_records", oid):
                if q["factory_id"] == factory_id:
                    good, received = good + q["good"], received + q["received"]
        return {"orders_asked": asked, "answered": answered, "took_work": took,
                "acceptance_rate": took / answered if answered else None,
                "deliveries": qc_n, "on_time_rate": on_time / qc_n if qc_n else None,
                "qc_pass_rate": good / received if received else None, "delays_reported": delays}

    # --- the factory controls who sees its record (SPEC.md D26, HANDOFF task 4.3) ------------------------------
    # One switch per factory: whether exporters it has NOT worked with may see its record. It can never edit,
    # delete or hide single events (there is no such method; events are append-only), and exporters it has
    # worked with always see the events from their own orders.
    SHARE_FIELD = "record"

    SHARE_BENEFIT = ("Sharing lets exporters you have not worked with yet see your verified on-time and QC "
                     "record, so a good record can win you new orders.")

    def set_record_sharing(self, factory_id: str, share_with_new_exporters: bool, role: str) -> None:
        """The factory's own choice: made when it joins (there is no silent default) and changeable later."""
        _require_factory(role, "change who sees its record")
        vis = "all_exporters" if share_with_new_exporters else "exporters_worked_with"
        before = self.store.share_visibility(factory_id, self.SHARE_FIELD)
        if before == vis:
            return
        self.store.set_share_visibility(factory_id, self.SHARE_FIELD, vis)
        self.store.add_event(None, 0, C.AS_OF, "sharing_chosen" if before is None else "sharing_changed",
                             f"{factory_id} {'shares' if share_with_new_exporters else 'does not share'} its record "
                             "with exporters it has not worked with", actor_role=role, subject=factory_id)

    def record_shared(self, factory_id: str) -> bool | None:
        """True / False as the factory chose; None if it has not chosen yet (then nothing is shown to exporters it
        has not worked with: no choice is never read as consent)."""
        vis = self.store.share_visibility(factory_id, self.SHARE_FIELD)
        return None if vis is None else vis == "all_exporters"

    def record_persona_choices(self, pf: ps.PersonaFile) -> None:
        """The demo's simulated factories chose to share when they joined (recorded once, labelled simulated)."""
        for p in pf.personas:
            if p.factory_id != "TBD" and self.store.share_visibility(p.factory_id, self.SHARE_FIELD) is None:
                self.store.set_share_visibility(p.factory_id, self.SHARE_FIELD, "all_exporters")
                self.store.add_event(None, 0, C.AS_OF, "sharing_chosen", f"{p.factory_id} chose to share its record "
                                     "when it joined (simulated persona)", subject=p.factory_id,
                                     source="simulated_persona")

    def record_for_exporter(self, factory_id: str, own_order_ids: set[str]) -> dict:
        """What one exporter sees of a factory: its own orders' record always; the record from every other
        order only if the factory shares it, else the label "record not shared"."""
        others = set(self.store.order_ids()) - set(own_order_ids)
        own = self.factory_platform_record(factory_id, set(own_order_ids))
        shared = self.record_shared(factory_id) is True
        return {"own": own if own["orders_asked"] else None, "shared": shared,
                "others": self.factory_platform_record(factory_id, others) if shared else None,
                "label": None if shared else "record not shared"}

    # --- the exporter's side of the record: payments (PLAN_V2 cut b) ----------------------------------------
    def amounts_due(self, order_id: str) -> list[dict]:
        """What the exporter owes each factory once QC is recorded: good pieces x the agreed unit price (code),
        due PAYMENT_TERM_DAYS after delivery. Nothing is typed by hand and nothing comes from an LLM."""
        alloc = self.approved_allocation(order_id)
        if alloc is None:
            return []
        price = {ln["factory_id"]: ln.get("unit_price_bdt") for ln in alloc["lines"]}
        paid = {p["factory_id"]: p for p in self.store.rows("payments", order_id)}
        out = []
        for q in sorted(self.store.rows("qc_records", order_id), key=lambda r: r["factory_id"]):
            f = q["factory_id"]
            if price.get(f) is None:
                continue
            p = paid.get(f)
            out.append({"factory_id": f, "good": q["good"], "unit_price_bdt": price[f],
                        "amount_bdt": round(q["good"] * price[f], 2),
                        "due_day": q["story_day"] + C.PAYMENT_TERM_DAYS,
                        "paid_day": p["paid_day"] if p else None})
        return out

    def record_payment(self, order_id: str, factory_id: str, role: str) -> None:
        """The exporter records that it paid a factory today (story clock). Exporter roles only; once per factory."""
        _require_exporter(role, "record a payment")
        due = next((d for d in self.amounts_due(order_id) if d["factory_id"] == factory_id), None)
        if due is None:
            raise ValueError(f"nothing is due to {factory_id} yet (record QC first)")
        if due["paid_day"] is not None:
            return
        d = self.day(order_id)
        self.store.insert("payments", {"payment_id": f"{order_id}:pay-{factory_id}", "order_id": order_id,
                                       "factory_id": factory_id, "amount_bdt": due["amount_bdt"],
                                       "due_day": due["due_day"], "paid_day": d})
        self._event(order_id, "payment_recorded", f"Paid {factory_id} {due['amount_bdt']:,.0f} BDT "
                    f"(due day {due['due_day']})", role, subject=factory_id)

    def exporter_record(self, order_id: str) -> dict:
        """The exporter's payment record on this order, computed only from the payments table."""
        rows = self.store.rows("payments", order_id)
        on_time = [r for r in rows if r["paid_day"] <= r["due_day"]]
        late = [r["paid_day"] - r["due_day"] for r in rows if r["paid_day"] > r["due_day"]]
        return {"payments": len(rows), "on_time": len(on_time),
                "on_time_rate": len(on_time) / len(rows) if rows else None,
                "avg_days_late": sum(late) / len(late) if late else None}

    # --- ratings (SPEC.md D37): after QC only, both ways, 1-5 per question plus a comment and one reply ---------------
    # A rating is an opinion, kept apart from the verified record (never averaged into it). Numbers are typed by
    # people (or by the developer's script for the simulated factories, labelled so); no LLM is involved.
    RATING_QUESTIONS = {
        "exporter": {"communication": "Communication", "kept_dates": "Kept its word on dates",
                     "quality_as_promised": "Quality as promised"},   # the exporter rates the factory
        "factory": {"clear_orders": "Clear orders", "inputs_on_time": "Inputs (fabric, trims) on time",
                    "paid_as_agreed": "Paid as agreed"},             # the factory rates the exporter
    }
    RATINGS_SCRIPT = C.ROOT / "data" / "demo" / "ratings_script.json"

    def _rating_id(self, order_id: str, factory_id: str, side: str) -> str:
        return f"{order_id}:rating-{side}-{factory_id}"

    def ratings(self, order_id: str) -> list[dict]:
        """Every rating on this order. The simulated factories' ratings of the exporter (the developer's script) arrive
        once QC is recorded for that factory, labelled simulated."""
        qc = {q["factory_id"] for q in self.store.rows("qc_records", order_id)}
        have = {r["rating_id"] for r in self.store.rows("ratings", order_id)}
        if self.RATINGS_SCRIPT.exists():
            script = json.loads(self.RATINGS_SCRIPT.read_text(encoding="utf-8"))["ratings"]
            for x in script:
                rid = self._rating_id(order_id, x["factory_id"], "factory")
                if x["factory_id"] in qc and rid not in have:
                    self.store.insert("ratings", {
                        "rating_id": rid, "order_id": order_id, "factory_id": x["factory_id"], "side": "factory",
                        "rater_role": None, "scores": json.dumps(x["scores"]), "comment": x.get("comment"),
                        "story_day": self.day(order_id), "is_simulated": 1, "placeholder": 1})
        out = []
        for r in self.store.rows("ratings", order_id):
            out.append({**r, "scores": json.loads(r["scores"]), "is_simulated": bool(r["is_simulated"]),
                        "placeholder": bool(r["placeholder"])})
        return out

    def rate(self, order_id: str, factory_id: str, side: str, scores: dict[str, int], comment: str, role: str) -> None:
        """One rating per side per factory per order, after QC for that factory. side 'exporter': an exporter role rates
        the factory; side 'factory': a factory role rates the exporter."""
        if side == "exporter":
            _require_exporter(role, "rate a factory")
        elif side == "factory":
            _require_factory(role, "rate the exporter")
        else:
            raise ValueError(f"unknown side {side!r}")
        if not any(q["factory_id"] == factory_id for q in self.store.rows("qc_records", order_id)):
            raise ValueError("ratings open only after QC is recorded for this factory")
        qs = self.RATING_QUESTIONS[side]
        if set(scores) != set(qs) or any(not isinstance(v, int) or not 1 <= v <= 5 for v in scores.values()):
            raise ValueError("score every question from 1 to 5: " + ", ".join(qs))
        rid = self._rating_id(order_id, factory_id, side)
        if any(r["rating_id"] == rid for r in self.store.rows("ratings", order_id)):
            raise ValueError("already rated on this order")
        self.store.insert("ratings", {"rating_id": rid, "order_id": order_id, "factory_id": factory_id, "side": side,
                                      "rater_role": role, "scores": json.dumps(scores),
                                      "comment": comment.strip() or None, "story_day": self.day(order_id),
                                      "is_simulated": 0, "placeholder": 0})
        who = "exporter rated" if side == "exporter" else "rated the exporter"
        self._event(order_id, "rating_given", f"{factory_id}: {who}" if side == "factory"
                    else f"{who} {factory_id}", role, subject=factory_id)

    def reply_to_rating(self, order_id: str, rating_id: str, text: str, role: str) -> None:
        """The rated side answers a rating once (the factory answers the exporter's rating, and the other way)."""
        r = next((x for x in self.store.rows("ratings", order_id) if x["rating_id"] == rating_id), None)
        if r is None:
            raise ValueError("no such rating")
        if r["side"] == "exporter":
            _require_factory(role, "reply to the exporter's rating")
        else:
            _require_exporter(role, "reply to a factory's rating")
        if r["reply"]:
            raise ValueError("already answered")
        if not text.strip():
            raise ValueError("write a reply")
        self.store.insert("ratings", {**r, "reply": text.strip(), "reply_role": role})
        self._event(order_id, "rating_replied", f"Reply to the rating at {r['factory_id']}", role,
                    subject=r["factory_id"])

    # --- delay attribution (SPEC.md D23): AI suggests, code checks, an exporter role decides, the factory may dispute
    def record_news(self, order_id: str, quote: str, area: str, kind: str, severity: str, duration_days: int | None,
                    role: str, start_day: int | None = None) -> str:
        """Record a news item on this order (read with `agent.parse_news`, confirmed by a person). Its length is
        the stated days or the severity table's default (code). Returns its event id; the same item twice is one."""
        _require_exporter(role, "record a news event")
        if severity not in C.SEVERITY_TABLE:
            raise ValueError(f"unknown severity {severity!r}")
        if area not in dict(C.DISTRICT_KEYWORDS) and area != "national":
            raise ValueError(f"unknown area {area!r}")
        d = self.day(order_id)
        start = d if start_day is None else start_day
        if not 0 <= start <= d:
            raise ValueError("a news event cannot start before the order or after today")
        for e in self.news_events(order_id):
            if e.quote == quote and e.area == area:
                return e.event_id
        days = duration_days if duration_days else C.SEVERITY_TABLE[severity]["default_days"]
        eid = f"{order_id}:news-{len(self.news_events(order_id)) + 1}"
        self._event(order_id, "news_recorded", f"News recorded: {kind.replace('_', ' ')} in {area}", role,
                    subject=area, payload={"event_id": eid, "area": area, "kind": kind, "severity": severity,
                                           "start_day": start, "end_day": start + days - 1, "quote": quote})
        return eid

    def news_events(self, order_id: str) -> list[at.NewsEvent]:
        out = []
        for e in self.store.events(order_id):
            if e["kind"] == "news_recorded":
                p = json.loads(e["payload"] or "{}")
                out.append(at.NewsEvent(p["event_id"], p["area"], p["kind"], p["start_day"], p["end_day"], p["quote"]))
        return out

    def delays(self, order_id: str, districts: dict[str, str]) -> list[at.Delay]:
        """Delays to attribute: each factory's latest daily update that states days late (delays stated with an
        offer are not attributed here)."""
        latest: dict[str, dict] = {}
        for u in sorted(self.store.rows("progress_updates", order_id), key=lambda u: u["story_day"]):
            if u["parse_status"] != "from offer" and u["reporter"] != "floor_rep":  # a floor count states no delay
                latest[u["factory_id"]] = u
        return [at.Delay(f"{order_id}:delay-{f}-day{u['story_day']}", f, districts.get(f, "unknown"), u["story_day"],
                         u["delay_days"], u["text"], u["cause_text"])
                for f, u in sorted(latest.items()) if u["delay_days"]]

    def fabric_evidence(self, order_id: str, delay: at.Delay) -> at.FabricEvidence | None:
        """D45: when the factory names fabric, its challans against the planned handover (fabric needed when
        production starts, loop.REPLY_DAY; the demo delivery orders state no handover date)."""
        return at.fabric_evidence(delay, self.store.rows("fabric_receipts", order_id), lp.REPLY_DAY,
                                  self.date_of(lp.REPLY_DAY).isoformat())

    def matching_events(self, order_id: str, delay: at.Delay) -> list[at.NewsEvent]:
        return at.matching_events(self.news_events(order_id), delay.district, lp.REPLY_DAY, delay.day)

    def attribution(self, order_id: str, delay_id: str) -> dict | None:
        return next((a for a in self.store.rows("attributions", order_id) if a["delay_id"] == delay_id), None)

    def record_suggestion(self, order_id: str, delay: at.Delay, res) -> None:
        """Keep the AI's checked suggestion next to the delay (never a decision)."""
        row = self.attribution(order_id, delay.delay_id) or {
            "delay_id": delay.delay_id, "order_id": order_id, "factory_id": delay.factory_id}
        sugg = json.dumps({"category": res.category, "suggested": res.suggested, "reason_quote": res.reason_quote,
                           "evidence_event_ids": res.evidence_event_ids, "notes": res.notes,
                           "source": res.meta.source if res.meta else "unavailable"}, ensure_ascii=False)
        if row.get("ai_suggestion") == sugg:
            return
        self.store.insert("attributions", {**row, "ai_suggestion": sugg})

    def decide_attribution(self, order_id: str, delay: at.Delay, category: str, role: str,
                           evidence_event_ids: list[str] | None = None) -> None:
        """An exporter role decides the cause. The code rule holds for people too: `outside_event` needs a
        matching recorded event (cited). The factory's own words are kept as the reason."""
        _require_exporter(role, "decide a delay's cause")
        if category not in at.CATEGORIES:
            raise ValueError(f"unknown category {category!r}")
        match = {e.event_id for e in self.matching_events(order_id, delay)}
        ev = [i for i in (evidence_event_ids or []) if i in match]
        if category == "outside_event" and not ev:
            raise ValueError("an outside event needs a recorded event in the factory's district during production")
        row = self.attribution(order_id, delay.delay_id) or {
            "delay_id": delay.delay_id, "order_id": order_id, "factory_id": delay.factory_id}
        self.store.insert("attributions", {**row, "category": category, "human_decision": role,
                                           "reason_quote": delay.cause_quote or delay.update_text,
                                           "evidence_event_ids": json.dumps(ev if category == "outside_event" else []),
                                           "disputed_by_factory": 0})
        self._event(order_id, "attribution_decided", f"Delay at {delay.factory_id}: {at.LABELS[category]}", role,
                    subject=delay.factory_id, payload={"delay_id": delay.delay_id, "category": category,
                                                       "evidence_event_ids": ev})

    def dispute_attribution(self, order_id: str, delay_id: str, factory_id: str, text: str, role: str) -> None:
        """The factory disputes a decided cause; the dispute is kept on its record and in the timeline."""
        _require_factory(role, "dispute a delay's cause")
        row = self.attribution(order_id, delay_id)
        if row is None or row["factory_id"] != factory_id or not row["human_decision"]:
            raise ValueError("only a decided cause of this factory's own delay can be disputed")
        if row["disputed_by_factory"]:
            return
        self.store.insert("attributions", {**row, "disputed_by_factory": 1})
        self._event(order_id, "attribution_disputed", f"{factory_id} disputes the cause recorded for its delay", role,
                    subject=factory_id, payload={"delay_id": delay_id, "text": text.strip()})

    def _event(self, order_id: str, kind: str, summary: str, role: str | None, subject: str | None = None,
               payload: dict | None = None, day: int | None = None, source: str = "platform") -> int:
        d = self.day(order_id) if day is None else day
        return self.store.add_event(order_id, d, self.date_of(d), kind, summary, actor_role=role,
                                    subject=subject, payload=payload, source=source)
