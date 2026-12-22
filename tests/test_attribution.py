"""Delay attribution (SPEC.md D23, HANDOFF task 4.2): the AI suggests, code rules cut what has no evidence, an
exporter role decides, and the factory can dispute."""
from __future__ import annotations

import json

import pytest

from bunon import agent as ag
from bunon import attribution as at
from bunon import config as C
from bunon import decisions as dl
from bunon import loop as lp
from bunon import service as sv
from bunon.llm import LLMClient
from bunon.store import Store

UPDATE = "Bhai update: aj porjonto 3,500 pcs ready hoise. Line e current nai, 2 din late hobe."
DELAY = at.Delay("O:delay-F1064-day12", "F1064", "ashulia_savar", 12, 2, UPDATE, "Line e current nai")


class FakeProvider:
    name, model = "fake", "fake-1"

    def __init__(self, response):
        self.response = response

    def generate_json(self, prompt, json_schema):
        return json.dumps(self.response)


def fake(tmp_path, response):
    return LLMClient(provider=FakeProvider(response), mode="live", cache_dir=tmp_path)


def ev(eid="O:news-1", area="ashulia_savar", start=10, end=12):
    return at.NewsEvent(eid, area, "power_outage", start, end, "power cut across Ashulia")


def test_matching_events_need_the_district_or_national_and_the_production_days():
    evs = [ev("a"), ev("b", "gazipur"), ev("c", "national"), ev("d", start=0, end=1), ev("e", start=13, end=15)]
    assert [e.event_id for e in at.matching_events(evs, "ashulia_savar", lp.REPLY_DAY, 12)] == ["a", "c"]


def test_outside_event_with_a_matching_recorded_event_is_kept(tmp_path):
    out = {"category": "outside_event", "reason_quote": "Line e current nai", "evidence_event_ids": ["O:news-1"],
           "explanation": "The factory reports a power cut, and a power cut in its area is on record."}
    r = ag.suggest_attribution(DELAY, [ev()], fake(tmp_path, out))
    assert r.category == "outside_event" and r.evidence_event_ids == ["O:news-1"]
    assert r.reason_quote == "Line e current nai" and r.explanation and r.meta.source == "live"


def test_outside_event_without_a_recorded_event_is_at_most_unclear(tmp_path):
    out = {"category": "outside_event", "reason_quote": "Line e current nai", "evidence_event_ids": ["O:news-9"],
           "explanation": "A power cut outside the factory."}
    r = ag.suggest_attribution(DELAY, [], fake(tmp_path, out))  # nothing recorded, and an invented id
    assert r.category == "unclear" and r.suggested == "outside_event" and r.evidence_event_ids == []
    assert any("cut to unclear" in n for n in r.notes)
    r = ag.suggest_attribution(DELAY, [ev()], fake(tmp_path / "b", dict(out, evidence_event_ids=[])))
    assert r.category == "unclear"  # a matching event exists but the AI cited none


def test_factory_side_needs_a_quote_from_the_update_and_no_numbers_in_the_explanation(tmp_path):
    out = {"category": "factory", "reason_quote": "the generator broke", "evidence_event_ids": [],
           "explanation": "It is two days late."}
    r = ag.suggest_attribution(DELAY, [], fake(tmp_path, out))
    assert r.category == "unclear" and r.reason_quote is None and r.explanation is None
    ok = dict(out, reason_quote="Line e current nai", explanation="The factory names no outside event.")
    r = ag.suggest_attribution(DELAY, [], fake(tmp_path / "b", ok))
    assert r.category == "factory" and r.explanation


def test_offline_miss_gives_no_suggestion(tmp_path):
    r = ag.suggest_attribution(DELAY, [], LLMClient(mode="offline", cache_dir=tmp_path))
    assert r.category is None and r.meta is None and r.notes


@pytest.fixture()
def book(tmp_path, monkeypatch):
    monkeypatch.setenv(dl.LOG_DB_ENV, str(tmp_path / "decisions.db"))
    return sv.OrderBook(Store(tmp_path / "store.db"))


