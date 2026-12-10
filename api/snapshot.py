"""Build-time engine snapshot (SPEC D40): walk the demo path through the API as the front end does (offline, a
temporary store), so every engine result it needs is computed once, then save the engine's cache. The image loads it
at boot (BUNON_ENGINE_SNAPSHOT), so a host with little CPU does not recompute the demo.

    .venv/Scripts/python.exe -m api.snapshot data/engine_snapshot.pkl
    .venv/Scripts/python.exe -m api.snapshot --if-stale data/engine_snapshot.pkl   # only if missing or out of date
"""
from __future__ import annotations

import os
import sys
import tempfile
import time


def walk(c, sid: str) -> None:
    def go(m, path, role=None, **kw):
        r = getattr(c, m)(path, headers={"X-Bunon-Session": sid, **({"X-Bunon-Role": role} if role else {})}, **kw)
        assert r.status_code == 200, (path, r.status_code, r.text[:200])
        return r.json()

    email = go("get", "/demo/email")["text"]
    it = go("post", "/intake/parse", json={"text": email})
    p = it["prefill"]
    oid = go("post", "/orders", "Merchandiser", json={
        "email": email, "total_qty": p["total_qty"], "own_capacity_qty": it["own_capacity_default"],
        "deadline": p["deadline"], "fob_usd_per_piece": p.get("fob_usd_per_piece"),
        "late_penalty_pct_per_week": p.get("late_penalty_pct_per_week"), "quality_aql": p.get("quality_aql")})["order_id"]
    for x in ("plan", "memo", "new-entrants", "maths"):
        go("get", f"/orders/{oid}/{x}")
    go("get", f"/factories?order_id={oid}")
    go("post", f"/orders/{oid}/decisions", "Merchandiser", json={"step": "plan", "decision": "approved"})
    go("get", f"/orders/{oid}/round")
    go("post", f"/orders/{oid}/round/approve", "Merchandiser")
    go("post", f"/orders/{oid}/advance", "Merchandiser", json={"to": "replies"})
    go("get", f"/orders/{oid}/split")
    go("post", f"/orders/{oid}/decisions", "Merchandiser", json={"step": "split", "decision": "approved"})
    for cf in go("get", f"/orders/{oid}/confirmations"):   # D49: each factory confirms its order
        go("post", f"/factory/{cf['factory_id']}/order", "Factory owner", json={"order_id": oid, "decision": "confirm"})
    go("post", f"/orders/{oid}/advance", "Production manager", json={"to": "update"})
    u = go("get", f"/orders/{oid}/updates")
    for x in ("forecast", "warning", "rescue", "attribution"):  # the factory's own count
        go("get", f"/orders/{oid}/{x}")
    fs = u["floor_script"][0]
    go("post", f"/orders/{oid}/floor-report", "Floor representative",
       json={k: fs[k] for k in ("factory_id", "pieces_done", "workers_present", "workers_planned", "note")})
    for x in ("forecast", "warning", "rescue", "attribution"):  # with the floor representative's count
        go("get", f"/orders/{oid}/{x}")
    go("post", f"/orders/{oid}/rescue/choice", "Production manager", json={"kind": "move"})
    go("post", f"/orders/{oid}/decisions", "Production manager", json={"step": "rescue", "decision": "approved"})
    go("get", f"/orders/{oid}/rescue/messages")
    go("post", f"/orders/{oid}/rescue/messages/send", "Production manager")
    go("post", f"/orders/{oid}/advance", "Production manager", json={"to": "qc"})
    go("get", f"/orders/{oid}/qc")
    # the three example questions (D41): answered here once, so the site answers them instantly
    from api.main import WHATIF_EXAMPLES
    for q in WHATIF_EXAMPLES:
        j = go("post", f"/orders/{oid}/ask", json={"question": q})
        while j["status"] in ("running", "timeout"):
            time.sleep(0.5)
            j = go("get", f"/orders/{oid}/ask/{j['job_id']}")
        assert j["status"] == "done", j


def main(out: str) -> None:
    tmp = tempfile.mkdtemp(prefix="bunon-snapshot-")
    os.environ.update({"BUNON_STORE_DIR": tmp + "/sessions", "BUNON_DECISIONS_DB": tmp + "/decisions.db",
                       "BUNON_API_WARM": "0", "BUNON_LLM_MODE": "offline",
                       "BUNON_API_WAIT": "900", "BUNON_ASK_LIMIT_S": "900"})
    os.environ.pop("BUNON_ENGINE_SNAPSHOT", None)
    from fastapi.testclient import TestClient
    from api.main import ENGINE, app
    t0 = time.time()
    with TestClient(app) as c:
        ENGINE.warm()
        walk(c, c.post("/session").json()["session_id"])
    n = ENGINE.save(out)
    print(f"snapshot {out}: {n} cached results in {time.time() - t0:.0f} s")


def is_current(path: str) -> bool:
    """True if the snapshot exists and was built from this code and data (the check the server makes at boot)."""
    from bunon import flow as fl
    return fl.Engine().load(path)


if __name__ == "__main__":
    # python -m api.snapshot [PATH]               build the snapshot
    # python -m api.snapshot --if-stale [PATH]    build it only if missing or built from other code (run_local.bat)
    args = [a for a in sys.argv[1:] if a != "--if-stale"]
    target = args[0] if args else "data/engine_snapshot.pkl"
    if "--if-stale" in sys.argv[1:] and is_current(target):
        print(f"snapshot {target}: up to date")
    else:
        main(target)
