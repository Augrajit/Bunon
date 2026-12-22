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
import time
from dataclasses import dataclass

from bunon import config as C
from bunon import loop as lp
from bunon import optimizer as op
from bunon import outlook as ol
from bunon import personas as ps
from bunon import service as sv
from bunon.llm import offline_copy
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

class Computing(Exception):
    """An engine step is still running in the background (D41). The API answers 202 with this progress; the front end
    shows "recalculating" and asks again."""

    def __init__(self, what: str, stage: str, fraction: float, elapsed_s: float):
        super().__init__(f"{what}: {stage}")
        self.what, self.stage, self.fraction, self.elapsed_s = what, stage, fraction, elapsed_s


class Job:
    """One background engine step: its progress (stage, fraction), and its result or error when done."""

    def __init__(self, what: str):
        self.what, self.started = what, time.time()
        self.stage, self.fraction = "starting", 0.0
        self.result: object = None
        self.error: BaseException | None = None
        self.done = threading.Event()

    def say(self, stage: str, fraction: float) -> None:
        self.stage, self.fraction = stage, max(self.fraction, fraction)


class Engine:
    """The world, the data report and the cached engine results (plan bundles; split, forecast and trial steps). One
    per API process. Long steps run as background jobs (D41): a request waits up to `wait_s` and otherwise gets
    `Computing` with the job's progress. A snapshot of the cache can be written at image build time and loaded at
    boot (`save`/`load`), so a small host does not recompute the demo path (D40)."""

    MEMO_MAX = 256

    def __init__(self) -> None:
        import os
        self._lock = threading.Lock()
        self._world: op.World | None = None
        self._public: dict | None = None
        self._bundles: dict[tuple[str, str], sv.PlanBundle] = {}
        self._memo: dict[tuple, object] = {}
        self._jobs: dict[tuple, Job] = {}
        self._asks: dict[str, object] = {}
        self._photos: dict[str, object] = {}
        self._docs: dict[str, object] = {}
        self.snapshot_loaded = False
        self.snapshot_status = "none"   # none / loaded / missing / version mismatch / unreadable (shown by /health)
        self.wait_s = float(os.environ.get("BUNON_API_WAIT", "3"))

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

    def records(self) -> dict[str, tuple[int, int]]:
        """D52: each factory's past jobs and how many shipped on the promised date (synthetic history), counted once."""
        return self._cached(("records",), "Counting past jobs", lambda: ol.records(self.public["history"]))

    def report(self) -> dict:
        meta = self.public["meta"]
        return json.loads(meta.loc[meta["key"] == "report", "value"].iloc[0])

    # --- background jobs -----------------------------------------------------------------------------------------
    def _run(self, key: tuple, what: str, fn, store, wait: float | None = None):
        """Start `fn(job)` once per key in a thread; `store(result)` keeps the result. Wait `wait` seconds (default
        wait_s; None in `block` callers means until done) and raise Computing if it is still running. A failed job
        raises its error once, so the next request starts it again."""
        with self._lock:
            job = self._jobs.get(key)
            if job is None:
                job = self._jobs[key] = Job(what)

                def work(j=job):
                    try:
                        j.result = fn(j)
                        store(j.result)
                    except BaseException as e:  # handed to the caller below
                        j.error = e
                    finally:
                        j.done.set()

                threading.Thread(target=work, daemon=True, name="bunon-job").start()
        job.done.wait(self.wait_s if wait is None else (None if wait == float("inf") else wait))
        if not job.done.is_set():
            raise Computing(job.what, job.stage, job.fraction, time.time() - job.started)
        with self._lock:
            if self._jobs.get(key) is job:
                del self._jobs[key]
        if job.error is not None:
            raise job.error
        return job.result

    def progress(self) -> list[dict]:
        with self._lock:
            return [{"what": j.what, "stage": j.stage, "fraction": j.fraction,
                     "elapsed_s": round(time.time() - j.started, 1)} for j in self._jobs.values()]

    # --- plans -------------------------------------------------------------------------------------------------------
    def plans(self, order: OrderConstraints, s: sv.PlanSettings | None = None, full: bool = False,
              block: bool = False) -> sv.PlanBundle:
        """The order's plans, cached per (order, settings) for every visitor (D41): first the three plans (about a third
        of the work), then, in the background, the naive match, the over-cut curve and the memo's facts. `full` waits for
        those too. Raises Computing while running, unless `block`."""
        s = s or sv.PlanSettings()
        key = (order.model_dump_json(), s.model_dump_json())
        wait = float("inf") if block else None

        def keep(b):
            self._bundles[key] = b

        b = self._bundles.get(key)
        if b is None:
            b = self._run(("plans", key), "Computing the plans",
                          lambda j: sv.compute_plans(self.world, order, s, self.report()["compliant_tee"], quick=True,
                                                     progress=j.say), keep, wait)
        if b.complete:
            return b
        first = b

        def finish(j):
            return sv.refine(self.world, first, self.report()["compliant_tee"], j.say)

        if full or block:
            return self._run(("refine", key), "Finishing the comparison", finish, keep, wait)
        try:  # start the refinement in the background; answer with the first plans now
            return self._run(("refine", key), "Finishing the comparison", finish, keep, 0.0)
        except Computing:
            return first

    def ready(self) -> bool:
        return bool(self._bundles)

    def warm(self) -> None:
        """Boot precompute: the demo order exactly as the front end confirms it (intake read from the cache, the
        form's pre-filled values), then the plain demo order (the marketplace before any order)."""
        o = demo_intake_order()
        if o is not None:
            self.plans(o, block=True)
        self.plans(op.demo_order(), block=True)

    # Engine steps on top of a bundle, cached on plain values (OfferTerms and Update are frozen dataclasses).
    def _cached(self, key: tuple, what: str, fn):
        if key in self._memo:
            return self._memo[key]

        def keep(out):
            with self._lock:
                if len(self._memo) >= self.MEMO_MAX:
                    self._memo.pop(next(iter(self._memo)))
                self._memo[key] = out

        return self._run(key, what, lambda j: fn(), keep)

    def split(self, b: sv.PlanBundle, offers: tuple) -> tuple:
        return self._cached(("split", _bkey(b), offers), "Splitting the order over the offers",
                            lambda: sv.split(self.world, b, list(offers)))

    def view(self, b: sv.PlanBundle, offers: tuple, ups: tuple) -> sv.ForecastView:
        return self._cached(("view", _bkey(b), offers, ups), "Re-forecasting the order and scoring the rescues",
                            lambda: sv.forecast_view(self.world, b, list(offers), list(ups)))

    def trial(self, b: sv.PlanBundle, factory_id: str):
        return self._cached(("trial", _bkey(b), factory_id), "Pricing a trial style",
                            lambda: sv.trial_style(self.world, b, factory_id))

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
            self.snapshot_status = "missing"
            return False
        try:
            with open(path, "rb") as fh:
                d = pickle.load(fh)  # noqa: S301 - our own build artefact, checked against the code version below
        except Exception as e:  # a broken file: compute instead
            self.snapshot_status = f"unreadable ({type(e).__name__})"
            return False
        if d.get("version") != self.code_version():
            self.snapshot_status = (f"version mismatch (built {str(d.get('version'))[:8]}, running "
                                    f"{self.code_version()[:8]})")
            return False
        self._bundles.update(d["bundles"])
        self._memo.update(d["memo"])
        self.snapshot_loaded = True
        self.snapshot_status = f"loaded ({len(d['bundles'])} plans, {len(d['memo'])} results)"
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

