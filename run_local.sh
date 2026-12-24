#!/usr/bin/env bash
# Run Bunon locally as one service (the API and the built front end) and open it in the browser. The Linux twin of
# run_local.bat. Run ./setup_linux.sh once first; after that this needs no network.
#   ./run_local.sh             build what is missing, start the server, open http://127.0.0.1:8080
#   ./run_local.sh rebuild     rebuild the front end first (after changing frontend/; needs Node.js and the network)
#   BUNON_PORT=9000 ./run_local.sh        use another port
#   BUNON_NO_BROWSER=1 ./run_local.sh     do not open the browser
# Storage is always local SQLite here (data/runtime), even if .env holds a DATABASE_URL. No .env is needed: the AI's
# answers come from the committed cache (BUNON_LLM_MODE=offline).
# Stop the server with Ctrl+C. Details: LINUX_SETUP.md.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
unset PYTHONPATH      # other software (ROS, for example) puts its own Python packages here; Bunon uses only its .venv
export BUNON_STORAGE=local
export BUNON_LLM_MODE="${BUNON_LLM_MODE:-offline}"
PORT="${BUNON_PORT:-8080}"
URL="http://127.0.0.1:$PORT"
PY=.venv/bin/python

fail() { printf '\nrun_local.sh stopped: %s\n' "$1" >&2; exit 1; }

# 1. The Python environment
[ -x "$PY" ] || fail "no .venv for Linux found. Run ./setup_linux.sh once (it needs the network)."
"$PY" -c "import fastapi, uvicorn, httpx, pulp" 2>/dev/null || fail "Python packages are missing. Run ./setup_linux.sh again."

# 2. The front end (built once; "rebuild" forces it)
if [ "${1:-}" = "rebuild" ] || [ ! -f frontend/dist/index.html ]; then
  ./setup_linux.sh frontend || fail "the front end could not be built."
fi

# 3. The demo snapshot (built only if missing or from other code; a minute or two)
"$PY" -m api.snapshot --if-stale data/engine_snapshot.pkl || fail "the demo snapshot could not be built."
export BUNON_ENGINE_SNAPSHOT="$PWD/data/engine_snapshot.pkl"

# 4. The server, and the browser once it answers
"$PY" - "$PORT" <<'PYEOF' || fail "port $PORT is already in use. Close what uses it, or run: BUNON_PORT=9000 ./run_local.sh"
import socket, sys
with socket.socket() as s:
    s.settimeout(1)
    sys.exit(s.connect_ex(("127.0.0.1", int(sys.argv[1]))) == 0)
PYEOF
if [ "${BUNON_NO_BROWSER:-}" != "1" ]; then
  "$PY" tools/open_when_ready.py "$URL" >/dev/null 2>&1 &
fi
"$PY" tools/warm_ask.py "http://127.0.0.1:$PORT" &      # the first Ask Bunon example, once, so it answers at once
printf '\nBunon is starting at %s   (Ctrl+C to stop)\n\n' "$URL"
exec "$PY" -m uvicorn api.serve:app --host 127.0.0.1 --port "$PORT"
