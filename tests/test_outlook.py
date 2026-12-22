"""The judge's walk, items 1-3 (SPEC.md D52): what the screens say about the engine's results. The engine's numbers are
checked elsewhere; here: the warning level, the expected-loss comparison and its verdict, and the notes."""
from __future__ import annotations

from types import SimpleNamespace as NS

import pytest

from bunon import config as C
from bunon import outlook as ol

O = NS(loss_on_failure_bdt=4_400_000.0)


def fc(short=1320, day=12, ratio=0.64, p_after=0.9555, p_before=0.9212, told=("F1558",)):
    return NS(order_shortfall=short, shortfall=short, day=day, whole_styles=True, behind_target=ratio < C.OUTPUT_WARN_RATIO,
              p_after=p_after, p_before=p_before, projections={f: 1 for f in told}, factory_id=told[0])


def view(f, opts, normal=160_337.0, room=None):
    plan = NS(lines=[NS(factory_id="F0288"), NS(factory_id="F1558")])
    return NS(forecasts=[f], options=opts, normal_loss_bdt=normal, move_room=room, point=NS(plan=plan))


def opt(kind, p, cash, short, allowed=True):
    return NS(kind=kind, title=kind, allowed=allowed, p_after=p, cost_delta_bdt=cash, quality_cost_bdt=short)


def options(nothing, surge, move=True):
    return [opt("move", 0.9182, 31_376.0, 196_816.0, move), opt("surge", 0.9555, *surge),
            opt("accept_shortfall", 0.9555, 0.0, nothing), opt("renegotiate_date", 0.9777, None, 169_180.0)]


def test_the_level_comes_from_the_shortage_and_the_days_left_never_the_percentage():
    assert ol.level(fc(p_after=0.9555), 12) == ("act today", 0)       # 95.5% is above the target and still urgent
    assert ol.level(fc(p_after=1.0), 12) == ("act today", 0)          # known issue 9: 100% must not calm it
    assert ol.level(fc(), None) == ("act today", 0)                   # nobody outside can help any more
    assert ol.level(fc(), 15) == ("act soon", 3)
    assert ol.level(fc(short=0, ratio=0.85), None) == ("behind target", None)   # slower, the spare days cover it
    assert ol.level(fc(short=0, ratio=1.0), None) == ("on track", None)
    assert ol.level(fc(short=0, ratio=1.0, p_after=0.80), None, prev_p=0.90) == ("watch", None)


def test_expected_loss_names_a_winner_only_when_there_is_one():
    x = ol.losses(view(fc(1920), options(714_469.0, (6_750.0, 575_936.0))), O)
    assert x.verdict == "clear" and x.best == ("move",) and x.own[0].total_bdt == pytest.approx(228_192)
    assert x.do_nothing.total_bdt == 714_469 and x.delay_bdt == pytest.approx(554_132) and x.normal_bdt == 160_337
    assert x.own[0].risk_bdt == pytest.approx((1 - 0.9182) * 4_400_000)
    tie = ol.losses(view(fc(1320), options(541_303.0, (7_594.0, 385_453.0))), O)
    assert tie.verdict == "same" and set(tie.best) == {"move", "surge"}       # within 2% once the risk is included
    turn = ol.losses(view(fc(1020), options(454_720.0, (8_016.0, 290_212.0))), O)
    assert turn.verdict == "depends" and turn.best == ("move", "surge")       # the risk changes which is cheaper
    alone = ol.losses(view(fc(4320), options(1_407_135.0, (3_375.0, 1_337_868.0), move=False)), O)
    assert alone.verdict == "clear" and alone.best == ("surge",)
    none = ol.losses(view(fc(6720), [opt("accept_shortfall", 0.0, 0.0, 2_155_023.0)]), O)
    assert none.verdict == "none" and none.own == () and none.do_nothing.risk_bdt == 4_400_000


def test_the_percentage_is_explained_when_it_rises_and_at_100_percent():
    up = ol.chance_note(view(fc(), []))
    assert "It rose because F1558 reported" in up and "only the risk that F0288 is late" in up and "never the pieces short" in up
    both = ol.chance_note(view(fc(p_after=1.0, told=("F0288", "F1558")), []))
    assert "Every factory has now reported" in both and "no lateness risk is left" in both
    assert "0%" in ol.chance_note(view(fc(6720, p_after=0.0), []))


def test_a_blocked_move_is_explained_in_plain_words():
    room = {"factory_id": "F2829", "room": 3800, "styles": ["S06", "S07", "S09"], "pieces": 5220}
    t = ol.move_blocked_note(view(fc(4320), [], room=room))
    assert t.startswith("F2829 can't take all the unstarted styles (S06, S07, S09: 5,220 pieces; it has room for 3,800)")
    assert ol.move_blocked_note(view(fc(), [])) is None


def test_the_box_never_names_a_winner_in_a_tie():
    from bunon import agent as ag
    tie = ol.losses(view(fc(1320), options(541_303.0, (7_594.0, 385_453.0))), O)
    b = ag.code_brief(tie, False, False)
    assert b.source == "template" and "about the same" in " ".join(b.bullets) and "cheapest" not in " ".join(b.bullets)


# --- item 3: the record and the estimate, and why F1558 ----------------------------------------------------------------

@pytest.fixture(scope="module")
def demo():
    from bunon import flow as fl
    if not C.PUBLIC_DB.exists():
        pytest.skip("run `python -m bunon.data_gen` first")
    e = fl.Engine()
    e.wait_s = 600.0
    return e, e.plans(fl.demo_intake_order(), full=False)


def test_f1558_has_one_record_and_one_estimate_everywhere(demo):
    e, b = demo
    assert e.records()["F1558"] == (18, 14)
    est = ol.estimate(e.world, "F1558")
    assert est == pytest.approx(1 - next(c for c in b.cands if c.factory_id == "F1558").p_fail) and round(est, 2) == 0.98
    note = ol.estimate_note()
    assert "4 spare days" in note and "90%" in note and "synthetic" in note


def test_why_f1558_is_a_near_tie_chosen_on_rejects(demo):
    e, b = demo
    w = ol.why_chosen(b, e.records())
    assert [x.chosen.factory_id for x in w] == ["F1558"]                     # F0288 shipped 6 of 6: no note
    x = w[0]
    assert [r.factory_id for r in x.rivals] == ["F2184", "F2427"]            # the better record, and the closest rival
    assert x.text.startswith("A near tie. F2184 shipped 6 of 6 on time and is cheaper per piece, F1558 14 of 18.")
    assert "on rejects: about 0.4% against 3.0%" in x.text and "synthetic" in x.text
    gaps = [r.expected_bdt - x.chosen.expected_bdt for r in x.rivals]
    assert [round(g) for g in gaps] == [10_100, 7_393] and max(gaps) / x.chosen.expected_bdt < C.TIE_PCT
    hidden = ol.why_chosen(b, e.records(), lambda f: f != "F1558")
    assert hidden == []                                                      # a factory that hides its record: no note
