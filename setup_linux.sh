#!/usr/bin/env bash
# One-time set-up on a Linux laptop (needs the network). Afterwards ./run_local.sh works with the network off.
#   ./setup_linux.sh             everything: Python, packages, solver, front end, demo snapshot, number check
#   ./setup_linux.sh frontend    rebuild the front end only
# Safe to run again: it keeps what is already there. It never uses sudo and installs nothing outside this folder.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
unset PYTHONPATH      # other software (ROS, for example) puts its own Python packages here; Bunon uses only its .venv
export BUNON_STORAGE=local BUNON_LLM_MODE=offline
PY=.venv/bin/python
NODE_VERSION=v22.24.0          # used only if the laptop has no suitable Node.js; unpacked into .venv/node
NODE_SHA_x64=d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2
NODE_SHA_arm64=2c80687029b236cb3db838be270e061391b6cee0bf32ac9aa303a3f15c405152

step() { printf '\n== %s\n' "$1"; }
fail() { printf '\nsetup_linux.sh stopped: %s\n' "$1" >&2; exit 1; }

good_python() { "$1" -c 'import sys; sys.exit(not (3, 11) <= sys.version_info[:2] <= (3, 13))' 2>/dev/null; }

make_venv() {
  if [ -d .venv ] && [ ! -x "$PY" ]; then
    fail ".venv exists but is not a Linux one (copied from Windows?). Move or delete the .venv folder, then run this again."
  fi
  if [ ! -x "$PY" ]; then
    local found="" p
    for p in python3.11 python3.12 python3.13 python3; do      # 3.11 first: the version the project uses
      if command -v "$p" >/dev/null && good_python "$p" && "$p" -c 'import venv, ensurepip' 2>/dev/null; then found="$p"; break; fi
    done
    if [ -n "$found" ]; then
      echo "Using $("$found" --version) ($(command -v "$found"))"
      "$found" -m venv .venv
    elif command -v uv >/dev/null; then
      echo "Using uv to get Python 3.11"
      uv venv --seed --python 3.11 .venv
    else
      fail "Python 3.11, 3.12 or 3.13 with its venv module is needed ($(python3 --version 2>/dev/null || echo 'no python3') found). Then run this again.
  Ubuntu 24.04 / Debian 12 or later:  sudo apt install python3-venv
  Fedora:                             sudo dnf install python3.12
  Older systems (no sudo needed):     curl -LsSf https://astral.sh/uv/install.sh | sh     then open a new terminal"
    fi
  fi
  good_python "$PY" || fail ".venv has $("$PY" --version); Python 3.11 to 3.13 is needed. Delete .venv and run this again."
  echo "Python in .venv: $("$PY" --version)"
}

node_ok() { command -v node >/dev/null && command -v npm >/dev/null &&
  node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit((a===20&&b>=19)||(a===22&&b>=13)||a>=24?0:1)' 2>/dev/null; }

get_node() {
  if [ -x .venv/node/bin/node ]; then export PATH="$PWD/.venv/node/bin:$PATH"; fi
  if node_ok; then echo "Node.js $(node --version)"; return; fi
  local arch sha name tmp
  case "$(uname -m)" in
    x86_64) arch=x64; sha=$NODE_SHA_x64 ;;
    aarch64|arm64) arch=arm64; sha=$NODE_SHA_arm64 ;;
    *) fail "no Node.js 22 found, and none can be downloaded for $(uname -m). Install Node.js 22 and run this again." ;;
  esac
  name="node-$NODE_VERSION-linux-$arch"
  echo "No suitable Node.js found: downloading $name from nodejs.org into .venv/node"
  tmp="$(mktemp -d)"
  "$PY" - "https://nodejs.org/dist/$NODE_VERSION/$name.tar.xz" "$sha" "$tmp" <<'PYEOF' || fail "the Node.js download failed its check or the network is off."
import hashlib, sys, tarfile, urllib.request
url, sha, out = sys.argv[1:]
data = urllib.request.urlopen(url, timeout=120).read()
if hashlib.sha256(data).hexdigest() != sha:
    sys.exit("checksum differs")
open(out + "/node.tar.xz", "wb").write(data)
with tarfile.open(out + "/node.tar.xz") as t:
    t.extractall(out, filter="tar")
PYEOF
  rm -rf .venv/node && mv "$tmp/$name" .venv/node && rm -rf "$tmp"
  export PATH="$PWD/.venv/node/bin:$PATH"
  echo "Node.js $(node --version)"
}

build_frontend() {
  get_node
  npm --prefix frontend ci --no-audit --no-fund
  npm --prefix frontend run build
  [ -f frontend/dist/index.html ] || fail "the front end build made no frontend/dist/index.html."
}

[ "$(uname -s)" = "Linux" ] || fail "this script is for Linux. On Windows use run_local.bat."

if [ "${1:-}" = "frontend" ]; then
  [ -x "$PY" ] || fail "no .venv yet. Run ./setup_linux.sh without \"frontend\" first."
  step "Front end"; build_frontend; exit 0
fi

step "1/6 Python"; make_venv

step "2/6 Python packages (pinned: requirements-api.txt, requirements.txt, constraints-linux.txt)"
"$PY" -m pip install -q --disable-pip-version-check -r requirements-api.txt -c constraints-linux.txt
"$PY" -m pip check

step "3/6 The solver (CBC, comes with PuLP)"
"$PY" - <<'PYEOF' || fail "the CBC solver does not run on this machine. The error is above."
import pulp
m = pulp.LpProblem("check", pulp.LpMaximize)
x = pulp.LpVariable("x", 0, 10, cat="Integer")
m += x
m += 3 * x <= 20
m.solve(pulp.PULP_CBC_CMD(msg=0))
assert pulp.LpStatus[m.status] == "Optimal" and x.value() == 6, (pulp.LpStatus[m.status], x.value())
print("The solver runs and gives the right answer.")
PYEOF

step "4/6 Front end"
if [ -f frontend/dist/index.html ]; then echo "Already built (./setup_linux.sh frontend rebuilds it)"; else build_frontend; fi

step "5/6 Demo snapshot (a minute or two the first time)"
"$PY" -m api.snapshot --if-stale data/engine_snapshot.pkl

step "6/6 The demo numbers"
"$PY" tools/check_demo_numbers.py || fail "the numbers differ from the published ones. Do not present from this laptop before asking why."

printf '\nReady. Start Bunon with:  ./run_local.sh\n'