def bundle(engine: Engine, book: sv.OrderBook, oid: str, full: bool = False) -> sv.PlanBundle:
    """The order's plans with the default planning settings (the API has no settings sidebar yet). `full`: wait for the
    naive match, the over-cut curve and the memo's facts too (D41). Raises Computing while they run."""
    return engine.plans(book.order(oid), full=full)


# --- "Ask Bunon" as a background job (D41) ----------------------------------------------------------------------------

ASK_LIMIT_S = 60.0         # the visitor is told "too slow on this server" after this; the job may still finish
ASK_HARD_STOP_S = 600.0    # the analyst loop stops between steps after this, whatever happens


class AskJob:
    def __init__(self, session: str, question: str):
        import secrets
        self.id, self.session, self.question = secrets.token_hex(8), session, question
        self.started = time.time()
        self.steps: list[dict] = []
        self.run = None            # analyst.AnalystRun when finished
        self.error: str | None = None
        self.done = threading.Event()
        self.finished: float | None = None

    def status(self, limit_s: float) -> str:
        if self.done.is_set():
            return "error" if self.error else "done"
        return "timeout" if time.time() - self.started >= limit_s else "running"


def ask(engine: Engine, order: OrderConstraints, question: str, session: str, client_factory,
        limit_s: float | None = None) -> AskJob:
    """Start (or answer from the cache) a what-if question. The engine work runs in a thread; each model and tool step
    is recorded as it runs, for the front end to show. An answered question is kept for every visitor (the examples are
    in the build-time snapshot), so it answers instantly next time."""
    import os
    limit = limit_s if limit_s is not None else float(os.environ.get("BUNON_ASK_LIMIT_S", ASK_LIMIT_S))
    q = " ".join(question.split())
    job = AskJob(session, q)
    job.limit_s = limit
    s = sv.PlanSettings()
    key = ("ask", order.model_dump_json(), s.model_dump_json(), q)
    with engine._lock:
        engine._asks[job.id] = job
        if len(engine._asks) > 200:
            engine._asks.pop(next(iter(engine._asks)))
    if key in engine._memo:
        job.run = engine._memo[key]
        job.steps = [{"kind": "tool", "name": c.name, "args": c.args, "ok": c.ok, "done": True} for c in job.run.calls]
        job.finished = job.started
        job.done.set()
        return job

    def work():
        try:
            job.steps.append({"kind": "prepare", "name": "plans", "args": {}, "ok": True, "done": False})
            b = engine.plans(order, s, full=True, block=True)
            job.steps[-1]["done"] = True

            def on_step(ev):
                if ev["done"] and job.steps and job.steps[-1]["name"] == ev["name"] and not job.steps[-1]["done"]:
                    job.steps[-1] = ev
                else:
                    job.steps.append(ev)

            run = sv.ask(engine.world, b, q, client_factory(), on_step=on_step,
                         should_stop=lambda: time.time() - job.started > ASK_HARD_STOP_S)
            job.run = run
            if run.source in ("cache", "live", "template") and not any("time limit" in e for e in run.errors):
                with engine._lock:
                    engine._memo[key] = run
        except Exception as e:  # shown to the visitor as an error with a retry
            job.error = str(e) or type(e).__name__
        finally:
            job.finished = time.time()
            job.done.set()

    threading.Thread(target=work, daemon=True, name="bunon-ask").start()
    job.done.wait(min(engine.wait_s, limit))
    return job


