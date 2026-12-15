"""Read-only MCP server for the Bunon demo: four tools an AI assistant can call over stdio.

    .venv\\Scripts\\python.exe bunon_mcp.py

Thin wrappers around `bunon/service.py` (and the `loop` functions it calls). Every number comes from the engine; there
is no LLM call here. The inputs are the committed demo fixtures: the pinned programme, the simulated factories' scripted
answers (the typed answer key in data/demo/personas_programme.json, not the LLM's reading) and the scripted floor count.

Local and read-only: the environment is forced to local storage with no DATABASE_URL before Bunon is imported, and no
order store is opened or written. All performance data is synthetic.
"""
from __future__ import annotations

import os

# Set before any bunon import: config reads some of these at import time, and .env never overrides a variable that is set.
os.environ.update({"BUNON_STORAGE": "local", "DATABASE_URL": "", "BUNON_LLM_MODE": "offline",
                   "BUNON_DEMO_PROGRAMME": "1", "BUNON_CALIBRATION": "1"})

import dataclasses  # noqa: E402
import json  # noqa: E402
from datetime import timedelta  # noqa: E402
from decimal import ROUND_HALF_UP, Decimal  # noqa: E402
from functools import lru_cache  # noqa: E402
from typing import Any  # noqa: E402

from mcp.server.fastmcp import FastMCP  # noqa: E402

from bunon import config as C  # noqa: E402
from bunon import flow as fl  # noqa: E402
from bunon import loop as lp  # noqa: E402
from bunon import optimizer as op  # noqa: E402
from bunon import personas as ps  # noqa: E402
from bunon import service as sv  # noqa: E402

DATA_NOTE = ("Demo data: factory IDs are pseudonymous, and all capacity, price and performance data is synthetic. "
             "Factory messages and counts are simulated.")
CHANCE_NOTE = ("The chance is that every factory ships by its date, counting the late factory's projected pieces as certain. "
               "It does not mean a full order: pieces that are short are a cost, shown separately.")
DEMO = "demo"   # the order id used with the read-only fixture store

mcp = FastMCP("bunon", instructions=(
    "Bunon plans which subcontract garment factories should make a buyer's order, and how to rescue it when one falls "
    "behind. These read-only tools describe one demo order (10 styles, day 0 = 3 January 2027). Quote the numbers as "
    "returned, do not calculate new ones, and say that the performance data is synthetic."))


# --- the demo, computed once per process ---------------------------------------------------------------------------

@lru_cache(maxsize=1)
def _world() -> op.World:
    return op.load_world()


@lru_cache(maxsize=1)
def _bundle() -> sv.PlanBundle:
    """The default demo plan. `quick` skips the over-cut curve and memo facts, which no tool shows (the three plans are
    the same either way), so the compliant-factory count, used only by the memo, is not needed."""
    return sv.compute_plans(_world(), op.demo_order(), sv.PlanSettings(), n_compliant=0, quick=True)


class _FixtureStore:
    """The demo fixtures as the rows `service.OrderBook` reads, so its own rules (which count the forecast uses, when two
    reports differ) apply without opening or writing a real store."""

    def __init__(self, day: int, floor: bool):
        reqs = lp.sourcing_list(_bundle())
        people = ps.load()
        offers, updates = [], []
        for r in reqs:
            for m in ps.messages_for(people, r.factory_id, "offer_reply"):
                e = m.expected
                offers.append({"factory_id": r.factory_id, "decision": e.decision or "none", "qty": e.qty,
                               "price_bdt_per_piece": e.price_bdt_per_piece,
                               "ship_date": e.ship_date.isoformat() if e.ship_date else None})
                if e.delay_days is not None:
                    updates.append(self._update(r.factory_id, m.story_day, None, e, "factory", "from offer"))
            for m in ps.messages_for(people, r.factory_id, "progress_update"):
                if m.story_day <= day:
                    updates.append(self._update(r.factory_id, m.story_day, m.expected.pieces_done, m.expected,
                                                "factory", "demo fixture"))
        if floor:
            for d in range(day + 1):
                for f in fl.floor_script(d):
                    updates.append({"factory_id": f["factory_id"], "story_day": d, "pieces_done_cum": f["pieces_done"],
                                    "delay_days": None, "workers_present": f["workers_present"],
                                    "workers_planned": f["workers_planned"], "reporter": "floor_rep",
                                    "parse_status": "floor representative"})
        self._rows = {"offers": offers, "progress_updates": updates, "sourcing_rounds": [{
            "factory_ids": json.dumps([r.factory_id for r in reqs]),
            "requested_qty": json.dumps({r.factory_id: r.qty for r in reqs}),
            "requested_date": json.dumps({r.factory_id: r.finish_by.isoformat() for r in reqs})}]}

    @staticmethod
    def _update(fid: str, day: int, pieces: int | None, e: ps.Expected, reporter: str, status: str) -> dict:
        return {"factory_id": fid, "story_day": day, "pieces_done_cum": pieces, "delay_days": e.delay_days,
                "workers_present": e.workers_present, "workers_planned": e.workers_planned, "reporter": reporter,
                "parse_status": status}

    def rows(self, table: str, order_id: str) -> list[dict]:
        return self._rows[table]


