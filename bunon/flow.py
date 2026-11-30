"""The order flow step by step for the API (FRONTEND_PLAN.md §1-2, SPEC.md D36). No Streamlit and no FastAPI import.

Each function mirrors one section of the Streamlit app (`app.py`: section_offers, section_update, _floor_reports,
section_rescue, section_qc ...) and calls the same `service.py` functions in the same order, so both front ends write
the same rows to a visitor's store. Engine results are cached in this process by plain values (the order JSON, the
planning settings, the offers and the updates), like the app's `st.cache_data`.

Only numbers from the engine or from the store leave this module; the LLM's text arrives with its source
("cache", "live" or "template") and was checked by `agent.py` under the quote and placeholder rules.
"""
from __future__ import annotations

import json
import threading
from dataclasses import dataclass

from bunon import config as C
from bunon import loop as lp
from bunon import optimizer as op
from bunon import personas as ps
from bunon import service as sv
from bunon.data_gen import load_public
from bunon.schemas import OrderConstraints

FLOOR_REPORTS_PATH = C.ROOT / "data" / "demo" / "floor_reports.json"
NEWS_PATH = C.ROOT / "data" / "demo" / "news.json"

# The steps of the order screen (FRONTEND_PLAN §2), derived from the story clock and the recorded events.
STEPS = ("intake", "negotiation", "fabric_handover", "follow_up", "gate_qc", "track_record")

# Story-clock moves the front end may ask for, with the reason logged on the timeline (the same as app.py's buttons).
ADVANCES = {
    "replies": (lp.REPLY_DAY, "factories reply to the sourcing round"),
    "update": (lp.UPDATE_DAY, "daily updates from the factories"),
    "update2": (lp.UPDATE_DAY2, "more daily updates from the factories"),
    "qc": (lp.QC_DAY, "goods arrived (days 24-26) and are inspected"),
}


# --- process-wide engine state ---------------------------------------------------------------------------------------

class Engine:
    """The world, the data report and the cached engine results (plan bundles; split, forecast and trial steps). One
    per API process. A snapshot of the cache can be written at image build time and loaded at boot (`save`/`load`),
    so a small host does not recompute the demo path (SPEC D40)."""

    MEMO_MAX = 256

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._world: op.World | None = None
        self._public: dict | None = None
        self._bundle_locks: dict[str, threading.Lock] = {}
        self._bundles: dict[tuple[str, str], sv.PlanBundle] = {}
        self._memo: dict[tuple, object] = {}
        self.snapshot_loaded = False

    @property
    def world(self) -> op.World:
        with self._lock:
            if self._world is None:
                self._world = op.load_world()
            return self._world

    @property
    def public(self) -> dict:
        with self._lock:
            if self._public is None:
                self._public = load_public()
            return self._public

    def report(self) -> dict:
        meta = self.public["meta"]
        return json.loads(meta.loc[meta["key"] == "report", "value"].iloc[0])

    def plans(self, order: OrderConstraints, s: sv.PlanSettings | None = None) -> sv.PlanBundle:
        """compute_plans, once per (order, settings) in this process (it takes about 25 s)."""
        s = s or sv.PlanSettings()
        key = (order.model_dump_json(), s.model_dump_json())
        with self._lock:
            lk = self._bundle_locks.setdefault(key[0] + key[1], threading.Lock())
        with lk:
            if key not in self._bundles:
                self._bundles[key] = sv.compute_plans(self.world, order, s, self.report()["compliant_tee"])
            return self._bundles[key]

    def ready(self) -> bool:
        return bool(self._bundles)

    def warm(self) -> None:
        """Boot precompute: the demo order exactly as the front end confirms it (intake read from the cache, the
        form's pre-filled values), then the plain demo order (the marketplace before any order)."""
        o = demo_intake_order()
        if o is not None:
            self.plans(o)
        self.plans(op.demo_order())

    # Engine steps on top of a bundle, cached on plain values (OfferTerms and Update are frozen dataclasses).
    def _cached(self, key: tuple, fn):
        if key in self._memo:
            return self._memo[key]
        out = fn()
        with self._lock:
            if len(self._memo) >= self.MEMO_MAX:
                self._memo.pop(next(iter(self._memo)))
            self._memo[key] = out
        return out

    def split(self, b: sv.PlanBundle, offers: tuple) -> tuple:
        return self._cached(("split", _bkey(b), offers), lambda: sv.split(self.world, b, list(offers)))

    def view(self, b: sv.PlanBundle, offers: tuple, ups: tuple) -> sv.ForecastView:
        return self._cached(("view", _bkey(b), offers, ups), lambda: sv.forecast_view(self.world, b, list(offers), list(ups)))

    def trial(self, b: sv.PlanBundle, factory_id: str):
        return self._cached(("trial", _bkey(b), factory_id), lambda: sv.trial_style(self.world, b, factory_id))

    # --- snapshot ----------------------------------------------------------------------------------------------------
    @staticmethod
    def code_version() -> str:
        """A hash of everything the cached results depend on: the engine code, the data and the demo fixtures. A
        snapshot from other code is ignored."""
        import hashlib
        h = hashlib.sha256()
        files = sorted((C.ROOT / "bunon").glob("*.py")) + sorted((C.ROOT / "data" / "demo").glob("*.json"))
        files += [C.ROOT / "data" / "calibration.json", C.PUBLIC_DB]
        for f in files:
            if f.exists():
                h.update(f.name.encode())
                h.update(f.read_bytes())
        return h.hexdigest()

    def save(self, path) -> int:
        import pickle
        from pathlib import Path
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with open(path, "wb") as fh:
            pickle.dump({"version": self.code_version(), "bundles": self._bundles, "memo": self._memo}, fh,
                        protocol=pickle.HIGHEST_PROTOCOL)
        return len(self._bundles) + len(self._memo)

    def load(self, path) -> bool:
        """Load a snapshot written by `save` with the same code and data; False (and nothing loaded) otherwise. The
        file is written by this project's own build step, never taken from a visitor."""
        import pickle
        from pathlib import Path
        if not Path(path).exists():
            return False
        with open(path, "rb") as fh:
            d = pickle.load(fh)  # noqa: S301 - our own build artefact, checked against the code version below
        if d.get("version") != self.code_version():
            return False
        self._bundles.update(d["bundles"])
        self._memo.update(d["memo"])
        self.snapshot_loaded = True
        return True