def ask_job(engine: Engine, job_id: str, session: str) -> AskJob | None:
    job = engine._asks.get(job_id)
    return job if job is not None and job.session == session else None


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
    if to in ("update", "update2", "qc"):   # D49: production starts only on orders every factory has confirmed
        waiting = [c["factory_id"] for c in book.order_confirmations(oid) if c["status"] != "confirmed"]
        if waiting:
            raise ValueError(f"waiting for {', '.join(waiting)} to confirm the order in the factory's app")
    if to == "update2" and book.chosen_rescue(oid) is not None:
        raise ValueError("a rescue was already chosen")
    return book.advance_to(oid, day, reason, role)


def plan_summary(pt) -> str:
    return (f"{len(pt.plan.lines)} factories, {pt.plan.total_allocated:,} pcs, P {pt.risk.p_meet_qty:.3f}, "
            f"{pt.plan.cost_total:,.0f} BDT")


JUMP_NOTE = "Demo shortcut used: every step up to day 12 taken with its default choice; the factories' confirmations are simulated"


def jump_to_day12(engine: Engine, book: sv.OrderBook, oid: str, role: str, client) -> None:
    """D52, demo workspaces only: the presenter's shortcut. Takes the steps left before day 12 through the same functions
    as the buttons, each with its default choice (approve the plan, send the drafts, approve the split, both factories
    confirm), and stops when the daily updates arrive, before any floor report. Safe to call again after Computing."""
    from bunon.store import FACTORY_ROLES
    sv._require_exporter(role, "use the demo shortcut")
    if book.day(oid) >= lp.UPDATE_DAY:
        raise ValueError(f"this order is already on day {book.day(oid)}")
    b = bundle(engine, book, oid)
    if b.rec.risk is None:
        raise ValueError("no feasible plan, so there is nothing to jump to")
    if not any(e["kind"] == "demo_shortcut" for e in book.timeline(oid)):
        book._event(oid, "demo_shortcut", JUMP_NOTE, role)
    if not was_approved(book, oid, b.rec.plan.plan_id):
        book.decide(oid, "plan", b.rec, "Initial plan", "approved", role, plan_summary(b.rec))
    if not book.round_sent(oid):
        book.draft_round(oid, b, personas(), client)
        book.approve_round(oid, role)
    if book.day(oid) < lp.REPLY_DAY:
        advance(book, oid, "replies", role)
    if not split_approved(book, oid):
        res, _, _, _ = split(engine, book, oid, client)
        if res is None or res.recommended.risk is None:
            raise ValueError("the factories that said yes cannot cover the order")
        book.decide(oid, "split", res.recommended, "Split from offers", "approved", role, plan_summary(res.recommended))
        book.send_order_confirmations(oid, [ln.model_dump() for ln in res.recommended.plan.lines], role)
    for c in book.order_confirmations(oid):
        if c["status"] != "confirmed":
            book.answer_order(oid, c["factory_id"], "confirm", "", FACTORY_ROLES[0])
    advance(book, oid, "update", role)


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
        if m["draft_of"] in sv.TYPED_SOURCES:  # typed by the factory, or a register page a person confirmed
            shown.append({"factory_id": m["factory_id"], "day": m["story_day"], "text": m["text"],
                          "read_by": "factory" if m["draft_of"] == sv.FACTORY_FORM else "register photo",
                          "simulated": None, "fields": [], "notes": [], "usable": True})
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
    latest = {(x["factory_id"], x["day"]): i for i, x in enumerate(floor)}   # D52: earlier counts stay, marked corrected
    floor = [{**x, "corrected": latest[(x["factory_id"], x["day"])] != i} for i, x in enumerate(floor)]
    mism = [x for x in book.report_mismatches(oid) if x["day"] <= u]
    d = book.day(oid)
    done = {(x["factory_id"], x["day"]) for x in floor}
    return {"split_qty": qty, "upto": u, "updates": shown, "floor_reports": floor, "mismatches": mism,
            "floor_report_open": [f for f in qty if (f, d) not in done],
            "floor_report_correctable": [f for f in qty if (f, d) in done] if book.chosen_rescue(oid) is None else [],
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
    days_to_act: int | None = None      # D52: outlook.level
    loss: object | None = None          # D52: outlook.Losses (whole styles)
    before: dict | None = None          # D52: the same view on the factories' own reports, when a floor count replaced one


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
    level, left = ol.level(fc, v.last_day, prev)
    mm = [x for x in book.report_mismatches(oid) if x["factory_id"] == fc.factory_id and x["day"] == fc.day]
    return FollowUp(v, ups, terms, prev, level, mm, b, v.point, left, ol.losses(v, b.order) if fc.whole_styles else None,
                    _before_floor(engine, book, oid, b, terms, ups, qty, u))


def _before_floor(engine: Engine, book: sv.OrderBook, oid: str, b, terms: tuple, ups: tuple, qty: dict, u: int) -> dict | None:
    """What the screen would say on the factories' own reports alone, when a floor count replaced one of them (D52: the
    floor count must visibly matter). None when there is no floor count, or the factory sent no report of its own."""
    floored = {x.factory_id: x for x in ups if x.reporter == "floor_rep"}
    if not floored:
        return None
    own = tuple(lp.latest_updates([x for x in book.updates(oid) if x.factory_id in qty and x.day <= u
                                   and x.reporter != "floor_rep"]))
    told = {x.factory_id: x for x in own}
    if not set(floored) <= set(told):
        return None
    v = engine.view(b, terms, own)
    fc = v.forecasts[0]
    f = next(x.factory_id for x in ups if x.factory_id in floored)
    return {"factory_id": f, "factory_count": told[f].pieces_done, "floor_count": floored[f].pieces_done,
            "short": fc.order_shortfall, "loss": ol.losses(v, b.order) if fc.whole_styles else None,
            "level": ol.level(fc, v.last_day)}


def explanation(fu: FollowUp, client) -> dict | None:
    """The AI text beside the forecast: the brief box for whole styles (brief_v1), else the warning (warning_v1).
    None when the factories are on track (no text is needed)."""
    fc = fu.view.forecasts[0]
    if fu.level == "on track":
        return None
    if fc.whole_styles and fc.order_shortfall <= 0:   # D52: slower than planned, but the spare days still cover it
        return {"kind": "brief", "decision": f"Output at **{fc.factory_id}** is below its daily target, but its spare days "
                "still cover every piece.", "bullets": ["No rescue is needed yet; check the next count."], "headline": None,
                "text": None, "source": "template", "level": fu.level}
    if fc.whole_styles:
        # D52: cached AI text or the code's text; a judge's own floor count must never wait for a live call
        above = any(x["flagged"] and x["floor_count"] > x["factory_count"] for x in fu.mismatches)
        br = sv.brief(fu.view, any(x["flagged"] for x in fu.mismatches) and not above, offline_copy(client), loss=fu.loss,
                      above=above)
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


# --- D43: photos of a register page or a fabric challan -----------------------------------------------------------------

def _split_point(engine: Engine, book: sv.OrderBook, oid: str):
    """The approved split (the plan the factories work to), or None before it is approved."""
    res, _, _, _ = split(engine, book, oid, offline_copy(None))
    return res.recommended if res is not None and split_approved(book, oid) else None


def fabric_booking(engine: Engine, book: sv.OrderBook, oid: str) -> dict[str, tuple[str, float]]:
    """style -> (factory, fabric booked in kg) from the approved split's cut pieces and the delivery orders' fabric
    rates (programme.fabric_kg_per_piece, with the waste allowance). Code only."""
    from bunon import programme as pg
    pt = _split_point(engine, book, oid)
    if pt is None:
        return {}
    by_style = {s.style_id: s for s in book.order(oid).styles}
    out = {}
    for ln in pt.plan.lines:
        for sid, cut in ln.styles:
            if sid in by_style:
                out[sid] = (ln.factory_id, pg.fabric_kg_per_piece(by_style[sid]) * cut)
    return out


def fabric_view(engine: Engine, book: sv.OrderBook, oid: str) -> list[dict]:
    """Fabric received against the booking, per style; needed by day 2, when production starts (loop.REPLY_DAY)."""
    from bunon import programme as pg
    by_style = {s.style_id: s for s in book.order(oid).styles}
    return [{**r, "note": pg.fabric_note(by_style[r["style"]], r["booked_kg"])}
            for r in book.fabric_status(oid, fabric_booking(engine, book, oid), lp.REPLY_DAY)]


def photo_context(engine: Engine, book: sv.OrderBook, oid: str):
    """What the code checks a photo against: the order's dates, each factory's pieces in the approved plan, and the
    styles' cut pieces, colours and booked fabric."""
    from bunon import photos as ph
    o = book.order(oid)
    alloc = book.approved_allocation(oid)
    factories = {ln["factory_id"]: int(ln["qty"]) for ln in alloc["lines"]} if alloc else {}
    booking = fabric_booking(engine, book, oid)
    styles = {}
    for s in o.styles:
        styles[s.style_id] = (s.qty, tuple(s.colours), booking.get(s.style_id, ("", 0.0))[1])
    return ph.PhotoContext(C.AS_OF, o.deadline, factories, styles)


class PhotoJob:
    def __init__(self, session: str, kind: str, sha256: str):
        import secrets
        self.id, self.session, self.kind, self.sha256 = secrets.token_hex(8), session, kind, sha256
        self.started, self.finished = time.time(), None
        self.reading = None
        self.error: str | None = None
        self.done = threading.Event()

    def status(self) -> str:
        if self.done.is_set():
            if self.error:
                return "error"
            return {"disabled": "disabled", "unavailable": "unavailable"}.get(self.reading.source, "done")
        return "timeout" if time.time() - self.started >= C.PHOTO_TIME_LIMIT_S else "running"


def read_photo(engine: Engine, book: sv.OrderBook, oid: str, session: str, kind: str, image: bytes, mime: str,
               factory_id: str | None, client_factory) -> PhotoJob:
    """Read a photo in the background (the AI, then the code checks). Returns at once or after a few seconds; poll
    `photo_job`. Nothing is saved: the person confirms the fields and the app saves through service.py."""
    from bunon import photos as ph
    from bunon.llm import image_digest
    ctx = photo_context(engine, book, oid)
    job = PhotoJob(session, kind, image_digest(image))
    with engine._lock:
        engine._photos[job.id] = job
        if len(engine._photos) > 100:
            engine._photos.pop(next(iter(engine._photos)))

    def work():
        try:
            job.reading = ph.read_photo(kind, image, mime, ctx, factory_id, client_factory())
        except Exception as e:  # shown with a retry
            job.error = str(e) or type(e).__name__
        finally:
            job.finished = time.time()
            job.done.set()

    threading.Thread(target=work, daemon=True, name="bunon-photo").start()
    job.done.wait(min(engine.wait_s, C.PHOTO_TIME_LIMIT_S))
    return job


def photo_job(engine: Engine, job_id: str, session: str) -> PhotoJob | None:
    job = getattr(engine, "_photos", {}).get(job_id)
    return job if job is not None and job.session == session else None


def demo_photos() -> list[dict]:
    """The team's hand-written demo photos (invented names), each with a side file <name>.json:
    {"kind": "register" | "challan", "factory_id": "F1558", "label": "...", "simulated": true}. Answer keys for the
    evaluation are <name>.answer.json (tools/eval_photos.py). Real documents are never here."""
    out = []
    if not C.PHOTO_DIR.exists():
        return out
    for p in sorted(C.PHOTO_DIR.iterdir()):
        if p.suffix.lower() not in (".jpg", ".jpeg", ".png", ".webp"):
            continue
        meta = p.with_suffix(".json")
        m = json.loads(meta.read_text(encoding="utf-8")) if meta.exists() else {}
        out.append({"name": p.name, "kind": m.get("kind", "register"), "factory_id": m.get("factory_id"),
                    "label": m.get("label", p.stem), "simulated": bool(m.get("simulated", True))})
    return out


def demo_photo_bytes(name: str) -> tuple[bytes, str]:
    """One demo photo's bytes and type; only files directly in data/demo/photos/ (no paths)."""
    from pathlib import Path
    if Path(name).name != name or name.startswith("."):
        raise ValueError("not a demo photo")
    p = C.PHOTO_DIR / name
    if not p.is_file() or p.suffix.lower() not in (".jpg", ".jpeg", ".png", ".webp"):
        raise ValueError("not a demo photo")
    mime = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}[p.suffix.lower()]
    return p.read_bytes(), mime


