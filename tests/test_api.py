"""The FastAPI layer (FRONTEND_PLAN.md §1, §5; SPEC.md D36): the demo path through the API with the published numbers,
roles enforced, sessions validated, offline mode with no network, and the committed OpenAPI contract."""
from __future__ import annotations

import os
import re

import pytest

from bunon import config as C
from bunon import decisions as dl

pytestmark = pytest.mark.skipif(not C.PUBLIC_DB.exists(), reason="run `python -m bunon.data_gen` first")

EXPORTER, PM, QI, FLOOR, FACTORY = ("Merchandiser", "Production manager", "Quality inspector", "Floor representative",
                                    "Factory owner")


@pytest.fixture(scope="module")
def api(tmp_path_factory):
    d = tmp_path_factory.mktemp("api")
    old = {k: os.environ.get(k) for k in ("BUNON_STORE_DIR", dl.LOG_DB_ENV, "BUNON_API_WARM", C.LLM_MODE_ENV,
                                          "BUNON_API_WAIT", "BUNON_ASK_LIMIT_S")}
    os.environ.update({"BUNON_STORE_DIR": str(d / "sessions"), dl.LOG_DB_ENV: str(d / "decisions.db"),
                       "BUNON_API_WARM": "0", C.LLM_MODE_ENV: "offline",
                       "BUNON_API_WAIT": "900", "BUNON_ASK_LIMIT_S": "900"})
    from fastapi.testclient import TestClient
    from api.main import ENGINE, app
    ENGINE.wait_s = 900.0  # these tests read results synchronously; test_changed_order_* checks the 202 path
    with TestClient(app) as c:
        yield c
    for k, v in old.items():
        if v is None:
            os.environ.pop(k, None)
        else:
            os.environ[k] = v


