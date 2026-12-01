"""Open the browser at the local app once the server answers /api/health (used by run_local.bat).

    python tools/open_when_ready.py http://localhost:8080
"""
from __future__ import annotations

import sys
import time
import urllib.request
import webbrowser

url = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080"
deadline = time.time() + 180
while time.time() < deadline:
    try:
        with urllib.request.urlopen(url + "/api/health", timeout=3) as r:
            if r.status == 200:
                webbrowser.open(url)
                sys.exit(0)
    except OSError:
        pass
    time.sleep(1)
print(f"The server did not answer within 3 minutes; open {url} by hand.", file=sys.stderr)
