"""Export the day-12 "follow-up & rescue" state of the demo programme as JSON for the front-end style study
(STYLE_GUIDE.md). Every number comes from the engine (the same calls the Streamlit app makes on the demo path:
F1558's day-12 update, then the floor representative's count), and the warning text is the cached AI answer
(offline; a template if not cached). This is a snapshot for the three style mockups only; the real front end reads
the same data from the API (FRONTEND_PLAN.md).

    python tools/export_step4_fixture.py   # writes frontend/src/fixtures/step4.json
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from bunon import agent as ag  # noqa: E402
from bunon import config as C  # noqa: E402
from bunon import loop as lp  # noqa: E402
from bunon import optimizer as op  # noqa: E402
from bunon import personas as ps  # noqa: E402
from bunon import service as sv  # noqa: E402
from bunon.llm import LLMClient  # noqa: E402
from bunon.store import Store  # noqa: E402

OUT = ROOT / "frontend" / "src" / "fixtures" / "step4.json"


def main() -> None:
    world = op.load_world()
    b = sv.compute_plans(world, op.demo_order(), sv.PlanSettings(), n_compliant=442)
    pf = ps.load()
    offers = []
    for r in lp.sourcing_list(b):
        m = ps.messages_for(pf, r.factory_id, "offer_reply")
        e = m[0].expected if m else None
        offers.append(lp.OfferTerms(r.factory_id, e.decision if e else "none", e.qty if e else None,
                                    e.delay_days if e else None, r.qty, e.price_bdt_per_piece if e else None))
    res, cands = lp.split_from_offers(world, b, offers)
    pt = res.recommended
    factory_msg = ps.messages_for(pf, "F1558", "progress_update")[0]
    floor = json.loads((ROOT / "data" / "demo" / "floor_reports.json").read_text(encoding="utf-8"))["reports"][0]
    ups = [lp.Update("F1558", floor["pieces_done"], factory_msg.expected.delay_days, lp.UPDATE_DAY,
                     floor["workers_present"], floor["workers_planned"], "floor_rep")]
    fc = lp.forecast_from_updates(world, b, pt, cands, ups)[0]
    excl = {ln.factory_id for ln in pt.plan.lines}
    last, last_by = lp.last_style_rescue_day(world, b, pt, fc, excl, today=fc.day)
    opts = lp.rescue_options(world, b, pt, cands, fc, [], fc.day)
    rows = [(f, s, got, pt.plan.style_qty.get(s, 0)) for f, s, got, _ in lp.projected_by_style(pt, fc.projections)]
    short_styles = "; ".join(f"{s} at {f} ({got:,} of {q:,})" for f, s, got, q in rows if got < q) or None
    short_cost = next((o.quality_cost_bdt for o in opts if o.kind == "accept_shortfall"), None)
    level = lp.warning_level(fc, b.settings.target, None)
    fs = ag.warning_facts(fc, ups[0].delay_days, b.settings.target, last,
                          sv.OrderBook.date_of(last) if last is not None else None, last_by, level, None,
                          short_styles, short_cost)
    w = ag.write_warning(fs, LLMClient(mode="offline"))
    diff = abs(floor["pieces_done"] - factory_msg.expected.pieces_done) / max(floor["pieces_done"],
                                                                            factory_msg.expected.pieces_done)
    data = {
        "_source": "engine snapshot (tools/export_step4_fixture.py): demo programme, day 12, after the floor "
                   "representative's count; numbers from bunon.loop / optimizer / simulation, text from the LLM "
                   "cache or the template. For the style study only.",
        "order": {"code": "NK-2701", "styles": len(b.order.styles), "pieces": b.order.subcontract_qty,
                  "deadline": b.order.deadline.isoformat(), "day": fc.day,
                  "date": sv.OrderBook.date_of(fc.day).isoformat(), "target": b.settings.target},
        "factory": {"id": fc.factory_id, "planned": fc.planned, "pieces_done": fc.pieces_done,
                    "projected": fc.projected, "shortfall": fc.shortfall, "output_ratio": fc.output_ratio,
                    "rate_seen": fc.rate_seen, "rate_plan": fc.rate_plan,
                    "workers_present": fc.workers_present, "workers_planned": fc.workers_planned,
                    "styles": [s for s, _ in lp.styles_at(pt, fc.factory_id)]},
        "reports": [
            {"by": "Factory (F1558)", "day": lp.UPDATE_DAY, "pieces": factory_msg.expected.pieces_done,
             "workers": f"{factory_msg.expected.workers_present} of {factory_msg.expected.workers_planned}",
             "text": factory_msg.text, "simulated": True},
            {"by": "Floor representative", "day": lp.UPDATE_DAY, "pieces": floor["pieces_done"],
             "workers": f"{floor['workers_present']} of {floor['workers_planned']}", "text": floor["note"],
             "simulated": True},
        ],
        "mismatch": {"diff_pct": diff, "threshold": C.REPORT_MISMATCH_PCT, "flagged": diff > C.REPORT_MISMATCH_PCT},
        "chance": {"before": fc.p_before, "after": fc.p_after, "level": level},
        "last_rescue": {"day": last, "date": sv.OrderBook.date_of(last).isoformat() if last is not None else None,
                        "by": last_by},
        "warning": {"headline": w.headline, "text": w.explanation, "source": w.source},
        "short_by_style": [{"factory": f, "style": s, "projected": got, "ordered": q} for f, s, got, q in rows
                           if got < q],
        "options": [{"kind": o.kind, "title": o.title, "allowed": o.allowed, "chance": o.p_after,
                     "cash_cost": o.cost_delta_bdt, "short_cost": o.quality_cost_bdt,
                     "total_cost": None if o.quality_cost_bdt is None else (o.cost_delta_bdt or 0.0) + o.quality_cost_bdt,
                     "note": o.note} for o in opts],
    }
    # A brief decision box written by CODE from the same results (no AI, labelled so): one decision line and at most
    # two bullets, with no numbers that the screen already shows. The AI version needs a new warning prompt (Step A).
    today = last is not None and last == fc.day
    decision = ("Choose a rescue today: after today no outside factory can take a whole style." if today else
                f"Choose a rescue by {sv.OrderBook.date_of(last):%d %b}." if last is not None else
                "No outside factory can take a whole style any more; choose between overtime, shipping short and "
                "renegotiating the date.")
    bullets = []
    if diff > C.REPORT_MISMATCH_PCT:
        bullets.append("The floor count is below the factory's own report; the forecast uses the floor count.")
    own = [o for o in opts if o.allowed and o.quality_cost_bdt is not None and o.kind != "renegotiate_date"]
    if own:
        best = min(own, key=lambda o: (o.cost_delta_bdt or 0.0) + o.quality_cost_bdt)
        bullets.append(f"Without the buyer's agreement, \"{best.title.lower()}\" has the lowest expected total cost.")
    data["brief"] = {"decision": decision, "bullets": bullets[:2], "source": "code"}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({k: data[k] for k in ("factory", "chance", "last_rescue", "mismatch")}, indent=1))
    for o in data["options"]:
        print(o["kind"], o["allowed"], o["chance"], o["cash_cost"], o["short_cost"], o["note"])
    print("warning source:", w.source, "|", w.headline)


if __name__ == "__main__":
    main()
