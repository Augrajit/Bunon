"""Accounts, sign-in cookies, roles, factory links, the demo accounts and reset, and the demo subscription (SPEC.md D47).
Local SQLite stores here; tests/test_postgres.py runs the store on Postgres (Neon's test branch) when it is set."""
from __future__ import annotations

import os

import pytest

from bunon import accounts as ac
from bunon import config as C
from bunon import decisions as dl

pytestmark = pytest.mark.skipif(not C.PUBLIC_DB.exists(), reason="run `python -m bunon.data_gen` first")
EXPORTER, PM, FLOOR, FACTORY = "Merchandiser", "Production manager", "Floor representative", "Factory owner"


def test_passwords_are_scrypt_hashes_checked_in_constant_time():
    h = ac.hash_password("correct horse battery")
    assert h.startswith("scrypt$16384$8$1$") and "correct" not in h
    assert ac.check_password("correct horse battery", h) and not ac.check_password("wrong horse battery", h)
    assert h != ac.hash_password("correct horse battery")   # a new salt each time
    assert not ac.check_password("x", "md5$nonsense")


@pytest.fixture(scope="module")
def api(tmp_path_factory):
    d = tmp_path_factory.mktemp("acc")
    keys = ("BUNON_STORE_DIR", dl.LOG_DB_ENV, "BUNON_API_WARM", C.LLM_MODE_ENV, "BUNON_API_WAIT", ac.CORE_DB_ENV,
            "DATABASE_URL")
    old = {k: os.environ.get(k) for k in keys}
    os.environ.update({"BUNON_STORE_DIR": str(d / "s"), dl.LOG_DB_ENV: str(d / "d.db"), "BUNON_API_WARM": "0",
                       C.LLM_MODE_ENV: "offline", "BUNON_API_WAIT": "900", ac.CORE_DB_ENV: str(d / "core.db"),
                       "DATABASE_URL": ""})
    from fastapi.testclient import TestClient
    from api.main import ENGINE, app
    ENGINE.wait_s = 900.0
    with TestClient(app) as c:   # start-up creates the demo accounts
        yield app
    for k, v in old.items():
        os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)


def client(app):
    from fastapi.testclient import TestClient
    return TestClient(app)


def call(c, method, path, role=None, ok=200, ws=None, **kw):
    h = {**({"X-Bunon-Role": role} if role else {}), **({"X-Bunon-Workspace": ws} if ws else {})}
    r = getattr(c, method)(path, headers=h, **kw)
    assert r.status_code == ok, (method, path, r.status_code, r.text[:300])
    return r.json()


def confirm(c, role=EXPORTER) -> str:
    email = c.get("/demo/email").json()["text"]
    p = call(c, "post", "/intake/parse", json={"text": email})["prefill"]
    return call(c, "post", "/orders", role, json={"email": email, "total_qty": p["total_qty"], "own_capacity_qty": 0,
                                                 "deadline": p["deadline"]})["order_id"]


def test_sign_up_log_in_and_orders_persist_across_sessions(api):
    a = client(api)
    r = a.post("/auth/signup", json={"email": "Owner@Example.com", "password": "a long password", "kind": "exporter"})
    assert r.status_code == 200, r.text
    ck = r.headers["set-cookie"].lower()
    assert "bunon_auth=" in ck and "httponly" in ck and "samesite=lax" in ck and "path=/" in ck
    me = r.json()
    assert me["account"]["email"] == "owner@example.com" and me["account"]["roles"][1] == EXPORTER
    assert me["workspace"]["kind"] == "org" and len(me["workspace"]["join_code"]) == 8
    oid = confirm(a)                               # no session header: the cookie is the account
    call(a, "post", "/auth/logout")
    call(a, "get", "/orders", ok=401)
    b = client(api)                                # another browser, the same account
    call(b, "post", "/auth/login", json={"email": "owner@example.com", "password": "a long password"})
    assert [o["order_id"] for o in call(b, "get", "/orders")] == [oid]
    call(b, "get", "/orders", role=FACTORY, ok=403)   # an exporter account cannot act as a factory
    call(client(api), "post", "/auth/login", json={"email": "owner@example.com", "password": "wrong password!"}, ok=401)
    call(client(api), "post", "/auth/signup", ok=400,
         json={"email": "owner@example.com", "password": "another long one", "kind": "exporter"})
    call(client(api), "post", "/auth/signup", ok=422, json={"email": "x@example.com", "password": "short", "kind": "exporter"})


