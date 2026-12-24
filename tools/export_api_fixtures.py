"""Walk the demo path through the API (offline, a temporary store) and save every response the front end reads, keyed by
method and path, to frontend/src/test/api_fixtures.json. The front-end tests replay these as their mocked API, so the
mocks are real API output and match api/openapi.json. Re-run after an API change:

    .venv/Scripts/python.exe tools/export_api_fixtures.py
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
OUT = ROOT / "frontend" / "src" / "test" / "api_fixtures.json"


def main() -> None:
    tmp = tempfile.mkdtemp(prefix="bunon-fixtures-")
    os.environ.update({"BUNON_STORE_DIR": tmp + "/sessions", "BUNON_DECISIONS_DB": tmp + "/decisions.db",
                       "BUNON_API_WARM": "0", "BUNON_LLM_MODE": "offline",
                       "BUNON_API_WAIT": "900"})
    from fastapi.testclient import TestClient
    from api.main import app

    c = TestClient(app)
    sid = c.post("/session").json()["session_id"]
    snaps: dict[str, dict] = {}

    def go(method: str, path: str, role: str | None = None, key: str | None = None, **kw):
        h = {"X-Bunon-Session": sid, **({"X-Bunon-Role": role} if role else {})}
        r = getattr(c, method)(path, headers=h, **kw)
        assert r.status_code == 200, (path, r.status_code, r.text[:200])
        if method == "get" or key:
            snaps[key or f"GET {path.replace(oid_holder.get('oid', '@@'), '{id}')}"] = r.json()
        return r.json()

    oid_holder: dict = {}
    snaps["GET /health"] = {"ok": True, "ready": True}
    snaps["GET /meta"] = c.get("/meta").json()
    snaps["POST /session"] = {**c.post("/session").json(), "session_id": "0" * 32}
    email = go("get", "/demo/email")["text"]
    go("get", "/programme")
    go("get", "/me")              # D47: a one-click visitor (no account)
    go("get", "/plans")
    go("get", "/demo/logins")
    go("get", "/demo/docs")   # D44: four delivery orders read (cached), then the code's cross-checks
    docs = [go("post", "/intake/documents", "Merchandiser", key=f"POST /intake/documents@{n}", json={"demo": f"{n}.txt"})
            for n in ("S01", "S02", "S06", "S07")]
    go("post", "/intake/documents/check", key="POST /intake/documents/check",
       json={"docs": [{"name": d["name"], "fields": d["fields"], "tables": d["tables"]} for d in docs]})
    it = go("post", "/intake/parse", key="POST /intake/parse", json={"text": email})
    pre = it["prefill"]
    o = go("post", "/orders", "Merchandiser", key="POST /orders", json={
        "email": email, "total_qty": pre["total_qty"], "own_capacity_qty": it["own_capacity_default"],
        "deadline": pre["deadline"], "fob_usd_per_piece": pre.get("fob_usd_per_piece"),
        "late_penalty_pct_per_week": pre.get("late_penalty_pct_per_week"), "quality_aql": pre.get("quality_aql")})
    oid = oid_holder["oid"] = o["order_id"]
    snaps["GET /orders@intake"] = []
    for p in ("plan", "memo", "new-entrants"):
        go("get", f"/orders/{oid}/{p}")
    go("post", f"/orders/{oid}/decisions", "Merchandiser", json={"step": "plan", "decision": "approved"})
    go("get", f"/orders/{oid}/round")
    go("post", f"/orders/{oid}/round/approve", "Merchandiser")
    go("post", f"/orders/{oid}/advance", "Merchandiser", json={"to": "replies"})
    go("get", f"/orders/{oid}/offers")
    go("get", f"/orders/{oid}/split")
    go("post", f"/orders/{oid}/decisions", "Merchandiser", json={"step": "split", "decision": "approved"})
    go("get", f"/orders/{oid}/confirmations", key="GET /orders/{id}/confirmations@waiting")   # D49
    go("get", f"/factory/F1558/order?order_id={oid}", key="GET /factory/F1558/order@waiting")
    for f in ("F0288", "F1558"):
        go("post", f"/factory/{f}/order", "Factory owner", key=f"POST /factory/{f}/order",
           json={"order_id": oid, "decision": "confirm"})
    go("get", f"/orders/{oid}/confirmations")
    go("get", f"/factory/F1558/order?order_id={oid}")
    go("get", f"/orders/{oid}/fabric")
    go("get", "/demo/photos")
    go("post", f"/orders/{oid}/advance", "Production manager", json={"to": "update"})
    snaps["GET /orders@follow_up"] = go("get", "/orders")
    u = go("get", f"/orders/{oid}/updates")
    fs = u["floor_script"][0]
    go("post", f"/orders/{oid}/floor-report", "Floor representative",
       json={k: fs[k] for k in ("factory_id", "pieces_done", "workers_present", "workers_planned", "note")})
    for p in ("updates", "forecast", "warning", "rescue", "attribution"):
        go("get", f"/orders/{oid}/{p}")
    go("post", f"/orders/{oid}/rescue/choice", "Production manager", json={"kind": "move"})
    go("post", f"/orders/{oid}/decisions", "Production manager", json={"step": "rescue", "decision": "approved"})
    snaps["GET /orders/{id}/rescue@chosen"] = c.get(f"/orders/{oid}/rescue", headers={"X-Bunon-Session": sid}).json()
    go("get", f"/orders/{oid}/rescue/messages")
    go("post", f"/orders/{oid}/rescue/messages/send", "Production manager")
    go("post", f"/orders/{oid}/advance", "Production manager", json={"to": "qc"})
    go("get", f"/orders/{oid}/qc")
    snaps["GET /orders@gate_qc"] = go("get", "/orders")
    go("post", f"/orders/{oid}/qc", "Quality inspector", json={"rows": snaps["GET /orders/{id}/qc"]["prefill"]})
    from api.main import WHATIF_EXAMPLES
    go("post", f"/orders/{oid}/ask", "Merchandiser", key="POST /orders/{id}/ask", json={"question": WHATIF_EXAMPLES[0]})   # D53
    for p in ("record", "ratings", "timeline", "maths"):
        go("get", f"/orders/{oid}/{p}")
    snaps["GET /orders@track_record"] = go("get", "/orders")
    go("get", f"/factories?order_id={oid}")
    go("get", "/factories/F0882/profile")
    go("get", f"/factory/F1558/inbox?order_id={oid}")
    go("get", f"/factory/F1558/update-form?order_id={oid}")   # D46: the daily-update form's defaults
    go("get", "/factory/F1558/record")
    snaps["_source"] = ("API responses on the demo path (tools/export_api_fixtures.py, offline cache); the order id is "
                        "replaced by {id} in the keys")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(snaps, indent=1, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")
    print("wrote", OUT, len(snaps), "responses")


if __name__ == "__main__":
    main()
