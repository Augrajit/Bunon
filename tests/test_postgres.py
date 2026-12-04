"""The order store and the accounts on Postgres (SPEC.md D47), run only against Neon's `test` branch.

Skipped unless `BUNON_TEST_DATABASE_URL` is set in `.env`; refused (an error, not a skip) when it points at the main
database's host. Every schema made here is named `bunon_test_<run>_*` and dropped at the end.
"""
from __future__ import annotations

import os
import secrets
from datetime import date

import pytest

from bunon import db

URL = db.test_url()   # raises if it looks like the main database
pytestmark = pytest.mark.skipif(URL is None, reason=f"set {db.TEST_URL_ENV} (Neon's test branch) to run these")


def _served_by_a_live_site(url: str) -> bool:
    """A running server (Render) keeps its accounts in an unprefixed `core` schema. If the test branch has one, the
    host's DATABASE_URL points at the test branch: refuse, rather than share a database with a live site."""
    with db._pool(url).connection() as con:
        return bool(con.execute("SELECT 1 FROM information_schema.schemata WHERE schema_name = 'core'").fetchone())


@pytest.fixture(scope="module", autouse=True)
def _not_a_live_database():
    if URL is not None and _served_by_a_live_site(URL):
        pytest.fail(f"{db.TEST_URL_ENV} holds a live site's data (schema 'core'): the host's DATABASE_URL points at the "
                    "test branch. Give Render the main branch's string, then drop the test branch's core and w_* "
                    "schemas (DEPLOY.md).", pytrace=False)


@pytest.fixture(scope="module")
def pg():
    run = f"bunon_test_{secrets.token_hex(3)}_"
    old = {k: os.environ.get(k) for k in (db.URL_ENV, db.PREFIX_ENV)}
    os.environ[db.URL_ENV], os.environ[db.PREFIX_ENV] = URL, run
    from bunon import accounts as ac
    from bunon.store import Store
    ac._ready.clear()
    Store._ready.clear()
    try:
        yield run
    finally:
        with db._pool(URL).connection() as con:
            for (name,) in con.execute("SELECT schema_name FROM information_schema.schemata WHERE schema_name LIKE %s",
                                       (run + "%",)).fetchall():
                assert name.startswith("bunon_test_")
                con.execute(f'DROP SCHEMA "{name}" CASCADE')
            con.commit()
        for k, v in old.items():
            os.environ.pop(k, None) if v is None else os.environ.__setitem__(k, v)
        ac._ready.clear()
        Store._ready.clear()


def test_the_store_behaves_as_on_sqlite(pg, tmp_path):
    from bunon.store import Store, open_store
    ws = secrets.token_hex(16)
    for s in (open_store(ws), Store(tmp_path / "x.db")):   # Postgres first, then the same calls on SQLite
        s.insert_order({"order_id": "O1", "created_utc": "t", "product": "tee", "total_qty": 10, "own_capacity_qty": 0,
                        "subcontract_qty": 10, "order_date": "2027-01-03", "deadline": "2027-01-31", "order_json": "{}",
                        "status": "open"})
        s.insert_order({"order_id": "O2", "created_utc": "t", "product": "tee", "total_qty": 5, "own_capacity_qty": 0,
                        "subcontract_qty": 5, "order_date": "2027-01-03", "deadline": "2027-01-31", "order_json": "{}",
                        "status": "open"})
        assert s.order_ids() == ["O1", "O2"]
        seq = s.add_event("O1", 0, date(2027, 1, 3), "order_confirmed", "confirmed", "Merchandiser", payload={"a": 1})
        assert seq >= 1 and s.events("O1")[0]["kind"] == "order_confirmed"
        assert s.add_allocation("O1", "p1", "Bunon", [{"factory_id": "F1"}], 0.9, 100.5, 0) == 1
        assert s.add_allocation("O1", "p2", "Naive", [], 0.5, 90.0, 0) == 2
        s.set_allocation_status("O1", 2, "approved", "Merchandiser")
        assert [a["status"] for a in s.allocations("O1")] == ["proposed", "approved"]
        base = {"order_id": "O1", "factory_id": "F1", "direction": "out", "text": "a", "story_day": 0}
        s.insert("messages", {**base, "msg_id": "m1"})
        s.insert("messages", {**base, "msg_id": "m2", "text": "b"})
        s.insert("messages", {**base, "msg_id": "m1", "text": "a2"})   # REPLACE: new row, moved to the end
        assert [(m["msg_id"], m["text"], m["kind"]) for m in s.messages("O1")] == [("m2", "b", None), ("m1", "a2", None)]
        s.update_messages("O1", ["m2"], sent_day=1)
        assert {m["msg_id"]: m["sent_day"] for m in s.messages("O1")} == {"m1": None, "m2": 1}
        s.set_share_visibility("F1", "record", "all_exporters")
        assert s.share_visibility("F1", "record") == "all_exporters"
        s.insert("fabric_receipts", {"receipt_id": "r1", "order_id": "O1", "factory_id": "F1", "story_day": 2,
                                     "style": "S01", "kg": 12.345678, "source": "typed", "confirmed_by_role": "Merchandiser"})
        assert s.rows("fabric_receipts", "O1")[0]["kg"] == pytest.approx(12.345678, abs=1e-9)   # REAL as double
        with pytest.raises(ValueError):
            s.insert("messages", {**base, "msg_id": "m3", "nope": 1})