@pytest.mark.skipif(not C.PUBLIC_DB.exists(), reason="run `python -m bunon.data_gen` first")
def test_people_decide_the_factory_disputes_and_the_record_counts_it(book):
    from bunon import optimizer as op
    oid = book.confirm_order(op.demo_order(), "Merchandiser", sv.PlanSettings(), None)
    book.store.insert("sourcing_rounds", {"round_id": f"{oid}:r1", "order_id": oid, "story_day": 0,
                                          "factory_ids": json.dumps(["F1064"]),
                                          "requested_qty": json.dumps({"F1064": 13_100}),
                                          "requested_date": json.dumps({"F1064": "2027-01-28"})})
    book.advance_to(oid, lp.UPDATE_DAY, "updates", "Merchandiser")
    book.store.insert("progress_updates", {"update_id": f"{oid}:u", "order_id": oid, "factory_id": "F1064",
                                           "story_day": 12, "text": UPDATE, "pieces_done_cum": 3_500, "delay_days": 2,
                                           "cause_text": "Line e current nai", "is_simulated": 1,
                                           "parse_status": "cache"})
    (d,) = book.delays(oid, {"F1064": "ashulia_savar"})
    assert d.delay_days == 2 and d.cause_quote == "Line e current nai"
    with pytest.raises(ValueError):  # the rule holds for people too
        book.decide_attribution(oid, d, "outside_event", "Production manager")
    with pytest.raises(PermissionError):
        book.decide_attribution(oid, d, "factory", "Factory owner")
    with pytest.raises(PermissionError):
        book.record_news(oid, "power cut across Ashulia", "ashulia_savar", "power_outage", "medium", None,
                         "Floor supervisor")
    eid = book.record_news(oid, "power cut across Ashulia", "ashulia_savar", "power_outage", "medium", None,
                           "Merchandiser")
    assert book.record_news(oid, "power cut across Ashulia", "ashulia_savar", "power_outage", "medium", None,
                            "Merchandiser") == eid  # the same item twice is one event
    other = book.record_news(oid, "flood in Gazipur", "gazipur", "flood_or_weather", "high", 2, "Merchandiser")
    assert [e.event_id for e in book.matching_events(oid, d)] == [eid] and other != eid
    (e,) = book.matching_events(oid, d)
    assert e.start_day == 12 and e.end_day == 12 + C.SEVERITY_TABLE["medium"]["default_days"] - 1
    with pytest.raises(ValueError):
        book.decide_attribution(oid, d, "outside_event", "Production manager", [other])  # not a matching event
    with pytest.raises(ValueError):
        book.dispute_attribution(oid, d.delay_id, "F1064", "no", "Factory owner")  # nothing decided yet
    book.decide_attribution(oid, d, "factory", "Production manager")
    row = book.attribution(oid, d.delay_id)
    assert row["category"] == "factory" and row["human_decision"] == "Production manager"
    with pytest.raises(PermissionError):
        book.dispute_attribution(oid, d.delay_id, "F1064", "The whole area had no power.", "Merchandiser")
    book.dispute_attribution(oid, d.delay_id, "F1064", "The whole area had no power.", "Factory owner")
    tr = next(r for r in book.track_record(oid) if r["factory_id"] == "F1064")
    assert tr["delay_causes"] == {"factory": 1} and tr["causes_disputed"] == 1
    book.decide_attribution(oid, d, "outside_event", "Owner / director", [eid])  # a second look, with evidence
    row = book.attribution(oid, d.delay_id)
    assert row["category"] == "outside_event" and json.loads(row["evidence_event_ids"]) == [eid]
    assert row["disputed_by_factory"] == 0  # a new decision clears the dispute; the timeline keeps both
    kinds = [x["kind"] for x in book.timeline(oid)]
    assert kinds.count("attribution_decided") == 2 and "attribution_disputed" in kinds and "news_recorded" in kinds


