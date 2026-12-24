"""Check the demo's published numbers on this machine: the plan, then day 12 with a floor count of 1,600. Uses a visitor's
own workspace, so no other order is touched. Used by setup_linux.sh.

    python tools/check_demo_numbers.py                          # in this process, with a temporary store
    python tools/check_demo_numbers.py http://localhost:8080    # against the running server (run_local.sh)
"""
from __future__ import annotations

import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def check(c, base: str) -> bool:
    sid = c.post(base + "/session").json()["session_id"]

    def go(method: str, path: str, role: str = "Merchandiser", **kw):
        end = time.time() + 600
        while True:
            r = c.request(method, base + path, headers={"X-Bunon-Session": sid, "X-Bunon-Role": role}, **kw)
            if r.status_code != 202 or time.time() > end:      # 202: still computing
                break
            time.sleep(1)
        if r.status_code != 200:
            sys.exit(f"{path}: {r.status_code} {r.text[:200]}")
        return r.json()

    oid = go("POST", "/demo/jump")["order_id"]
    plan = go("GET", f"/orders/{oid}/plan")
    go("POST", f"/orders/{oid}/floor-report", "Floor representative",
       json={"factory_id": "F1558", "pieces_done": 1600, "workers_present": 42, "workers_planned": 60, "note": "check"})
    loss = go("GET", f"/orders/{oid}/forecast")["loss"]
    move = next(o for o in loss["own"] if o["kind"] == "move")
    rows = [("Bunon's chance", f"{plan['chance']:.1%}", "92.1%"),
            ("Basic plan's chance", f"{plan['naive_chance']:.1%}", "90.0%"),
            ("Expected loss at 1,600, do nothing", f"{loss['do_nothing']['total_bdt']:,.0f}", "714,469"),
            ("Expected loss at 1,600, the move", f"{move['total_bdt']:,.0f}", "228,192")]
    for name, got, want in rows:
        print(f"{'OK  ' if got == want else 'DIFF'} {name}: {got}" + ("" if got == want else f" (published: {want})"))
    return all(got == want for _, got, want in rows)


def main() -> int:
    if len(sys.argv) > 1:
        import httpx
        with httpx.Client(timeout=120) as c:
            return 0 if check(c, sys.argv[1].rstrip("/") + "/api") else 1
    sys.path.insert(0, str(ROOT))
    snap = ROOT / "data" / "engine_snapshot.pkl"
    with tempfile.TemporaryDirectory(prefix="bunon-check-", ignore_cleanup_errors=True) as tmp:
        os.environ.update({"BUNON_STORAGE": "local", "DATABASE_URL": "", "BUNON_LLM_MODE": "offline", "BUNON_API_WARM": "0",
                           "BUNON_STORE_DIR": tmp + "/sessions", "BUNON_DECISIONS_DB": tmp + "/decisions.db",
                           "BUNON_CORE_DB": tmp + "/core.db"})
        if snap.exists():
            os.environ["BUNON_ENGINE_SNAPSHOT"] = str(snap)
        from fastapi.testclient import TestClient
        from api.main import app
        with TestClient(app) as c:
            return 0 if check(c, "") else 1


if __name__ == "__main__":
    sys.exit(main())
