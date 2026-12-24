# Presenting from a Linux laptop

Do steps 1 to 4 **before 26 December, with a network**. On the day only step 5 is needed, and it works with the network off.

Needs: 64-bit Linux (Intel or AMD), about 3 GB of free disk space, a browser, and Python 3.11, 3.12 or 3.13. Node.js is optional: the set-up fetches its own copy if there is none.

## 1. Install the basics (once)

Ubuntu 24.04, Debian 12 or later:

```bash
sudo apt update
sudo apt install -y git python3 python3-venv
```

Fedora:

```bash
sudo dnf install -y git python3.12
```

Ubuntu 22.04 and other systems with an older Python (this gets Python 3.11 without touching the system's own):

```bash
sudo apt install -y git curl
curl -LsSf https://astral.sh/uv/install.sh | sh
```

Then open a new terminal.

## 2. Get Bunon

```bash
cd ~
git clone https://github.com/Augrajit/Bunon.git
cd Bunon
```

No `.env` file and no API key are needed. Do not copy `.env`, `.venv`, `frontend/node_modules` or `data/Documents` from the Windows computer.

## 3. Set up (once)

```bash
./setup_linux.sh
```

It creates `.venv`, installs the pinned packages, checks that the solver runs, builds the front end, prepares the demo and checks its numbers. It ends with:

```
OK   Bunon's chance: 92.1%
OK   Basic plan's chance: 90.0%
OK   Expected loss at 1,600, do nothing: 714,469
OK   Expected loss at 1,600, the move: 228,192

Ready. Start Bunon with:  ./run_local.sh
```

If a line says `DIFF`, do not present from that laptop until the reason is known. If the script stops, fix what the message says and run it again: it keeps what is already done.

## 4. Rehearse with the network off

Turn Wi-Fi off, then:

```bash
./run_local.sh
```

The browser opens at **http://127.0.0.1:8080**. In a second terminal, check the running app:

```bash
cd ~/Bunon
.venv/bin/python tools/check_demo_numbers.py http://127.0.0.1:8080
```

Then click through once: **Enter as the exporter**, **Jump to day 12**, switch **Acting as** to **Floor representative**, post a count of 1,600, switch to **Merchandiser**, choose the move, and try **বাংলা** on the Factory page.

## 5. On the day

```bash
cd ~/Bunon
./run_local.sh
```

Keep that terminal open. **Ctrl+C** stops Bunon. Press **Reset demo** in the app for a clean start.

Do not run `git pull` on the day.

## If something goes wrong

| What you see | What to do |
|---|---|
| `Permission denied` | `chmod +x setup_linux.sh run_local.sh` |
| `port 8080 is already in use` | `BUNON_PORT=9000 ./run_local.sh`, then open http://127.0.0.1:9000 |
| The browser does not open | Open http://127.0.0.1:8080 by hand |
| `.venv exists but is not a Linux one` | `rm -rf .venv`, then `./setup_linux.sh` (with a network) |
| Front end missing or odd | `./run_local.sh rebuild` (with a network) |
| Bunon will not start at all | With a network: https://bunon.onrender.com. Older backup: https://buunon.streamlit.app |

## What git does not hold

Everything the demo **reads** is in git: the factory data (`data/processed/bunon.db`), the demo documents and messages (`data/demo/`), the calibration and all 252 cached AI answers (`data/llm_cache/`).

These are **built** on the laptop by `setup_linux.sh`:

| Not in git | What it is |
|---|---|
| `.venv/` | Python packages, and Node.js if the laptop had none |
| `frontend/node_modules/` | the front end's packages, needed only to build it |
| `frontend/dist/` | the built front end |
| `data/engine_snapshot.pkl` | the demo's results, computed once so that clicks are quick |
| `data/runtime/` | orders made while the app runs |

These stay out of git on purpose, and the demo does not need them: `.env` (keys), `data/Documents/`, `data/raw/`, `data/private/`, `data/image/`, and the demo video's sound and picture files in `Video/`. **If you play the video in the presentation, copy it to the laptop yourself.**

## What was tested (24 December 2026)

On a clean Ubuntu 24.04 (Intel/AMD, Python 3.12) inside WSL, from a fresh clone, with no `.env`:

- `setup_linux.sh` from start to finish, including its message when `python3-venv` is missing. The Python packages came from a folder downloaded beforehand and checked against PyPI's checksums, because the connection was slow.
- `run_local.sh` with every network connection removed: 92.1%, 90.0%, 714,469 and 228,192 all match.
- A `.env` with a hosted database address and live AI switched on: both are ignored.
- The demo path in a real browser (Chromium on Windows) against the app running on Linux.

**Not tested:** a physical laptop, opening the browser by itself on a Linux desktop, Fedora, the `uv` route with Python 3.11, and ARM laptops. The rehearsal in step 4 covers the first two.

The set-up downloads about 250 MB. It takes a few minutes on a good connection and can take over an hour on a slow one, so do not leave it to the last day.