class Visitor:
    def __init__(self, client):
        self.c = client
        self.sid = client.post("/session").json()["session_id"]

    def __call__(self, method: str, path: str, role: str | None = None, ok: int = 200, **kw):
        h = {"X-Bunon-Session": self.sid, **({"X-Bunon-Role": role} if role else {})}
        r = getattr(self.c, method)(path, headers=h, **kw)
        assert r.status_code == ok, (method, path, r.status_code, r.text[:300])
        return r.json()

    def confirm(self) -> str:
        email = self.c.get("/demo/email").json()["text"]
        it = self("post", "/intake/parse", json={"text": email})
        pre = it["prefill"]
        o = self("post", "/orders", EXPORTER, json={
            "email": email, "total_qty": pre["total_qty"], "own_capacity_qty": it["own_capacity_default"],
            "deadline": pre["deadline"], "fob_usd_per_piece": pre.get("fob_usd_per_piece"),
            "late_penalty_pct_per_week": pre.get("late_penalty_pct_per_week"),
            "quality_aql": pre.get("quality_aql")})
        return o["order_id"]

    def confirm_orders(self, oid: str) -> None:
        """D49: each factory in the approved split confirms its order (in the factory's app)."""
        for cf in self("get", f"/orders/{oid}/confirmations"):
            self("post", f"/factory/{cf['factory_id']}/order", FACTORY, json={"order_id": oid, "decision": "confirm"})

    def to_day12(self, oid: str) -> None:
        self("get", f"/orders/{oid}/plan")
        self("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "plan", "decision": "approved"})
        self("get", f"/orders/{oid}/round")
        self("post", f"/orders/{oid}/round/approve", EXPORTER)
        self("post", f"/orders/{oid}/advance", EXPORTER, json={"to": "replies"})
        self("get", f"/orders/{oid}/split")
        self("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "split", "decision": "approved"})
        self.confirm_orders(oid)
        self("post", f"/orders/{oid}/advance", PM, json={"to": "update"})


@pytest.fixture(scope="module")
def walk(api):
    """The demo path, as a presenter clicks it, with every response kept for the tests below."""
    v = Visitor(api)
    r: dict = {"v": v}
    oid = r["oid"] = v.confirm()
    r["order0"] = v("get", f"/orders/{oid}")
    r["plan"] = v("get", f"/orders/{oid}/plan")
    r["memo"] = v("get", f"/orders/{oid}/memo")
    r["new"] = v("get", f"/orders/{oid}/new-entrants")
    r["approve_as_factory"] = v("post", f"/orders/{oid}/decisions", FACTORY, ok=403,
                                json={"step": "plan", "decision": "approved"})
    v("get", f"/orders/{oid}/round", ok=409)  # nothing is drafted before the plan is approved
    v("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "plan", "decision": "approved"})
    r["round"] = v("get", f"/orders/{oid}/round")
    v("post", f"/orders/{oid}/advance", EXPORTER, ok=409, json={"to": "replies"})  # not before the round is sent
    v("post", f"/orders/{oid}/round/approve", EXPORTER)
    v("post", f"/orders/{oid}/advance", EXPORTER, json={"to": "replies"})
    r["offers"] = v("get", f"/orders/{oid}/offers")
    r["split"] = v("get", f"/orders/{oid}/split")
    v("post", f"/orders/{oid}/advance", EXPORTER, ok=409, json={"to": "update"})  # not before the split is approved
    v("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "split", "decision": "approved"})
    r["confirmations0"] = v("get", f"/orders/{oid}/confirmations")
    v("post", f"/orders/{oid}/advance", PM, ok=409, json={"to": "update"})   # D49: not before the factories confirm
    v("post", f"/factory/F0288/order", EXPORTER, ok=403, json={"order_id": oid, "decision": "confirm"})
    v.confirm_orders(oid)
    r["confirmations"] = v("get", f"/orders/{oid}/confirmations")
    r["order2"] = v("get", f"/orders/{oid}")
    v("post", f"/orders/{oid}/advance", PM, json={"to": "update"})
    r["updates"] = v("get", f"/orders/{oid}/updates")
    r["forecast"] = v("get", f"/orders/{oid}/forecast")
    r["rescue"] = v("get", f"/orders/{oid}/rescue")
    r["warning"] = v("get", f"/orders/{oid}/warning")
    fs = r["updates"]["floor_script"][0]
    body = {k: fs[k] for k in ("factory_id", "pieces_done", "workers_present", "workers_planned", "note")}
    v("post", f"/orders/{oid}/floor-report", EXPORTER, ok=403, json=body)
    v("post", f"/orders/{oid}/floor-report", FLOOR, json=body)
    r["updates_floor"] = v("get", f"/orders/{oid}/updates")
    r["forecast_floor"] = v("get", f"/orders/{oid}/forecast")
    r["warning_floor"] = v("get", f"/orders/{oid}/warning")
    r["attribution"] = v("get", f"/orders/{oid}/attribution")
    v("post", f"/orders/{oid}/rescue/choice", FACTORY, ok=403, json={"kind": "move"})
    v("post", f"/orders/{oid}/rescue/choice", PM, ok=409, json={"kind": "split_running"})  # not possible today
    v("post", f"/orders/{oid}/rescue/choice", PM, json={"kind": "move"})
    v("post", f"/orders/{oid}/decisions", PM, json={"step": "rescue", "decision": "approved"})
    r["drafts"] = v("get", f"/orders/{oid}/rescue/messages")
    v("post", f"/orders/{oid}/rescue/messages/send", PM)
    r["replies"] = v("get", f"/orders/{oid}/rescue/messages")
    v("get", f"/orders/{oid}/qc", ok=409)
    v("post", f"/orders/{oid}/advance", PM, json={"to": "qc"})
    r["qc"] = v("get", f"/orders/{oid}/qc")
    v("post", f"/orders/{oid}/qc", EXPORTER, ok=403, json={"rows": r["qc"]["prefill"]})
    v("post", f"/orders/{oid}/qc", QI, json={"rows": r["qc"]["prefill"]})
    r["record"] = v("get", f"/orders/{oid}/record")
    v("post", f"/orders/{oid}/payments", "Owner / director")
    r["record_paid"] = v("get", f"/orders/{oid}/record")
    r["order_end"] = v("get", f"/orders/{oid}")
    r["timeline"] = v("get", f"/orders/{oid}/timeline")
    return r


# --- sessions, meta --------------------------------------------------------------------------------------------------

def test_sessions_are_required_and_validated(api):
    assert api.get("/orders").status_code == 401  # no account cookie and no visitor id (D47: log in or POST /session)
    assert api.get("/orders", headers={"X-Bunon-Session": "../../etc"}).status_code == 401
    sid = api.post("/session").json()["session_id"]
    assert re.fullmatch(r"[0-9a-f]{32}", sid)
    assert api.get("/orders", headers={"X-Bunon-Session": sid, "X-Bunon-Role": "Admin"}).status_code == 400
    other = api.post("/session").json()["session_id"]
    assert api.get("/orders", headers={"X-Bunon-Session": other}).json() == []  # one store per visitor


def test_meta_and_health(api):
    m = api.get("/meta").json()
    assert "synthetic" in m["notice"] and "simulated" in m["notice"] and m["llm_mode"] == "offline"
    assert m["calibration"]["target"] == 0.9 and m["calibration"]["late_mult"] == 0.1828
    assert api.get("/health").json()["ok"] is True
    roles = api.post("/session").json()["roles"]
    assert roles["floor_representative"] == FLOOR and FLOOR not in roles["exporter"]


def test_programme_comes_from_the_delivery_orders(api):
    p = api.get("/programme").json()
    assert len(p["styles"]) == 10 and p["pieces"] == 16_800
    assert all(s["material_bdt_per_piece"] > 0 for s in p["styles"])


# --- the demo path and its published numbers (test_styles.test_published_demo_numbers) ------------------------------

def test_plan_numbers_match_the_published_demo(walk):
    p = walk["plan"]
    assert walk["order0"]["step"] == "negotiation" and walk["order0"]["subcontract_qty"] == 16_800
    assert p["chance"] == pytest.approx(0.9212, abs=0.0005) and p["naive_chance"] == pytest.approx(0.900, abs=0.0005)
    assert round(p["cost_total_bdt"]) == 1_765_173 and round(p["short_cost_bdt"]) == 233_571
    assert {ln["factory_id"]: (ln["pieces"], ln["styles"]) for ln in p["lines"]} == {
        "F0288": (10_080, ["S01", "S02", "S04", "S05", "S08", "S10"]), "F1558": (6_720, ["S03", "S06", "S07", "S09"])}
    assert walk["memo"]["source"] in ("cache", "template") and walk["memo"]["markdown"]
    t = walk["new"][0]
    assert t["factory_id"] == "F0882" and t["trial_style"] == "S10" and t["simulated"]
    assert t["trial_chance"] == pytest.approx(0.888, abs=0.001) and round(t["trial_cost_delta_bdt"], -2) == 33_800


def test_round_offers_and_split(walk):
    assert [d["factory_id"] for d in walk["round"]["drafts"]] == ["F0288", "F1558", "F2314"]
    assert not any(d["sent"] for d in walk["round"]["drafts"])  # drafts until a person approves
    offers = {o["factory_id"]: o for o in walk["offers"]["offers"]}
    assert {f: o["decision"] for f, o in offers.items()} == {"F0288": "accept", "F1558": "accept", "F2314": "accept"}
    assert all(o["simulated"] and o["read_by"] == "cache" for o in offers.values())
    assert walk["split"]["chance"] == pytest.approx(0.9212, abs=0.0005)
    assert walk["order2"]["step"] == "fabric_handover"


def test_day12_forecast_and_rescue_match_the_published_demo(walk):
    f = walk["forecast"]
    fc = f["forecasts"][0]
    assert (fc["factory_id"], fc["pieces_done"], fc["projected"], fc["shortfall"]) == ("F1558", 1_800, 5_400, 1_320)
    assert round(fc["output_ratio"], 2) == 0.64 and (fc["workers_present"], fc["workers_planned"]) == (None, None)  # D50: no attendance in the text
    assert f["chance_after"] == pytest.approx(0.9555, abs=0.0005) and f["level"] == "act today"
    assert (f["last_rescue_day"], f["last_rescue_by"]) == (12, "F2829")
    o = {x["kind"]: x for x in walk["rescue"]["options"]}
    assert o["move"]["note"] == "S07, S09 to F2829 (+3,300 pcs)" and o["move"]["chance"] == pytest.approx(0.9182, abs=5e-4)
    assert round(o["move"]["cash_cost_bdt"]) == 31_376 and round(o["move"]["short_cost_bdt"]) == 196_816
    assert round(o["move"]["total_cost_bdt"]) == 31_376 + 196_816
    assert round(o["accept_shortfall"]["short_cost_bdt"]) == 541_303 and not o["split_running"]["allowed"]


def test_brief_box_has_no_numbers_and_a_source(walk):
    for k in ("warning", "warning_floor"):
        e = walk[k]["explanation"]
        assert e["kind"] == "brief" and e["source"] in ("cache", "template") and len(e["bullets"]) <= 2
        text = re.sub(r"F[0-9]{4}", "", e["decision"] + " ".join(e["bullets"]))  # factory ids are names
        assert not re.search(r"\d", text)


def test_floor_count_is_flagged_and_used(walk):
    mm = walk["updates_floor"]["mismatches"][0]
    assert (mm["factory_count"], mm["floor_count"], mm["flagged"]) == (1_800, 1_600, True)
    fc = walk["forecast_floor"]["forecasts"][0]
    assert fc["reporter"] == "floor_rep" and fc["pieces_done"] == 1_600
    assert walk["updates_floor"]["floor_report_open"] == ["F0288"]  # F1558 counted today


def test_a_floor_count_keeps_the_factorys_stated_delay_for_attribution(walk):
    d = walk["attribution"]["delays"]
    assert [(x["factory_id"], x["delay_days"]) for x in d] == [("F1558", 1)]


def test_rescue_messages_need_a_person_and_the_reply_is_read(walk):
    m = walk["drafts"]["messages"]
    assert [(x["factory_id"], x["styles"], x["extra_pcs"], x["sent"]) for x in m] == [("F2829", ["S07", "S09"], 3_300, False)]
    rep = walk["replies"]
    assert rep["messages"][0]["sent"] and rep["replies"][0]["decision"] == "accept"
    assert rep["replies"][0]["simulated"].startswith("simulated")


def test_qc_record_and_payments(walk):
    pre = {r["factory_id"]: r for r in walk["qc"]["prefill"]}
    assert set(pre) == {"F0288", "F1558", "F2829"} and pre["F2829"]["expected"] == 3_300
    rec = {r["factory_id"]: r for r in walk["record"]["factories"]}
    assert rec["F0288"]["delivered_on_time"] is True and rec["F2314"]["decision"] == "accept"
    assert rec["F2829"]["decision"] == "took rescue work" and rec["F2829"]["answered"]  # the rescue's new factory
    due = walk["record"]["due"]
    assert all(d["amount_bdt"] == pytest.approx(d["good"] * d["unit_price_bdt"], abs=0.01) for d in due)
    assert walk["record_paid"]["exporter"]["payments"] == len(due)
    assert walk["order_end"]["step"] == "track_record"
    kinds = [e["kind"] for e in walk["timeline"]]
    for k in ("order_confirmed", "plan_approved", "requests_sent", "floor_report_posted", "rescue_chosen",
              "message_sent", "qc_recorded", "payment_recorded"):
        assert k in kinds


def test_ratings_after_qc_both_ways_and_apart_from_the_record(walk):
    v, oid = walk["v"], walk["oid"]
    r = v("get", f"/orders/{oid}/ratings")
    sims = [x for x in r["ratings"] if x["side"] == "factory"]
    assert {x["factory_id"] for x in sims} == {"F0288", "F1558", "F2829"}  # after QC only, labelled simulated
    assert all(x["simulated"] == "simulated · written by the developer" for x in sims)
    assert set(r["open_for_exporter"]) == {"F0288", "F1558", "F2829"}
    good = {k: 4 for k in r["questions"]["exporter"]}
    v("post", f"/orders/{oid}/ratings", FACTORY, ok=403, json={"factory_id": "F1558", "side": "exporter",
                                                               "scores": good})
    v("post", f"/orders/{oid}/ratings", PM, ok=409, json={"factory_id": "F1558", "side": "exporter",
                                                          "scores": {**good, "kept_dates": 6}})
    v("post", f"/orders/{oid}/ratings", PM, ok=409, json={"factory_id": "F2314", "side": "exporter",
                                                          "scores": good})  # no QC: never delivered
    v("post", f"/orders/{oid}/ratings", PM, json={"factory_id": "F1558", "side": "exporter", "scores": good,
                                                  "comment": "Late, but honest about it."})
    v("post", f"/orders/{oid}/ratings", PM, ok=409, json={"factory_id": "F1558", "side": "exporter", "scores": good})
    rid = next(x["rating_id"] for x in v("get", f"/orders/{oid}/ratings")["ratings"]
               if x["side"] == "exporter" and x["factory_id"] == "F1558")
    v("post", f"/orders/{oid}/ratings/reply", PM, ok=403, json={"rating_id": rid, "text": "x"})
    v("post", f"/orders/{oid}/ratings/reply", FACTORY, json={"rating_id": rid, "text": "Two lines lacked operators."})
    r = v("get", f"/orders/{oid}/ratings")
    mine = next(x for x in r["ratings"] if x["rating_id"] == rid)
    assert mine["reply"] == "Two lines lacked operators." and mine["simulated"] is None
    rec = v("get", f"/orders/{oid}/record")
    assert "rating" not in str(rec).lower()  # never mixed into the verified record


# --- factory side, marketplace, maths, analyst ----------------------------------------------------------------------

def test_factory_answers_and_updates_in_its_app(api):
    v = Visitor(api)
    oid = v.confirm()
    v("get", f"/orders/{oid}/plan")
    v("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "plan", "decision": "approved"})
    v("get", f"/orders/{oid}/round")
    reply = {"order_id": oid, "decision": "accept", "qty": 6_720, "delay_days": 0, "text": "ok"}
    v("post", "/factory/F1558/reply", FACTORY, ok=409, json=reply)  # nothing was sent yet
    v("post", f"/orders/{oid}/round/approve", EXPORTER)
    inbox = v("get", f"/factory/F1558/inbox?order_id={oid}")
    assert [m["kind"] for m in inbox] == ["request"] and inbox[0]["sent"]
    v("post", "/factory/F1558/reply", EXPORTER, ok=403, json=reply)
    v("post", "/factory/F1558/reply", FACTORY, json=reply)
    v("post", f"/orders/{oid}/advance", EXPORTER, json={"to": "replies"})
    offers = {o["factory_id"]: o for o in v("get", f"/orders/{oid}/offers")["offers"]}
    assert offers["F1558"]["read_by"] == "factory" and offers["F1558"]["simulated"] is None
    v("post", "/factory/F1558/sharing", FACTORY, json={"share_with_new_exporters": True})
    assert v("get", "/factory/F1558/record")["record_shared"] is True
    assert v("get", "/factory/F1558/record")["synthetic_history"]["source"] == "synthetic_history"


def test_marketplace_ranks_and_profiles(walk):
    v = walk["v"]
    fa = v("get", f"/factories?order_id={walk['oid']}")["factories"]
    keys = [(-x["capacity_risk_adj"], -x["workers"]) for x in fa[:5]]
    assert keys == sorted(keys)
    assert any(x["factory_id"] == "F0882" and x["new_entrant"] for x in fa)
    p = v("get", "/factories/F0882/profile")
    assert p["eligible_new_entrant"] and p["simulated"] and p["vouches"]


def test_maths_and_analyst(walk):
    v, oid = walk["v"], walk["oid"]
    mx = v("get", f"/orders/{oid}/maths")
    comp = {x["name"]: x["chance"] for x in mx["comparison"]}
    assert comp["ours"] == pytest.approx(0.9212, abs=5e-4) and comp["baseline"] == pytest.approx(0.900, abs=5e-4)
    q = "If a nationwide hartal lasts 2 days, can any plan still reach our target?"
    j = v("post", f"/orders/{oid}/ask", json={"question": q})
    while j["status"] == "running":
        j = v("get", f"/orders/{oid}/ask/{j['job_id']}")
    assert j["status"] == "done", j
    a = j["answer"]
    assert a["source"] in ("cache", "template", "unavailable") and len(a["examples"]) == 3
    assert all(c["name"] in ("run_simulation", "solve_plan", "compare_plans") for c in a["calls"])
    assert [s["name"] for s in j["steps"] if s["kind"] == "tool"] == [c["name"] for c in a["calls"]]  # steps shown
    again = v("post", f"/orders/{oid}/ask", json={"question": q})  # answered before: at once, for any visitor
    assert again["status"] == "done" and again["answer"]["answer_markdown"] == a["answer_markdown"]


# --- contract and boundaries ----------------------------------------------------------------------------------------

def test_openapi_contract_is_committed():
    from api import export_openapi as ex
    assert ex.OUT.exists(), "run `python -m api.export_openapi`"
    assert ex.OUT.read_text(encoding="utf-8") == ex.text(), "API changed: run `python -m api.export_openapi`"


def test_api_and_flow_import_no_streamlit_and_the_flow_no_fastapi():
    root = C.ROOT
    for p in [root / "bunon" / "flow.py", *(root / "api").glob("*.py")]:
        assert "import streamlit" not in p.read_text(encoding="utf-8"), p
    assert "fastapi" not in (root / "bunon" / "flow.py").read_text(encoding="utf-8")


def test_front_end_types_are_generated_from_the_committed_contract():
    """frontend/src/api/schema.d.ts comes from api/openapi.json (`npm --prefix frontend run gen:api`): every path and
    every response model must be in it, or the front end is typed against an old API."""
    import json
    spec = json.loads((C.ROOT / "api" / "openapi.json").read_text(encoding="utf-8"))
    ts = (C.ROOT / "frontend" / "src" / "api" / "schema.d.ts").read_text(encoding="utf-8")
    missing = [p for p in spec["paths"] if f'"{p}"' not in ts]
    missing += [m for m in spec["components"]["schemas"] if f"{m}: {{" not in ts]
    assert not missing, f"run `npm --prefix frontend run gen:api`: {missing[:5]}"


def test_one_service_serves_the_api_and_the_front_end_and_the_snapshot_round_trips(tmp_path):
    """D40: api.serve mounts the API at /api and the built front end at /; an engine snapshot saved after the demo plan
    loads into a fresh engine only with the same code version."""
    from fastapi.testclient import TestClient
    from api import main
    from api import serve
    assert any(getattr(r, "path", "") == "/api" for r in serve.app.routes)
    with TestClient(serve.app) as c:
        assert c.get("/api/health").json()["ok"] is True
        if serve.DIST.exists():
            assert "<div id=\"root\">" in c.get("/").text
    e = main.ENGINE
    e.plans(__import__("bunon.optimizer", fromlist=["x"]).demo_order())
    p = tmp_path / "snap.pkl"
    assert e.save(p) >= 1
    from bunon import flow as fl
    fresh = fl.Engine()
    assert fresh.load(p) and fresh.ready()
    import pickle
    d = pickle.loads(p.read_bytes()); d["version"] = "other"; p.write_bytes(pickle.dumps(d))
    assert not fl.Engine().load(p)  # a snapshot from other code is ignored


def test_changed_order_answers_computing_with_progress_then_the_numbers(api):
    """D41: a changed order is computed in the background. The API answers 202 with the stage and progress until the
    plans are ready (never earlier numbers), then 200; the memo waits for the full comparison."""
    import time
    from api.main import ENGINE
    v = Visitor(api)
    email = api.get("/demo/email").json()["text"]
    it = v("post", "/intake/parse", json={"text": email})
    p = it["prefill"]
    o = v("post", "/orders", EXPORTER, json={"email": email, "total_qty": p["total_qty"], "own_capacity_qty": 0,
                                             "deadline": p["deadline"], "fob_usd_per_piece": 2.6})  # a changed input
    saved, ENGINE.wait_s = ENGINE.wait_s, 0.2
    try:
        t0 = time.time()
        r = api.get(f"/orders/{o['order_id']}/plan", headers={"X-Bunon-Session": v.sid})
        assert r.status_code == 202, r.text
        body = r.json()
        assert body["status"] == "computing" and body["what"] and 0 <= body["fraction"] <= 1 and "chance" not in body
        while r.status_code == 202:
            time.sleep(0.5)
            r = api.get(f"/orders/{o['order_id']}/plan", headers={"X-Bunon-Session": v.sid})
        first = time.time() - t0
        assert r.status_code == 200 and r.json()["chance"] is not None
        m = api.get(f"/orders/{o['order_id']}/memo", headers={"X-Bunon-Session": v.sid})
        while m.status_code == 202:
            time.sleep(0.5)
            m = api.get(f"/orders/{o['order_id']}/memo", headers={"X-Bunon-Session": v.sid})
        assert m.status_code == 200
        print(f"changed order: first plans {first:.1f} s, full comparison {time.time() - t0:.1f} s")
    finally:
        ENGINE.wait_s = saved


def test_ask_shows_a_clear_message_past_the_time_limit(api, monkeypatch):
    walk_v = Visitor(api)
    oid = walk_v.confirm()
    monkeypatch.setenv("BUNON_ASK_LIMIT_S", "0")
    j = walk_v("post", f"/orders/{oid}/ask", json={"question": "What if F0288 could only make half of its styles?"})
    assert j["status"] == "timeout" and "too slow on this server" in j["message"]
    assert j["steps"] and j["steps"][0]["kind"] == "prepare"


def test_the_factory_form_starts_from_its_own_latest_update(api):
    """D46: the daily-update form's defaults come from the factory's latest update; a second one the same day is
    refused by the form, and the floor representative's count is never used."""
    v = Visitor(api)
    oid = v.confirm()
    v.to_day12(oid)
    v("get", f"/orders/{oid}/updates")
    f = v("get", f"/factory/F1558/update-form?order_id={oid}")
    assert (f["day"], f["last_day"], f["last_pieces"], f["workers_planned"], f["posted_today"]) == (12, 12, 1_800, None, False)  # D50: the update states no attendance
    assert f["pieces_planned"] > 0
    v("post", "/factory/F1558/update", FACTORY, json={"order_id": oid, "pieces_done": 1_850, "workers_present": 44,
                                                     "workers_planned": 60})
    f = v("get", f"/factory/F1558/update-form?order_id={oid}")
    assert f["posted_today"] and f["last_pieces"] == 1_850
    v("get", f"/factory/F9999/update-form?order_id={oid}", ok=409)


def test_each_factory_confirms_its_order_before_production(walk, api):
    """D49: approving the split sends each factory in it its order (styles, pieces, rate, finish-by date); day 12
    waits until every one is confirmed in the factory's app. An issue keeps it waiting; the factory can confirm later."""
    c0 = walk["confirmations0"]
    assert [(c["factory_id"], c["status"]) for c in c0] == [("F0288", "waiting"), ("F1558", "waiting")]
    assert "S01, S02, S04, S05, S08, S10" in c0[0]["text"] and "pieces to cut" in c0[0]["text"]
    assert [c["status"] for c in walk["confirmations"]] == ["confirmed", "confirmed"]
    v = Visitor(api)
    oid = v.confirm()
    v("get", f"/orders/{oid}/plan")
    v("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "plan", "decision": "approved"})
    v("get", f"/orders/{oid}/round")
    v("post", f"/orders/{oid}/round/approve", EXPORTER)
    v("post", f"/orders/{oid}/advance", EXPORTER, json={"to": "replies"})
    v("get", f"/orders/{oid}/split")
    v("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "split", "decision": "approved"})
    assert v("get", f"/factory/F2314/order?order_id={oid}") is None          # not in the split: nothing to confirm
    v("post", "/factory/F1558/order", FACTORY, ok=409, json={"order_id": oid, "decision": "issue"})   # needs a note
    v("post", "/factory/F1558/order", FACTORY, json={"order_id": oid, "decision": "issue", "note": "Fabric date?"})
    v("post", "/factory/F0288/order", FACTORY, json={"order_id": oid, "decision": "confirm"})
    st = {c["factory_id"]: (c["status"], c["note"]) for c in v("get", f"/orders/{oid}/confirmations")}
    assert st == {"F0288": ("confirmed", None), "F1558": ("issue", "Fabric date?")}
    r = api.post(f"/orders/{oid}/advance", headers={"X-Bunon-Session": v.sid, "X-Bunon-Role": PM}, json={"to": "update"})
    assert r.status_code == 409 and "F1558" in r.json()["detail"]
    v("post", "/factory/F1558/order", FACTORY, json={"order_id": oid, "decision": "confirm"})
    v("post", f"/orders/{oid}/advance", PM, json={"to": "update"})
    kinds = [e["kind"] for e in v("get", f"/orders/{oid}/timeline")]
    assert "orders_sent" in kinds and kinds.count("factory_order_confirmed") == 2 and "factory_order_issue" in kinds


# --- D52, judge fix 2: the floor count visibly matters ----------------------------------------------------------------

@pytest.fixture(scope="module")
def day12(api):
    v = Visitor(api)
    oid = v.confirm()
    v.to_day12(oid)
    v("get", f"/orders/{oid}/updates")
    return v, oid


# count -> pieces short, expected loss of doing nothing, verdict, best option(s), level (the engine's numbers, D52)
COUNTS = [(0, 6_720, 2_155_023, "none", (), "act today"),
          (500, 5_220, 1_666_885, "clear", ("surge",), "act today"),
          (800, 4_320, 1_407_135, "clear", ("surge",), "act today"),
          (1_200, 3_120, 1_060_802, "clear", ("move",), "act today"),
          (1_600, 1_920, 714_469, "clear", ("move",), "act today"),
          (1_800, 1_320, 541_303, "same", ("move", "surge"), "act today"),
          (2_000, 720, 368_136, "clear", ("surge",), "act today"),
          (2_800, 0, 160_337, "none", (), "on track"),
          (6_720, 0, 160_337, "none", (), "on track")]


def test_every_floor_count_recalculates_and_reads_sensibly(day12):
    """One order, one count after the other: each corrects the last, so everything follows the latest count and every
    count stays on the timeline. No crash, no live AI call, and text that fits the numbers."""
    v, oid = day12
    for i, (n, short, nothing, verdict, best, level) in enumerate(COUNTS):
        v("post", f"/orders/{oid}/floor-report", FLOOR, json={"factory_id": "F1558", "pieces_done": n, "workers_present": 42,
                                                             "workers_planned": 60})
        f = v("get", f"/orders/{oid}/forecast")
        x = f["loss"]
        assert (f["order_shortfall"], round(x["do_nothing"]["total_bdt"]), x["verdict"], f["level"]) == \
            (short, nothing, verdict, level), n
        assert set(x["best"]) == set(best), n
        assert round(x["normal_bdt"]) == 160_337
        b = f["before"]
        assert (b["factory_count"], b["floor_count"], b["order_shortfall"], round(b["loss"]["do_nothing"]["total_bdt"])) == \
            (1_800, n, 1_320, 541_303), n
        e = v("get", f"/orders/{oid}/warning")["explanation"]
        text = "" if e is None else " ".join([e["decision"], *e["bullets"]])
        assert (e is None) == (level == "on track") and (e is None or e["source"] in ("cache", "template"))
        assert ("above the factory's own report" in text) == (n == 2_000), text
        assert "below the factory's own report" not in text or n < 1_800
        r = v("get", f"/orders/{oid}/rescue")
        o = {y["kind"]: y for y in r["options"]}
        assert r["needed"] == (short > 0) and r["cancel_loss_bdt"] == 4_400_000
        assert all(y["cancel_risk_bdt"] is not None for y in o.values() if y["allowed"] and y["chance"] is not None)
        if n in (500, 800):
            assert o["move"]["note"].startswith("F2829 can't take all the unstarted styles"), o["move"]["note"]
    tl = [e["summary"] for e in v("get", f"/orders/{oid}/timeline") if e["kind"].startswith("floor_report")]
    assert len(tl) == len(COUNTS) and "counted 0 at F1558" in tl[0] and tl[-1].endswith("2,800 -> 6,720")
    fr = v("get", f"/orders/{oid}/updates")
    assert [r["corrected"] for r in fr["floor_reports"]] == [True] * (len(COUNTS) - 1) + [False]
    assert len(fr["mismatches"]) == 1 and fr["mismatches"][0]["floor_count"] == 6_720
    assert "F1558" in fr["floor_report_correctable"]


def test_a_bad_floor_count_gets_a_plain_sentence(day12):
    v, oid = day12
    for body, words in (({"pieces_done": None}, "Enter the number of pieces"), ({"pieces_done": ""}, "Enter the number of pieces"),
                        ({}, "Enter the number of pieces"), ({"pieces_done": -5}, "cannot be negative"),
                        ({"pieces_done": 10, "workers_present": 70, "workers_planned": 60}, "More workers present")):
        r = v("post", f"/orders/{oid}/floor-report", FLOOR, ok=422, json={"factory_id": "F1558", **body})
        assert isinstance(r["detail"], str) and words in r["detail"]
    r = v("post", f"/orders/{oid}/floor-report", FLOOR, ok=409, json={"factory_id": "F1558", "pieces_done": 9_000})
    assert "was given 6,720 pieces" in r["detail"]


def test_no_correction_after_a_rescue_was_chosen(api):
    v = Visitor(api)
    oid = v.confirm()
    v.to_day12(oid)
    v("get", f"/orders/{oid}/updates")
    v("post", f"/orders/{oid}/floor-report", FLOOR, json={"factory_id": "F1558", "pieces_done": 1_600})
    v("post", f"/orders/{oid}/rescue/choice", PM, json={"kind": "move"})
    r = v("post", f"/orders/{oid}/floor-report", FLOOR, ok=409, json={"factory_id": "F1558", "pieces_done": 1_500})
    assert "a rescue was already chosen" in r["detail"]


def test_every_page_shows_the_same_record_and_estimate(walk):
    """D52, judge fix 3: F1558 read 98% in the Marketplace and 78% on its own page. Now: 14 of 18, and the estimate."""
    v, oid = walk["v"], walk["oid"]
    want = {"jobs": 18, "thin": False, "on_time": 14, "estimate": pytest.approx(0.979, abs=5e-4)}
    plan = v("get", f"/orders/{oid}/plan")
    market = v("get", f"/factories?order_id={oid}")
    own = v("get", "/factory/F1558/record")
    assert next(x for x in plan["lines"] if x["factory_id"] == "F1558")["record"] == want
    assert next(x for x in market["factories"] if x["factory_id"] == "F1558")["record"] == want
    assert own["record"] == want and own["synthetic_history"]["on_time_rate"] == pytest.approx(14 / 18)
    assert plan["estimate_note"] == market["estimate_note"] == own["estimate_note"]
    assert [w["factory_id"] for w in plan["why"]] == ["F1558"]
    hidden = [f["record"] for f in market["factories"] if f["record_shared"] is False]
    assert all(r["jobs"] is None and r["on_time"] is None for r in hidden)


# --- D52: totals add up on screen, the basic plan beside ours, and no live AI call in a demo workspace ----------------

def _all_live(monkeypatch):
    """Live mode with a provider that fails the test if anything asks it."""
    from bunon import llm
    asked = []
    monkeypatch.setenv(C.LLM_MODE_ENV, "live")

    def refuse(self):
        asked.append(self)
        raise llm.LLMError("a live AI call was attempted")
    monkeypatch.setattr(llm.LLMClient, "_provider_or_create", refuse)
    monkeypatch.setattr(llm.LLMClient, "spend", lambda self: None)
    return asked


def test_plan_shows_the_basic_plans_cost_and_short_pieces(api):
    v = Visitor(api)
    p = v("get", f"/orders/{v.confirm()}/plan")
    assert round(p["short_cost_bdt"]) == 233_571 and round(p["naive_short_cost_bdt"]) == 459_502
    assert round(p["cost_total_bdt"]) == 1_765_173 and round(p["naive_cost_bdt"]) == 1_618_480


@pytest.mark.parametrize("pieces,kind", [(1_777, "surge"), (2_000, "surge"), (1_600, "accept_shortfall"),
                                         (1_600, "renegotiate_date"), (1_600, "move")])
def test_no_live_ai_call_on_any_rescue_path(api, monkeypatch, pieces, kind):
    asked = _all_live(monkeypatch)
    v = Visitor(api)
    oid = v.confirm()
    v("get", f"/orders/{oid}/memo")
    v.to_day12(oid)
    v("post", f"/orders/{oid}/floor-report", FLOOR, json={"factory_id": "F1558", "pieces_done": pieces, "note": ""})
    v("get", f"/orders/{oid}/warning")
    v("get", f"/orders/{oid}/attribution")
    loss = v("get", f"/orders/{oid}/forecast")["loss"]
    for c in (loss["do_nothing"], loss["buyer"], *loss["own"]):
        assert c["with_risk_bdt"] == round(c["total_bdt"]) + round(c["risk_bdt"])
    if pieces == 1_600:
        got = {c["kind"]: round(c["with_risk_bdt"]) for c in (loss["do_nothing"], loss["buyer"], *loss["own"])}
        assert (got["accept_shortfall"], got["move"], got["renegotiate_date"]) == (910_269, 588_112, 246_174)
    v("post", f"/orders/{oid}/rescue/choice", PM, json={"kind": kind})
    if kind == "move":
        v("post", f"/orders/{oid}/decisions", PM, json={"step": "rescue", "decision": "approved"})
    msgs = v("get", f"/orders/{oid}/rescue/messages")["messages"]
    assert all(m["source"] in ("cache", "template") and m["text"] for m in msgs)
    assert bool(msgs) == (kind in ("surge", "move"))      # ship short and a new date need no message to a factory
    if msgs:
        v("post", f"/orders/{oid}/rescue/messages/send", PM)
        v("get", f"/orders/{oid}/rescue/messages")
    v("post", f"/orders/{oid}/advance", PM, json={"to": "qc"})
    v("get", f"/orders/{oid}/qc")
    assert asked == []


def test_a_visitors_own_email_may_still_be_read_live(api, monkeypatch):
    asked = _all_live(monkeypatch)
    v = Visitor(api)
    v("post", "/intake/parse", json={"text": api.get("/demo/email").json()["text"]})
    assert asked == []
    v("post", "/intake/parse", json={"text": "Dear Sir, we need 9,100 pcs of a basic tee by 3 March 2027."})
    assert asked


def test_marketplace_shows_no_estimate_without_a_record(api):
    """D52, item 4: no past jobs reads "No record yet" with no percentage; thin records say so."""
    v = Visitor(api)
    fs = v("get", "/factories")["factories"]
    none = [f for f in fs if f["record"]["jobs"] == 0]
    assert "F0882" in {f["factory_id"] for f in none}
    assert all(f["record"]["estimate"] is None and not f["record"]["thin"] for f in none)
    seen = [f["record"] for f in fs if f["record"]["jobs"]]
    assert seen and all(0 <= r["on_time"] <= r["jobs"] and r["estimate"] is not None for r in seen)
    assert {r["jobs"] for r in seen if r["thin"]} <= {1, 2} and all(r["thin"] for r in seen if r["jobs"] < 3)
    print(len(fs), len(none), sum(r["thin"] for r in seen))


def test_the_fabric_page_says_s01s_rate_was_not_followed_and_the_cause_starts_unclear(api):
    v = Visitor(api)
    oid = v.confirm()
    v.to_day12(oid)
    rows = {r["style"]: r for r in v("get", f"/orders/{oid}/fabric")["rows"]}
    assert "did not follow it" in rows["S01"]["note"] and rows["S06"]["note"] is None
    assert rows["S01"]["booked_kg"] == rows["S06"]["booked_kg"] == 204.0
    v("get", f"/orders/{oid}/updates")
    d = v("get", f"/orders/{oid}/attribution")["delays"][0]
    assert d["factory_id"] == "F1558" and d["suggested"] == "unclear" and d["decided"] is None
    assert any("power cut" in x for x in d["notes"])


# --- D52, item 9: the demo shortcut --------------------------------------------------------------------------------------

def test_jump_to_day_12_equals_the_steps_by_hand_and_stops_before_the_floor_report(api, monkeypatch):
    asked = _all_live(monkeypatch)
    hand, jump = Visitor(api), Visitor(api)
    a = hand.confirm()
    hand.to_day12(a)
    o = jump("post", "/demo/jump", EXPORTER)            # no order yet: the demo order is confirmed first
    b = o["order_id"]
    assert o["day"] == 12 and o["step"] == "follow_up"
    fa, fb = hand("get", f"/orders/{a}/forecast"), jump("get", f"/orders/{b}/forecast")
    assert fa == fb and fb["before"] is None and round(fb["loss"]["do_nothing"]["total_bdt"]) == 541_303
    assert jump("get", f"/orders/{b}/updates")["floor_reports"] == []
    kinds = lambda v, oid: [e["kind"] for e in v("get", f"/orders/{oid}/timeline")]  # noqa: E731
    assert [k for k in kinds(jump, b) if k != "demo_shortcut"] == kinds(hand, a)
    assert kinds(jump, b).count("demo_shortcut") == 1
    assert "already on day 12" in jump("post", "/demo/jump", EXPORTER, ok=409)["detail"]
    assert asked == []


def test_jump_continues_a_half_done_order_and_needs_an_exporter(api):
    v = Visitor(api)
    oid = v.confirm()
    v("get", f"/orders/{oid}/plan")
    v("post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "plan", "decision": "approved"})
    v("post", "/demo/jump", FACTORY, ok=403)
    o = v("post", "/demo/jump", EXPORTER)
    assert o["order_id"] == oid and o["day"] == 12
    assert len([e for e in v("get", f"/orders/{oid}/timeline") if e["summary"].startswith("Initial plan approved")]) == 1


def test_compliance_reads_as_words(api):
    f = {x["name"]: x["value"] for x in Visitor(api)("post", "/intake/parse", json={"text": api.get("/demo/email").json()["text"]})["fields"]}
    assert f["compliance_required"] == "RSC, BSCI"