def test_floor_rep_joins_with_the_code_and_factory_owner_sees_only_its_requests(api):
    ex = client(api)
    me = call(ex, "post", "/auth/signup", json={"email": "ex2@example.com", "password": "exporter password", "kind": "exporter"})
    code = me["workspace"]["join_code"]
    fl = client(api)
    call(fl, "post", "/auth/signup", ok=400, json={"email": "f@example.com", "password": "floor password",
                                                    "kind": "floor_rep", "join_code": "NOPE"})
    m = call(fl, "post", "/auth/signup", json={"email": "f@example.com", "password": "floor password",
                                               "kind": "floor_rep", "join_code": code})
    assert m["account"]["roles"] == [FLOOR] and m["workspace"]["join_code"] is None
    oid = confirm(ex)
    assert [o["order_id"] for o in call(fl, "get", "/orders", role=FLOOR)] == [oid]   # the same organisation
    call(fl, "post", f"/orders/{oid}/decisions", role=EXPORTER, ok=403, json={"step": "plan", "decision": "approved"})
    fo = client(api)
    call(fo, "post", "/auth/signup", ok=400, json={"email": "fo@example.com", "password": "factory password",
                                                   "kind": "factory_owner", "factory_id": "F9999"})
    call(fo, "post", "/auth/signup", json={"email": "fo@example.com", "password": "factory password",
                                           "kind": "factory_owner", "factory_id": "F1558"})
    assert call(fo, "get", "/me/factory-requests") == []
    call(ex, "get", f"/orders/{oid}/plan")
    call(ex, "post", f"/orders/{oid}/decisions", EXPORTER, json={"step": "plan", "decision": "approved"})
    call(ex, "get", f"/orders/{oid}/round")
    call(ex, "post", f"/orders/{oid}/round/approve", EXPORTER)
    reqs = call(fo, "get", "/me/factory-requests")
    assert [(r["order_id"], r["exporter"]) for r in reqs] == [(oid, "example.com")]
    ws = reqs[0]["workspace_id"]
    inbox = call(fo, "get", f"/factory/F1558/inbox?order_id={oid}", FACTORY, ws=ws)
    assert inbox and all(m["msg_id"].endswith("F1558") for m in inbox)   # its own request only
    call(fo, "get", f"/orders/{oid}/plan", FACTORY, ws=ws, ok=403)          # never the exporter's plan
    call(fo, "get", f"/orders/{oid}/round", FACTORY, ws=ws, ok=403)         # nor other factories' requests
    call(fo, "get", f"/factory/F0288/inbox?order_id={oid}", FACTORY, ws=ws, ok=403)   # nor another factory's inbox
    call(fo, "get", f"/factory/F1558/inbox?order_id={oid}", FACTORY, ws="0" * 32, ok=404)