@pytest.mark.skipif(not C.PUBLIC_DB.exists(), reason="run `python -m bunon.data_gen` first")
def test_a_late_delivery_counts_against_on_time_whatever_its_cause(book):
    """Attribution only adds context: on-time comes from the QC day alone, never from the decided cause."""
    from bunon import optimizer as op
    oid = book.confirm_order(op.demo_order(), "Merchandiser", sv.PlanSettings(), None)
    book.store.insert("sourcing_rounds", {"round_id": f"{oid}:r1", "order_id": oid, "story_day": 0,
                                          "factory_ids": json.dumps(["F1064"]),
                                          "requested_qty": json.dumps({"F1064": 13_100}),
                                          "requested_date": json.dumps({"F1064": "2027-01-28"})})
    book.advance_to(oid, lp.UPDATE_DAY, "updates", "Merchandiser")
    book.store.insert("progress_updates", {"update_id": f"{oid}:u", "order_id": oid, "factory_id": "F1064",
                                           "story_day": 12, "text": UPDATE, "pieces_done_cum": 3_500, "delay_days": 2,
                                           "cause_text": "Line e current nai", "is_simulated": 1,
                                           "parse_status": "cache"})
    (d,) = book.delays(oid, {"F1064": "ashulia_savar"})
    eid = book.record_news(oid, "area-wide power cut in Ashulia", "ashulia_savar", "power_outage", "high", None,
                           "Merchandiser")
    book.record_qc(oid, "F1064", 13_100, 100, False, "Quality inspector", lp.QC_DAY)  # after the due day
    before = (next(r for r in book.track_record(oid) if r["factory_id"] == "F1064"),
              book.factory_platform_record("F1064"))
    book.decide_attribution(oid, d, "outside_event", "Production manager", [eid])
    after = (next(r for r in book.track_record(oid) if r["factory_id"] == "F1064"),
             book.factory_platform_record("F1064"))
    assert before[0]["delivered_on_time"] is False and after[0]["delivered_on_time"] is False
    assert after[1]["on_time_rate"] == before[1]["on_time_rate"] == 0.0
    assert after[0]["delay_causes"] == {"outside_event": 1}  # the cause is shown next to it, as context


# --- D45: a stated fabric cause against the challans -------------------------------------------------------------------

FAB_UPDATE = "Sorry for the late update. 2,600 pcs sewn till today. Our fabric from the dyeing unit came late, so we are 2 days behind."
FAB = at.Delay("O:delay-F1558-day12", "F1558", "gazipur", 12, 2, FAB_UPDATE, "Our fabric from the dyeing unit came late")


def challan(day, fid="F1558", written="05/01/27"):
    return {"factory_id": fid, "story_day": day, "challan_no": "CH-118", "received_date": "2027-01-05",
            "date_as_written": written, "source": "photo, confirmed", "kg": 150.5}


@pytest.mark.parametrize("text,yes", [("fabric came late", True), ("Kapor ashe nai", True), ("কাপড় দেরিতে এসেছে", True),
                                      ("Line e current nai", False), ("prefabricated", False)])
def test_fabric_is_named_in_the_factorys_words(text, yes):
    assert at.mentions_fabric(text) is yes


def test_exporter_side_only_when_a_challan_shows_the_fabric_late():
    late = at.fabric_evidence(FAB, [challan(4), challan(1, fid="F0288")], 2, "2027-01-03")
    assert late.late is True and [c["story_day"] for c in late.challans] == [4] and "after the planned handover" in late.summary
    assert at.apply_fabric_rule("factory", [], late)[0] == "exporter_side"
    assert at.apply_fabric_rule(None, [], late)[0] == "exporter_side"   # no AI: the code's evidence still suggests it
    on_time = at.fabric_evidence(FAB, [challan(2)], 2, "2027-01-03")
    cat, notes = at.apply_fabric_rule("exporter_side", [], on_time)
    assert on_time.late is False and cat == "unclear" and "on time" in notes[0]
    none = at.fabric_evidence(FAB, [challan(9, fid="F0288")], 2, "2027-01-03")
    assert none.late is None and at.apply_fabric_rule("exporter_side", [], none)[0] == "unclear"
    assert at.apply_fabric_rule("factory", [], none)[0] == "factory"
    assert at.fabric_evidence(DELAY, [challan(9)], 2, "2027-01-03") is None   # the cause is not fabric