@lru_cache(maxsize=64)
def _view(day: int, floor: bool = False) -> sv.ForecastView | None:
    """The follow-up step on this day: from the factories' own counts, or (`floor`) with the floor representative's count
    in place of the factory's, as the app does once it is posted. None before the first update."""
    book = sv.OrderBook(_FixtureStore(day, floor))
    ups = tuple(lp.latest_updates(book.updates(DEMO)))
    if not ups:
        return None
    last = max(u.day for u in ups)
    if last < day:   # nothing new since: the same view as on the day of the latest update
        return _view(last, floor)
    return sv.forecast_view(_world(), _bundle(), book.offer_terms(DEMO), list(ups))


@lru_cache(maxsize=64)
def _options(day: int) -> list:
    """The rescue options if the exporter acts on this day. After the latest update's day they are scored again, because
    a factory that starts later has less time."""
    view = _view(day)
    fc = view.forecasts[0]
    if day == fc.day:
        return view.options
    declined = [o.factory_id for o in sv.OrderBook(_FixtureStore(day, False)).offer_terms(DEMO) if o.decision == "reject"]
    return lp.rescue_options(_world(), _bundle(), view.point, view.cands, fc, declined, day)


def _pct(x: float | None) -> float | None:
    """A share as a percentage to one decimal, rounded half up as in the published numbers (0.9555 is 95.6)."""
    return None if x is None else float((Decimal(str(round(x, 6))) * 100).quantize(Decimal("0.1"), ROUND_HALF_UP))


def _bdt(x: float | None) -> int | None:
    return None if x is None else round(x)


def _check_day(day: int) -> None:
    last = lp.deadline_day(_bundle().order)
    if not 0 <= day <= last:
        raise ValueError(f"day must be between 0 (order received) and {last} (the buyer's deadline); got {day}")


def _date(day: int) -> str:
    return (C.AS_OF + timedelta(days=day)).isoformat()


# --- the tools -----------------------------------------------------------------------------------------------------

@mcp.tool()
def list_styles() -> dict[str, Any]:
    """List the 10 styles of the demo order, each with its order quantity in pieces and the factory Bunon's plan gives
    it to.

    Use this to answer "what is in the order?" or "who makes style S07?". A style is never split between factories.
    Factories are pseudonymous IDs such as F0288. The assignment is the original plan, before any rescue."""
    b = _bundle()
    maker = {s: ln.factory_id for ln in b.rec.plan.lines for s, _ in ln.styles}
    return {"total_pieces": b.order.subcontract_qty, "deadline": b.order.deadline.isoformat(),
            "styles": [{"style": s.style_id, "quantity_pieces": s.qty, "factory_id": maker[s.style_id]}
                       for s in b.order.styles],
            "note": DATA_NOTE}


@mcp.tool()
def get_plan_summary() -> dict[str, Any]:
    """Compare Bunon's recommended plan with the naive plan (cheapest factories, trusting the capacity they declare).

    For each plan: the chance, in percent, that every factory ships by its date; the cash cost; the expected cost of
    short pieces (lost sales on short and rejected pieces, less what rejects sell for); and the total expected cost,
    which is the cash cost plus the short-piece cost. Costs are in Bangladeshi taka (BDT). The naive plan has the lower
    cash cost; say so when you compare them. The synthetic data is calibrated so that the naive plan's chance is about
    90%, so that figure is an assumption, not a finding."""
    b = _bundle()

    def row(point) -> dict[str, Any]:
        short = op.quality_cost_bdt(point.risk, b.params)
        return {"on_time_chance_pct": _pct(point.risk.p_meet_qty), "cash_cost_bdt": _bdt(point.plan.cost_total),
                "short_piece_cost_bdt": _bdt(short), "total_expected_cost_bdt": _bdt(point.plan.cost_total + short),
                "factories": [{"factory_id": ln.factory_id, "pieces": ln.qty} for ln in point.plan.lines]}

    return {"target_on_time_chance_pct": _pct(b.settings.target), "bunon_plan": row(b.rec),
            "naive_plan": row(b.comp["baseline"]), "note": DATA_NOTE}