def demo_intake_order() -> OrderConstraints | None:
    """The demo order as the front end confirms it: the demo email read from the LLM cache (offline), the form's
    pre-filled values, the exporter's own capacity default and the programme's styles. None if intake is not cached."""
    from datetime import date as _date
    from bunon import programme as pg
    from bunon.llm import LLMClient
    intake = sv.read_email(C.DEMO_EMAIL_PATH.read_text(encoding="utf-8"), LLMClient(mode="offline"))

    def ok(name):
        f = intake.fields.get(name)
        return f.value if f is not None and f.status == "ok" else None

    total, deadline = ok("total_qty"), ok("deadline")
    if total is None or deadline is None:
        return None
    return sv.order_from_intake(intake, total, C.DEMO_OWN_CAPACITY,
                                deadline if isinstance(deadline, _date) else _date.fromisoformat(str(deadline)),
                                ok("fob_usd_per_piece"), ok("late_penalty_pct_per_week"), ok("quality_aql"),
                                styles=pg.load_styles() if C.DEMO_PROGRAMME else None)


def _bkey(b: sv.PlanBundle) -> tuple[str, str]:
    return (b.order.model_dump_json(), b.settings.model_dump_json())


def _remember(b: sv.PlanBundle) -> sv.PlanBundle:
    """Kept for callers of the earlier API; bundles no longer need registering."""
    return b


def personas() -> ps.PersonaFile:
    return ps.load()


# --- one order -------------------------------------------------------------------------------------------------------

def bundle(engine: Engine, book: sv.OrderBook, oid: str) -> sv.PlanBundle:
    """The order's plans with the default planning settings (the API has no settings sidebar yet)."""
    return _remember(engine.plans(book.order(oid)))


def was_approved(book: sv.OrderBook, oid: str, plan_id: str) -> bool:
    return any(a["plan_id"] == plan_id and a["status"] in ("approved", "superseded")
               for a in book.store.allocations(oid))


def status_of(book: sv.OrderBook, oid: str, plan_id: str) -> str | None:
    """The latest status of a proposed plan in this order (proposed / approved / rejected / superseded)."""
    rows = [a for a in book.store.allocations(oid) if a["plan_id"] == plan_id]
    return rows[-1]["status"] if rows else None