def test_a_late_challan_shows_beside_the_delay_and_a_person_still_decides(tmp_path):
    from tests.test_api import EXPORTER, Visitor  # noqa: F401
    from fastapi.testclient import TestClient
    import os
    keys = ("BUNON_STORE_DIR", dl.LOG_DB_ENV, "BUNON_API_WARM", C.LLM_MODE_ENV, "BUNON_API_WAIT")
    old = {k: os.environ.get(k) for k in keys}
    os.environ.update({"BUNON_STORE_DIR": str(tmp_path / "s"), dl.LOG_DB_ENV: str(tmp_path / "d.db"),
                       "BUNON_API_WARM": "0", C.LLM_MODE_ENV: "offline", "BUNON_API_WAIT": "900"})
    try:
        from api.main import ENGINE, app
        ENGINE.wait_s = 900.0
        with TestClient(app) as api:
            v = Visitor(api)
            oid = v.confirm()
            v("get", f"/orders/{oid}/plan")
            v("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "plan", "decision": "approved"})
            v("get", f"/orders/{oid}/round")
            v("post", f"/orders/{oid}/round/approve", EXPORTER)
            v("post", f"/orders/{oid}/advance", EXPORTER, json={"to": "replies"})
            v("get", f"/orders/{oid}/split")
            v("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "split", "decision": "approved"})
            v.confirm_orders(oid)
            before = v("get", f"/orders/{oid}/attribution")["delays"]   # day 2: no delay yet
            assert before == []
            v("post", f"/orders/{oid}/fabric-receipts", EXPORTER, json={
                "factory_id": "F0288", "date": str(C.AS_OF.fromordinal(C.AS_OF.toordinal() + 2)), "challan_no": "CH-9",
                "date_as_written": "03/01/27", "rows": [{"style": "S01", "kg": 100}]})
            v("post", f"/orders/{oid}/advance", "Production manager", json={"to": "update"})
            v("get", f"/orders/{oid}/updates")   # the day's updates are read when the follow-up opens
            # F0288 posts its update in the app and names fabric (the demo's day-12 delay at F1558 does not)
            v("post", "/factory/F0288/update", "Factory owner", json={"order_id": oid, "pieces_done": 2600, "delay_days": 2,
                                                                     "cause_text": "Our fabric came late"})
            ds = v("get", f"/orders/{oid}/attribution")["delays"]
            assert next(x for x in ds if x["factory_id"] == "F1558")["fabric"] is None
            d = next(x for x in ds if x["factory_id"] == "F0288")
            f = d["fabric"]
            assert f and "fabric" in f["stated_quote"].lower()
            assert f["needed_day"] == lp.REPLY_DAY and f["late"] is False and f["challans"][0]["date_as_written"] == "03/01/27"
            assert d["suggested"] != "exporter_side"   # the challan shows the fabric on time
            v("post", f"/orders/{oid}/attribution", EXPORTER, json={"delay_id": d["delay_id"], "category": "exporter_side"})
            assert v("get", f"/orders/{oid}/attribution")["delays"][0]["decided"] == "exporter_side"   # the person decides
    finally:
        for k, val in old.items():
            os.environ.pop(k, None) if val is None else os.environ.__setitem__(k, val)


# --- D52: a power cut starts as unclear ----------------------------------------------------------------------------------

@pytest.mark.parametrize("text,yes", [("Gotokal sara din current chilo na, generator o noshto chilo", True),
                                      ("There was no electricity", True), ("Load-shedding all day", True),
                                      ("সারাদিন বিদ্যুৎ ছিল না", True), ("our current order is late", False),
                                      ("manpower short", False), ("Two operators left", False)])
def test_a_power_cut_is_named_in_the_factorys_words(text, yes):
    assert at.mentions_power(text) is yes


def test_a_power_cut_is_never_suggested_as_the_factorys_side():
    said = "Gotokal sara din current chilo na, generator o noshto chilo"
    cat, notes = at.apply_power_rule("factory", [], said)
    assert cat == "unclear" and "until there is more evidence" in notes[0]
    assert at.apply_power_rule("outside_event", [], said) == ("outside_event", [])   # a recorded outage still counts
    assert at.apply_power_rule("factory", [], "Two operators left") == ("factory", [])
    assert at.apply_power_rule(None, [], said) == (None, [])
