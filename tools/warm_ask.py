"""Ask the first Ask Bunon example once when the server starts, so it answers at once in the demo (used by run_local.bat and
run_local.sh). It uses a visitor's own workspace, so no other order is touched, and the cached answer, so no network.

    python tools/warm_ask.py http://127.0.0.1:8080
"""
from __future__ import annotations

import json
import sys
import time
import urllib.request

EXAMPLE = "If the Ashulia stoppage turns severe, what happens to our plan, and what should we do?"   # api.main.WHATIF_EXAMPLES[0]


def main(url: str, limit_s: float = 600) -> int:
    end, head = time.time() + limit_s, {"Content-Type": "application/json", "X-Bunon-Role": "Merchandiser"}

    def call(method: str, path: str, body: dict | None = None) -> dict:
        while True:
            req = urllib.request.Request(url + "/api" + path, method=method, headers=head,
                                         data=None if body is None else json.dumps(body).encode())
            with urllib.request.urlopen(req, timeout=120) as r:
                if r.status != 202 or time.time() > end:      # 202: still computing
                    return json.load(r)
            time.sleep(1)

    while time.time() < end:
        try:
            if call("GET", "/health")["ready"]:
                break
        except OSError:
            pass
        time.sleep(0.5)
    try:
        head["X-Bunon-Session"] = call("POST", "/session")["session_id"]
        oid = call("POST", "/demo/jump")["order_id"]
        job = call("POST", f"/orders/{oid}/ask", {"question": EXAMPLE})
        while job["status"] in ("running", "timeout") and time.time() < end:
            time.sleep(0.5)
            job = call("GET", f"/orders/{oid}/ask/{job['job_id']}")
        t = time.time()
        job = call("POST", f"/orders/{oid}/ask", {"question": EXAMPLE})
        if job["status"] != "done" or job["answer"]["source"] == "unavailable":
            raise ValueError("no answer")
        print(f"Ask Bunon: the first example is ready ({time.time() - t:.1f} s)", flush=True)
        return 0
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"Ask Bunon: the first example could not be prepared ({type(e).__name__}: {e}). The app still works.",
              file=sys.stderr, flush=True)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://127.0.0.1:8080"))