def split_approved(book: sv.OrderBook, oid: str) -> bool:
    """The split was approved (from the timeline: when the split equals the initial plan it has the same plan id,
    so the allocation row keeps the initial plan's label)."""
    return any(e["kind"] == "plan_approved" and e["summary"].startswith("Split from offers")
               for e in book.timeline(oid))


def step(book: sv.OrderBook, oid: str) -> str:
    """Which of the six steps the order is on (never set by the front end)."""
    d = book.day(oid)
    if book.store.rows("qc_records", oid):
        return "track_record"
    if d >= lp.QC_DAY:
        return "gate_qc"
    if d >= lp.UPDATE_DAY:
        return "follow_up"
    if split_approved(book, oid):
        return "fabric_handover"
    return "negotiation"


def advance(book: sv.OrderBook, oid: str, to: str, role: str | None) -> int:
    """Move the story clock to a named point (never back). Exporter roles only, like the app's buttons; the
    order of the loop is enforced: replies need the round sent, updates need the split approved, QC needs a
    forecast."""
    if to not in ADVANCES:
        raise ValueError(f"unknown point {to!r}; one of {sorted(ADVANCES)}")
    sv._require_exporter(role or "", "move the story clock")
    day, reason = ADVANCES[to]
    if to == "replies" and not book.round_sent(oid):
        raise ValueError("send the sourcing round first")
    if to in ("update", "update2", "qc") and not split_approved(book, oid):
        raise ValueError("approve the split first")
    if to == "update2" and book.chosen_rescue(oid) is not None:
        raise ValueError("a rescue was already chosen")
    return book.advance_to(oid, day, reason, role)


# --- step 2: offers ----------------------------------------------------------------------------------------------------

def simulated_tag(msg: dict) -> str | None:
    if msg.get("draft_of") == sv.FACTORY_FORM:
        return None
    if not msg.get("is_simulated"):
        return None
    return "simulated · written by the developer" if msg.get("draft_of") == "placeholder" else "simulated"


def offers(engine: Engine, book: sv.OrderBook, oid: str, client) -> tuple[list[dict], tuple]:
    """Day 2: simulated factories reply; each reply is read under the quote rule and recorded once (app.py
    section_offers). Returns the rows to show and the offer terms the split uses."""
    if book.day(oid) < lp.REPLY_DAY:
        return [], ()
    b = bundle(engine, book, oid)
    reqs = book.requests(oid)
    book.receive(oid, personas(), "offer_reply", list(reqs))
    have = {o["factory_id"] for o in book.store.rows("offers", oid)}
    typed = {o.factory_id: o for o in book.offer_terms(oid)}
    price_of = {c.factory_id: c.unit_price_bdt for c in b.cands}
    rows = []
    for m in [m for m in book.store.messages(oid) if m["direction"] == "in" and m["kind"] == "offer_reply"]:
        f = m["factory_id"]
        if m["draft_of"] == sv.FACTORY_FORM:  # typed by the factory in its app: its own numbers, no AI reading
            o = typed[f]
            rows.append({"factory_id": f, "text": m["text"], "decision": o.decision, "qty": o.qty,
                         "delay_days": o.delay_days, "price_bdt": None, "planned_price_bdt": price_of.get(f),
                         "ship_date": None, "conditions": [], "read_by": "factory", "simulated": None,
                         "notes": []})
            continue
        res = sv.read_reply(m["text"], reqs[f]["qty"], client, planned_price=price_of.get(f))
        if f not in have:
            book.record_offer(oid, m, res)
            have.add(f)
        qty, delay = sv.reply_terms(res)
        rows.append({"factory_id": f, "text": m["text"], "decision": res.decision, "qty": qty, "delay_days": delay,
                     "price_bdt": res.price.value if res.price.status == "ok" else None,
                     "planned_price_bdt": price_of.get(f),
                     "ship_date": res.ship_date.value.isoformat() if res.ship_date.status == "ok" else None,
                     "conditions": [c.source_span for c in res.conditions if c.status == "ok" and c.source_span],
                     "read_by": res.meta.source if res.meta else "unavailable", "simulated": simulated_tag(m),
                     "notes": list(res.notes)})
    return rows, tuple(book.offer_terms(oid))