@mcp.tool()
def get_factory_status(factory_id: str, day: int) -> dict[str, Any]:
    """How one factory is doing on a day of the demo order: pieces done, output against its daily target, and the pieces
    it is projected to finish and to be short by its ship date.

    Args:
        factory_id: a factory in the plan, for example "F1558" (see list_styles).
        day: the order's day, 0 (3 January 2027) to 28 (the buyer's deadline). F1558 reports on day 12, F0288 on day 14.

    The main figures use the factory's own latest report; `report_day` says when it was made. If the exporter's floor
    representative counted the same day, `floor_representative` gives that count, how far apart the two are, whether the
    gap is flagged, and the projection from the floor's count, which is the one the app uses once it is posted.
    `order_on_time_chance_pct` is for the whole order and can be high while pieces are short: read it with `short_pieces`.
    `status` is "no update yet" before the factory's first report."""
    _check_day(day)
    fid = factory_id.strip().upper()
    planned = {ln.factory_id: ln.qty for ln in _bundle().rec.plan.lines}
    if fid not in planned:
        raise ValueError(f"{fid} is not making anything in this plan; the factories are {', '.join(sorted(planned))}")
    out: dict[str, Any] = {"factory_id": fid, "day": day, "date": _date(day), "planned_pieces": planned[fid]}
    reports = [u for u in sv.OrderBook(_FixtureStore(day, False)).updates(DEMO) if u.factory_id == fid]
    if not reports:
        return {**out, "status": "no update yet", "note": DATA_NOTE}

    def projection(view) -> dict[str, Any]:
        fc = next(f for f in view.forecasts if f.factory_id == fid)
        return {"pieces_done": fc.pieces_done, "output_vs_daily_target_pct": _pct(fc.output_ratio),
                "projected_pieces": fc.projected, "short_pieces": fc.shortfall}

    view = _view(day)
    fc = next(f for f in view.forecasts if f.factory_id == fid)
    own = dataclasses.replace(fc, output_ratios=())   # the engine's own rule, for this factory alone
    out |= {"status": "behind target" if own.behind_target else "on track",
            "report_day": lp.latest_updates(reports)[0].day, **projection(view),
            "order_on_time_chance_pct": _pct(fc.p_after), "chance_note": CHANCE_NOTE, "floor_representative": None}
    mismatches = [m for m in sv.OrderBook(_FixtureStore(day, True)).report_mismatches(DEMO) if m["factory_id"] == fid]
    if mismatches:
        m = mismatches[-1]
        out["floor_representative"] = {
            "day": m["day"], "factory_count": m["factory_count"], "floor_count": m["floor_count"],
            "difference_pct": _pct(m["diff_pct"]), "flagged": m["flagged"],
            "projection_from_floor_count": projection(_view(day, floor=True))}
    return {**out, "note": DATA_NOTE}


@mcp.tool()
def get_rescue_options(day: int) -> dict[str, Any]:
    """The ways to rescue the demo order once a factory has fallen behind, and the last day an outside factory can still
    take over a whole style.

    Args:
        day: the order's day, 0 (3 January 2027) to 28 (the buyer's deadline). The first update arrives on day 12.

    Each option has the order's on-time chance in percent, the extra cost and the expected cost of short pieces (both in
    BDT), and whether it is available. A null number means the engine does not price that option; `details` says why or
    gives the terms. Always give the chance together with the short-piece cost: an option can ship on time and still be
    thousands of pieces short. The numbers use the factories' own counts, as of `based_on_update_day`. The options are for the
    factory furthest behind. `last_rescue_day` is null when no outside factory can take a whole style any more. Do not
    pick an option for the user as if it were decided: a person at the exporter chooses and approves it."""
    _check_day(day)
    view = _view(day)
    if view is None:
        return {"day": day, "date": _date(day), "status": "no update yet, so nothing to rescue", "options": [],
                "note": DATA_NOTE}
    fc = view.forecasts[0]
    return {"day": day, "date": _date(day), "based_on_update_day": fc.day, "late_factory_id": fc.factory_id,
            "short_pieces": fc.shortfall, "last_rescue_day": view.last_day,
            "last_rescue_day_passed": view.last_day is None or day > view.last_day,
            "factory_that_can_help": view.last_by,
            "options": [{"option": o.kind, "title": o.title, "available": o.allowed,
                         "on_time_chance_pct": _pct(o.p_after), "extra_cost_bdt": _bdt(o.cost_delta_bdt),
                         "short_piece_cost_bdt": _bdt(o.quality_cost_bdt), "details": o.note} for o in _options(day)],
            "chance_note": CHANCE_NOTE, "note": DATA_NOTE}


if __name__ == "__main__":
    mcp.run(transport="stdio")