def test_accounts_and_reset_on_postgres(pg):
    from bunon import accounts as ac
    from bunon.store import open_store
    ac.ensure_demo_accounts()
    ac.ensure_demo_accounts()   # idempotent
    u, token = ac.log_in("exporter@demo.bunon.app", ac.DEMO_PASSWORD)
    assert ac.user_for_token(token) == u and u.workspace_id == ac.DEMO_ORG
    s = open_store(u.workspace_id)
    s.insert_order({"order_id": "D1", "created_utc": "t", "product": "tee", "total_qty": 1, "own_capacity_qty": 0,
                    "subcontract_qty": 1, "order_date": "2027-01-03", "deadline": "2027-01-31", "order_json": "{}",
                    "status": "open"})
    ac.link_factories(u.workspace_id, "D1", ["F1558"], 0)
    assert [r["order_id"] for r in ac.factory_requests("F1558")] == ["D1"]
    ac.start_trial(u.workspace_id, "starter")
    ac.reset_workspace(u.workspace_id)
    assert open_store(u.workspace_id).order_ids() == [] and ac.factory_requests("F1558") == []
    assert ac.workspace(u.workspace_id)["plan_id"] is None
    ac.log_out(token)
    assert ac.user_for_token(token) is None


def test_the_decision_log_on_postgres(pg):
    from bunon import decisions as dl
    old = os.environ.pop(dl.LOG_DB_ENV, None)
    try:
        dl.log_decision("plan", "approved", "Merchandiser", "p1", "approved the plan")
        assert dl.read_log().iloc[0]["summary"] == "approved the plan"
    finally:
        if old is not None:
            os.environ[dl.LOG_DB_ENV] = old


def test_concurrent_first_requests_and_writes_do_not_collide(pg):
    """D48 (found on the live site): several requests at once on a new workspace, writing the same row. The schema
    is created once, and SQLite's REPLACE is one atomic upsert, so nobody gets a duplicate-key error."""
    import threading
    from bunon.store import open_store
    ws = secrets.token_hex(16)
    errors: list[str] = []

    def work(i):
        try:
            s = open_store(ws)
            for k in range(3):
                s.insert("messages", {"msg_id": "m1", "order_id": "O1", "factory_id": "F1", "direction": "in",
                                      "text": f"t{i}.{k}", "story_day": 0})
        except Exception as e:  # noqa: BLE001
            errors.append(f"{type(e).__name__}: {e}")

    threads = [threading.Thread(target=work, args=(i,)) for i in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == []
    rows = open_store(ws).messages("O1")
    assert len(rows) == 1 and rows[0]["text"].startswith("t")