def test_demo_accounts_reset_and_the_demo_trial(api):
    logins = call(client(api), "get", "/demo/logins")
    assert {l["kind"] for l in logins} == set(ac.KINDS) and all(l["password"] == ac.DEMO_PASSWORD for l in logins)
    d = client(api)
    me = call(d, "post", "/auth/login", json={"email": "exporter@demo.bunon.app", "password": ac.DEMO_PASSWORD})
    assert me["account"]["is_demo"] and me["workspace"]["is_demo"]
    confirm(d)
    plans = call(d, "get", "/plans")
    assert len(plans["plans"]) == 3 and "no payment" in plans["note"] and "Proposed" in plans["note"]
    w = call(d, "post", "/account/trial", json={"plan_id": "growth"})
    assert w["plan_id"] == "growth" and w["trial_until"]
    call(d, "post", "/account/trial", ok=400, json={"plan_id": "gold"})
    call(d, "post", "/demo/reset")
    assert call(d, "get", "/orders") == [] and call(d, "get", "/me")["workspace"]["plan_id"] is None
    real = client(api)
    call(real, "post", "/auth/signup", json={"email": "real@example.com", "password": "real password!", "kind": "exporter"})
    call(real, "post", "/demo/reset", ok=403)                     # a real account's orders are never reset
    fac = client(api)
    call(fac, "post", "/auth/login", json={"email": "factory@demo.bunon.app", "password": ac.DEMO_PASSWORD})
    call(fac, "post", "/account/trial", ok=403, json={"plan_id": "starter"})   # factories are free


def test_one_click_demo_still_works_without_an_account(api):
    c = client(api)
    sid = c.post("/session").json()["session_id"]
    h = {"X-Bunon-Session": sid, "X-Bunon-Role": EXPORTER}
    assert c.get("/orders", headers=h).json() == []
    assert c.get("/me", headers=h).json()["workspace"]["kind"] == "visitor"
    assert c.post("/account/trial", headers=h, json={"plan_id": "starter"}).json()["plan_id"] == "starter"
    assert c.post("/demo/reset", headers=h).status_code == 200


def test_idle_demo_visitors_are_cleared_but_accounts_stay(api):
    from datetime import timedelta
    c = client(api)
    sid = c.post("/session").json()["session_id"]
    old = ac._iso(ac._now() - timedelta(days=8))
    ac._run("UPDATE workspaces SET last_seen_utc = ?, created_utc = ? WHERE workspace_id IN (?, ?)",
            (old, old, sid, ac.DEMO_ORG))
    assert ac.cleanup_visitors() >= 1
    assert ac.workspace(sid) is None and ac.workspace(ac.DEMO_ORG) is not None


def test_the_laptop_run_always_uses_local_sqlite(monkeypatch):
    """run_local.bat sets BUNON_STORAGE=local before anything starts, which wins over any DATABASE_URL (env or .env)."""
    from bunon import db
    monkeypatch.setenv(db.URL_ENV, "postgresql://user:pw@example-neon-host/db")
    assert db.using_postgres()
    monkeypatch.setenv(db.STORAGE_ENV, "local")
    assert not db.using_postgres() and db.database_url() is None
    bat = (C.ROOT / "run_local.bat").read_text(encoding="utf-8").splitlines()
    first = next(i for i, l in enumerate(bat) if l.strip() == 'set "BUNON_STORAGE=local"')
    assert first < min(i for i, l in enumerate(bat) if "python " in l and not l.startswith("rem"))   # before any Python


def test_the_demo_jump_and_the_no_live_rule_are_for_demo_workspaces_only(api, monkeypatch):
    """D52: a real account's workspace has no shortcut, and keeps the live AI its own orders may need."""
    from api.main import Ctx
    monkeypatch.setenv(C.LLM_MODE_ENV, "live")
    a = client(api)
    call(a, "post", "/auth/signup", json={"email": "jump-check@example.com", "password": "a long password", "kind": "exporter"})
    call(a, "post", "/demo/jump", EXPORTER, ok=403)
    u = ac.user_for_token(a.cookies.get(ac.COOKIE))
    assert Ctx(u.workspace_id, EXPORTER, u).client().mode == "live"
    ac.ensure_workspace("0" * 32, "visitor")
    assert Ctx("0" * 32, EXPORTER, None).client().mode == "offline"
    demo = ac.workspace(ac.DEMO_ORG)
    assert demo["is_demo"] and Ctx(ac.DEMO_ORG, EXPORTER, u).client().mode == "offline"