def split(engine: Engine, book: sv.OrderBook, oid: str, client):
    """Day 2: the best split over the factories that said yes; proposed once for approval."""
    rows, terms = offers(engine, book, oid, client)
    if not terms:
        return None, None, rows, terms
    b = bundle(engine, book, oid)
    res, cands = engine.split(b, terms)
    if res.recommended.risk is not None:
        book.propose(oid, res.recommended, "Split from offers")
    return res, cands, rows, terms


# --- step 4: daily updates, floor reports, forecast, warning --------------------------------------------------------

def upto(book: sv.OrderBook, oid: str) -> int:
    """Updates after a rescue was chosen do not change that forecast (D25)."""
    return book.rescue_day(oid) or book.day(oid)


def updates(engine: Engine, book: sv.OrderBook, oid: str, client) -> dict | None:
    """Days 12 and 14: updates arrive; scripted ones are read under the quote rule and recorded once (app.py
    section_update / _show_update / _floor_reports). Returns what the follow-up step shows."""
    res, _, _, _ = split(engine, book, oid, client)
    if res is None or not split_approved(book, oid) or book.day(oid) < lp.UPDATE_DAY:
        return None
    qty = {ln.factory_id: ln.qty for ln in res.recommended.plan.lines}
    u = upto(book, oid)
    book.receive(oid, personas(), "progress_update", list(qty))
    msgs = [m for m in book.store.messages(oid) if m["direction"] == "in" and m["kind"] == "progress_update"
            and m["factory_id"] in qty and m["story_day"] <= u]
    latest: dict[str, dict] = {}
    for m in msgs:
        if m["factory_id"] not in latest or m["story_day"] >= latest[m["factory_id"]]["story_day"]:
            latest[m["factory_id"]] = m
    shown = []
    for m in latest.values():
        if m["draft_of"] == sv.FACTORY_FORM:
            shown.append({"factory_id": m["factory_id"], "day": m["story_day"], "text": m["text"],
                          "read_by": "factory", "simulated": None, "fields": [], "notes": [], "usable": True})
            continue
        r = sv.read_update(m["text"], qty[m["factory_id"]], client)
        if not any(x["update_id"] == m["msg_id"] for x in book.store.rows("progress_updates", oid)):
            book.record_update(oid, m, r)
        fields = [("pieces_done", r.pieces_done), ("delay_days", r.delay_days), ("cause", r.cause),
                  ("workers_present", r.workers_present), ("workers_planned", r.workers_planned)]
        shown.append({"factory_id": m["factory_id"], "day": m["story_day"], "text": m["text"],
                      "read_by": r.meta.source if r.meta else "unavailable", "simulated": simulated_tag(m),
                      "fields": [{"name": k, "value": None if f.value is None else str(f.value),
                                  "quote": f.source_span, "status": f.status} for k, f in fields],
                      "notes": list(r.notes), "usable": r.pieces_done.status == "ok"})
    floor = [{"factory_id": x["factory_id"], "day": x["story_day"], "text": x["text"],
              "pieces_done": x["pieces_done_cum"], "workers_present": x["workers_present"],
              "workers_planned": x["workers_planned"]}
             for x in book.store.rows("progress_updates", oid) if x["reporter"] == "floor_rep" and x["story_day"] <= u]
    mism = [x for x in book.report_mismatches(oid) if x["day"] <= u]
    d = book.day(oid)
    done = {(x["factory_id"], x["day"]) for x in floor}
    return {"split_qty": qty, "upto": u, "updates": shown, "floor_reports": floor, "mismatches": mism,
            "floor_report_open": [f for f in qty if (f, d) not in done],
            "floor_script": floor_script(d)}


def floor_script(day: int) -> list[dict]:
    """The demo's scripted floor-representative counts for this day (developer placeholders): form defaults only."""
    if not FLOOR_REPORTS_PATH.exists():
        return []
    rows = json.loads(FLOOR_REPORTS_PATH.read_text(encoding="utf-8"))["reports"]
    return [r for r in rows if r["story_day"] == day]


@dataclass
class FollowUp:
    view: sv.ForecastView
    ups: tuple
    terms: tuple
    prev_p: float | None
    level: str
    mismatches: list[dict]
    bundle: sv.PlanBundle
    split_point: object