# --- D44: reading a delivery order at intake (no order yet) ------------------------------------------------------------

class DocJob:
    def __init__(self, session: str, name: str, sha256: str):
        import secrets
        self.id, self.session, self.name, self.sha256 = secrets.token_hex(8), session, name, sha256
        self.started, self.finished = time.time(), None
        self.reading = None
        self.error: str | None = None
        self.done = threading.Event()

    def status(self) -> str:
        if self.done.is_set():
            if self.error:
                return "error"
            return {"disabled": "disabled", "unavailable": "unavailable"}.get(self.reading.source, "done")
        return "timeout" if time.time() - self.started >= C.DOC_TIME_LIMIT_S else "running"


def read_document(engine: Engine, session: str, name: str, text: str, demo: bool, client_factory) -> DocJob:
    """Read a delivery order's text in the background (the AI under the quote rule, then the code's checks). Returns at
    once or after a few seconds; poll `doc_job`. Nothing is saved: the person confirms the styles at intake."""
    from bunon import docread as dr
    job = DocJob(session, name, dr.text_digest(text.strip()))
    with engine._lock:
        docs = engine._docs
        docs[job.id] = job
        if len(docs) > 200:
            docs.pop(next(iter(docs)))

    def work():
        try:
            job.reading = dr.read_text(name, text, demo=demo, client=client_factory())
        except Exception as e:  # shown with a retry
            job.error = str(e) or type(e).__name__
        finally:
            job.finished = time.time()
            job.done.set()

    threading.Thread(target=work, daemon=True, name="bunon-doc").start()
    job.done.wait(min(engine.wait_s, C.DOC_TIME_LIMIT_S))
    return job


def doc_job(engine: Engine, job_id: str, session: str) -> DocJob | None:
    job = engine._docs.get(job_id)
    return job if job is not None and job.session == session else None