def follow_up(engine: Engine, book: sv.OrderBook, oid: str, client) -> FollowUp | None:
    """The forecast from the latest verified updates, the last rescue day and the rescue options; each forecast is
    recorded once on the timeline (app.py section_update)."""
    st = updates(engine, book, oid, client)
    if st is None:
        return None
    qty, u = st["split_qty"], st["upto"]
    ups = tuple(lp.latest_updates([x for x in book.updates(oid) if x.factory_id in qty and x.day <= u]))
    if not ups:
        return None
    b = bundle(engine, book, oid)
    terms = tuple(book.offer_terms(oid))
    v = engine.view(b, terms, ups)
    fc = v.forecasts[0]
    prev = book.previous_p(oid, fc.day)
    for f in v.forecasts:
        book.record_forecast(oid, f, v.last_day)
    level = lp.warning_level(fc, b.settings.target, prev)
    mm = [x for x in book.report_mismatches(oid) if x["factory_id"] == fc.factory_id and x["day"] == fc.day]
    return FollowUp(v, ups, terms, prev, level, mm, b, v.point)


def explanation(fu: FollowUp, client) -> dict | None:
    """The AI text beside the forecast: the brief box for whole styles (brief_v1), else the warning (warning_v1).
    None when the factories are on track (no text is needed)."""
    fc = fu.view.forecasts[0]
    if fu.level == "on track":
        return None
    if fc.whole_styles:
        br = sv.brief(fu.view, any(x["flagged"] for x in fu.mismatches), client)
        return {"kind": "brief", "decision": br.decision, "bullets": list(br.bullets), "headline": None,
                "text": None, "source": br.source, "level": fu.level}
    fcount = fu.mismatches[0]["factory_count"] if fu.mismatches and fc.reporter == "floor_rep" else None
    w = sv.warning(fu.bundle, fu.view, list(fu.ups), fu.prev_p, fcount, client)
    return {"kind": "warning", "decision": None, "bullets": [], "headline": w.headline, "text": w.explanation,
            "source": w.source, "level": fu.level}


# --- step 4: rescue ----------------------------------------------------------------------------------------------------

def chosen_option(book: sv.OrderBook, oid: str, fu: FollowUp):
    """The chosen rescue option, or None (a rejected move plan means choose again, as in the app)."""
    chosen = book.chosen_rescue(oid)
    if chosen is None:
        return None
    opt = next((o for o in fu.view.options if o.kind == chosen), None)
    if opt is not None and chosen == "move" and opt.replan is not None and \
            status_of(book, oid, opt.replan.new.plan.plan_id) == "rejected":
        return None
    return opt


def choose(book: sv.OrderBook, oid: str, fu: FollowUp, kind: str, role: str):
    opt = next((o for o in fu.view.options if o.kind == kind), None)
    if opt is None:
        raise ValueError(f"no rescue option {kind!r} today")
    if not opt.allowed:
        raise ValueError(f"{opt.title} is not possible: {opt.note}")
    book.choose_rescue(oid, opt, role)
    if kind == "move" and opt.replan is not None:
        book.propose(oid, opt.replan.new, "Rescue: move the shortfall")
    return opt


def rescue_drafts(engine: Engine, book: sv.OrderBook, oid: str, fu: FollowUp, client) -> list[dict]:
    """The messages the chosen rescue needs (app.py section_rescue / _surge_request): extra pieces to each new factory
    after an approved move, or the overtime request to the late factory. Drafted under the placeholder rule; sent
    only when a person approves."""
    opt = chosen_option(book, oid, fu)
    if opt is None:
        return []
    fc, b = fu.view.forecasts[0], fu.bundle
    lang = {p.factory_id: p.language for p in personas().personas}
    msgs = book.store.messages(oid)
    if opt.kind == "surge":
        extra = lp.surge_pieces(fc)
        language = lang.get(fc.factory_id, "English")
        d = sv.order_message(b.order, "surge", extra, fc.projected + extra, language,
                             lp.draft_surge_request(fc.factory_id, extra, fc.projected + extra, b.order, language),
                             (), client)
        sent = any(m["kind"] == "surge_request" for m in msgs)
        return [{"factory_id": fc.factory_id, "kind": "surge_request", "styles": [], "extra_pcs": extra,
                 "text": d.text, "source": d.source, "sent": sent, "msg_id": f"surge-{fc.factory_id}"}]
    if opt.kind != "move" or opt.replan is None or not was_approved(book, oid, opt.replan.new.plan.plan_id):
        return []
    rp = opt.replan
    extra = [(d["factory_id"], d["new_qty"] - d["old_qty"]) for d in rp.diff
             if d["new_qty"] > d["old_qty"] and d["factory_id"] not in fc.projections]
    moved = {d["factory_id"]: tuple(d.get("styles_in", ())) for d in rp.diff}
    sent = {m["factory_id"] for m in msgs if m["kind"] == "rescue_request"}
    out = []
    for f, n in extra:
        language = lang.get(f, "English")
        d = sv.order_message(b.order, "rescue", n, 0, language,
                             lp.draft_rescue_request(f, n, b.order, language, moved.get(f, ())), moved.get(f, ()),
                             client)
        out.append({"factory_id": f, "kind": "rescue_request", "styles": list(moved.get(f, ())), "extra_pcs": n,
                    "text": d.text, "source": d.source, "sent": f in sent, "msg_id": f"rescue-{f}"})
    return out


def send_rescue(engine: Engine, book: sv.OrderBook, oid: str, fu: FollowUp, role: str, client) -> int:
    """Approve and send the drafted rescue messages (a person's click; nothing goes automatically)."""
    drafts = [d for d in rescue_drafts(engine, book, oid, fu, client) if not d["sent"]]
    if not drafts:
        raise ValueError("nothing to send")
    day = book.day(oid)
    for d in drafts:
        book.send_message(oid, d["factory_id"], d["text"], role, f"{d['msg_id']}-day{day}", kind=d["kind"],
                          draft_of="template" if d["source"] == "template" else "llm")
    if drafts[0]["kind"] == "rescue_request":
        book.advance_to(oid, lp.UPDATE_DAY + 1, "rescue requests answered", role)
    return len(drafts)


def rescue_replies(book: sv.OrderBook, oid: str, fu: FollowUp, client) -> list[dict]:
    """The simulated answers to sent rescue requests, read under the quote rule."""
    drafts = [m for m in book.store.messages(oid) if m["kind"] == "rescue_request" and m["sent_day"] is not None]
    if not drafts:
        return []
    book.receive(oid, personas(), "rescue_reply", [m["factory_id"] for m in drafts])
    opt = chosen_option(book, oid, fu)
    extra_by = {}
    if opt is not None and opt.replan is not None:
        extra_by = {d["factory_id"]: d["new_qty"] - d["old_qty"] for d in opt.replan.diff}
    out = []
    for m in [m for m in book.store.messages(oid) if m["direction"] == "in" and m["kind"] == "rescue_reply"]:
        r = sv.read_reply(m["text"], extra_by.get(m["factory_id"], 0), client)
        out.append({"factory_id": m["factory_id"], "text": m["text"], "decision": r.decision,
                    "read_by": r.meta.source if r.meta else "unavailable", "simulated": simulated_tag(m)})
    return out


# --- step 5: gate QC -------------------------------------------------------------------------------------------------

def qc_prefill(book: sv.OrderBook, oid: str, fu: FollowUp | None) -> list[dict]:
    """Rows pre-filled from the expected pieces and the scripted delivery outcome (simulated placeholder shares);
    the inspector checks and records (app.py section_qc)."""
    alloc = book.approved_allocation(oid)
    if alloc is None:
        return []
    fc = fu.view.forecasts[0] if fu is not None else None
    script = {q.factory_id: q for q in personas().qc_script}
    expected = book.expected_pieces(oid, fc)
    rows = []
    for ln in alloc["lines"]:
        sc = script.get(ln["factory_id"])
        can = expected[ln["factory_id"]]
        received = round(can * (sc.delivered_share if sc else 1.0))
        rows.append({"factory_id": ln["factory_id"], "expected": can, "received": received,
                     "rejected": round(received * (sc.reject_share if sc else 0.0)),
                     "lot_rejected": bool(sc.lot_rejected) if sc else False,
                     "day": sc.story_day if sc else lp.QC_DAY, "placeholder": bool(sc and sc.placeholder)})
    return rows


# --- marketplace ---------------------------------------------------------------------------------------------------

def ranked(b: sv.PlanBundle) -> list:
    """Candidates in the interview's order (capacity, workers, capability, quality)."""
    return sorted(b.cands, key=lp.rank_key)
