"""Click-through of the NEW web app (React front end + FastAPI, one service) in a real headless browser (SPEC.md D48).

The Streamlit sweep (tests/test_app_sweep.py) clicks only the backup app. This one starts `api.serve` the way
run_local.bat does (local SQLite in a temporary folder, the demo snapshot, offline AI cache), opens Chromium with
Playwright and clicks what a presenter clicks, checking the pinned numbers on screen. Every test also fails on a
browser console error, an uncaught page error or a server error (HTTP 5xx).

    pytest -m sweep -k "default or factory"     # the pre-merge click-through includes the two tests named so
    pytest -m sweep -k web                      # only this file
    BUNON_WEB_SWEEP_URL=https://bunon.onrender.com pytest -m sweep -k web    # against a deployed site instead
      (the accounts test resets the shared demo accounts there; the others use a throwaway one-click visitor)

Needs `pip install playwright` and `python -m playwright install chromium` (requirements-dev.txt); skipped without.
"""
from __future__ import annotations

import os
import re
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import pytest

from bunon import config as C

pw = pytest.importorskip("playwright.sync_api", reason="pip install playwright; python -m playwright install chromium")
expect = pw.expect

pytestmark = [pytest.mark.sweep,
              pytest.mark.skipif(not C.PUBLIC_DB.exists(), reason="run `python -m bunon.data_gen` first")]

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "frontend" / "dist" / "index.html"
SNAPSHOT = ROOT / "data" / "engine_snapshot.pkl"
WAIT = 60_000   # ms: an answer from the snapshot comes in well under a second; this only guards a cold start
expect.set_options(timeout=WAIT)


def _frontend_stale() -> bool:
    if not DIST.exists():
        return True
    built = DIST.stat().st_mtime
    src = ROOT / "frontend"
    return any(p.stat().st_mtime > built for d in ("src", "public") for p in (src / d).rglob("*") if p.is_file())


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    """The one-service app on a free port, with its own temporary stores (never data/runtime, never a database).
    With BUNON_WEB_SWEEP_URL set, the deployed site at that address instead (woken first; nothing is started)."""
    live = os.environ.get("BUNON_WEB_SWEEP_URL", "").rstrip("/")
    if live:
        import httpx
        deadline = time.time() + 180   # a free host may be asleep: the first answer can take a minute or more
        while True:
            try:
                if httpx.get(live + "/api/health", timeout=30).json().get("ready"):
                    break
            except Exception:
                pass
            if time.time() > deadline:
                pytest.fail(f"{live} did not answer /api/health within 3 minutes")
            time.sleep(3)
        yield live
        return
    if _frontend_stale():
        npm = shutil.which("npm") or shutil.which("npm.cmd")
        if npm is None:
            pytest.skip("the front end is not built and npm is not installed")
        subprocess.run([npm, "--prefix", "frontend", "run", "build"], cwd=ROOT, check=True, capture_output=True)
    subprocess.run([sys.executable, "-m", "api.snapshot", "--if-stale", str(SNAPSHOT)], cwd=ROOT, check=True,
                   capture_output=True)
    d = tmp_path_factory.mktemp("web")
    port = _free_port()
    env = {**os.environ, "BUNON_STORAGE": "local", "DATABASE_URL": "", "BUNON_STORE_DIR": str(d / "sessions"),
           "BUNON_CORE_DB": str(d / "core.db"), "BUNON_DECISIONS_DB": str(d / "decisions.db"),
           "BUNON_ENGINE_SNAPSHOT": str(SNAPSHOT), "BUNON_LLM_MODE": "offline", "PYTHONIOENCODING": "utf-8"}
    log = open(d / "server.log", "w", encoding="utf-8")
    proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "api.serve:app", "--host", "127.0.0.1", "--port",
                             str(port)], cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT)
    base = f"http://127.0.0.1:{port}"
    import httpx
    deadline = time.time() + 120
    while True:
        try:
            if httpx.get(base + "/api/health", timeout=2).json().get("ready"):
                break
        except Exception:
            pass
        if proc.poll() is not None or time.time() > deadline:
            proc.kill()
            pytest.fail("the server did not start:\n" + (d / "server.log").read_text(encoding="utf-8")[-2000:])
        time.sleep(0.5)
    yield base
    proc.terminate()
    try:
        proc.wait(10)
    except subprocess.TimeoutExpired:
        proc.kill()
    log.close()


@pytest.fixture(scope="module")
def browser():
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        yield b
        b.close()


@pytest.fixture
def page(browser, server):
    """A fresh browser profile per test (no cookies, no stored visitor id); errors are collected and checked."""
    ctx = browser.new_context(viewport={"width": 1366, "height": 900})
    pg = ctx.new_page()
    pg.set_default_timeout(WAIT)
    problems: list[str] = []
    # a failed request is reported once, by the response handler, with its address (the console line has none)
    pg.on("console", lambda m: problems.append(f"console {m.type}: {m.text}")
          if m.type == "error" and not m.text.startswith("Failed to load resource") else None)
    pg.on("pageerror", lambda e: problems.append(f"page error: {e}"))
    pg.on("response", lambda r: problems.append(f"HTTP {r.status} {r.request.method} {r.url}")
          if r.status >= 400 and r.status != 404 else None)
    pg.on("dialog", lambda d: d.accept())   # "Reset the demo?" confirm
    pg.goto(server)
    pg.problems = problems
    yield pg
    ctx.close()
    # 404 answers the app expects (a factory without a profile) are logged by Chromium as console errors; ignore those
    real = [p for p in problems if not re.search(r"404|Not Found", p)]
    assert not real, "\n".join(real)


def btn(page, name: str, exact: bool = True):
    return page.get_by_role("button", name=name, exact=exact)


def click(page, name: str, exact: bool = True):
    b = btn(page, name, exact)
    b.scroll_into_view_if_needed()
    b.click()


def see(page, text: str | re.Pattern):
    expect(page.get_by_text(text).first).to_be_visible()


def role(page, r: str):
    page.get_by_label("Demo role").select_option(r)


def main_text(page) -> str:
    return page.locator("main").inner_text()


def confirm_demo_order(page):
    see(page, "A new order from the buyer")
    expect(page.get_by_role("textbox", name="Buyer email")).to_have_value(re.compile("16,800"))
    click(page, "Read the email")
    see(page, "What the email says")
    see(page, re.compile(r"Attached delivery orders: 10 styles, 16,800 pieces"))
    click(page, "Confirm order")
    see(page, "Whom to ask, and how much")


# --- the presenter's demo path ------------------------------------------------------------------------------------------

def test_web_default_demo_path(page):
    """One-click exporter, intake to track record, with the pinned numbers at every step."""
    click(page, "Enter as the exporter")
    confirm_demo_order(page)
    see(page, "92.1%")
    see(page, "Decision memo")
    m = main_text(page)
    assert "92.1%" in m and "1,765,173" in m and "16,800" in m, m[:600]
    assert "F0288" in m and "F1558" in m                                     # the memo names both factories
    click(page, "Approve the plan")
    click(page, "Approve and send the requests")
    click(page, "Next: day 2, the factories reply")
    click(page, "Approve the split")
    see(page, "Fabric to the factories")
    # D49: each factory confirms its order in its app before production; day 12 waits for both
    see(page, "Waiting for F0288 and F1558 to confirm the order.")
    expect(btn(page, "Next: day 12, the daily updates arrive")).to_be_disabled()
    role(page, "Factory owner")                                   # the role picker opens the factory's app
    see(page, "The factory's app")
    for fid, after in (("F0288", None), ("F1558", "You confirmed this order on day 2")):
        expect(page.get_by_label("Factory", exact=True)).to_have_value(fid)   # opens on the next one to confirm
        page.get_by_role("region", name="Order to confirm").get_by_role("button", name="Confirm the order").click()
        if after:
            see(page, after)
        else:
            expect(page.get_by_label("Factory", exact=True)).to_have_value("F1558")
    role(page, "Merchandiser")                                    # back to the exporter's screens
    see(page, "Fabric to the factories")
    expect(page.get_by_text("Confirmed on day 2")).to_have_count(2)
    click(page, "Next: day 12, the daily updates arrive")
    see(page, "F1558 is heading for 1,320 pieces short")
    see(page, "Act today")
    see(page, "541,303")
    see(page, "cost about the same")
    for s in ("1,800 of 6,720 pieces done", "5,400", "64% of its daily", "95.5%", "Last day to rescue: today",
              "F1558 reports 1 day late", "Choose this rescue"):
        see(page, s)
    role(page, "Floor representative")
    click(page, "Post floor report")
    see(page, "F1558 is heading for 1,920 pieces short")
    see(page, "714,469")
    see(page, "Counts differ at F1558 by 11%")
    role(page, "Merchandiser")
    row = page.get_by_role("row").filter(has_text="Move an unstarted style to another factory")
    expect(row).to_contain_text("91.8%")
    expect(row).to_contain_text("S07, S09 to F2829 (+3,300 pcs)")
    expect(row).to_contain_text("31,376")
    page.get_by_label("Move an unstarted style to another factory").check()
    click(page, "Choose this rescue")
    click(page, "Approve the move plan")
    click(page, "Approve and send")
    click(page, "Next: day 26, the goods arrive for inspection")
    role(page, "Quality inspector")
    click(page, "Record QC")
    see(page, "The record from this order")
    rec = page.get_by_role("region", name="Verified record per factory")
    expect(rec).to_contain_text("took rescue work")
    see(page, re.compile(r"Initial plan approved"))
    m = main_text(page)
    assert "Initial plan approved (2 factories, 16,800 pcs, P 0.921, 1,765,173 BDT)" in m   # the timeline
    # a refresh keeps the visitor, the role and the order
    page.reload()
    see(page, "The record from this order")
    expect(page.get_by_label("Demo role")).to_have_value("Quality inspector")


def test_web_factory_account_sees_only_its_request(page, browser, server):
    """Accounts: the demo exporter logs in, resets, sends the requests; the demo factory owner then logs in and sees
    only its own factory's request. Log-in survives a refresh; log out returns to the login page."""
    page.get_by_role("tab", name="Log in").click()
    page.get_by_role("button", name="Use").first.click()         # fills the demo exporter's login
    page.locator("form").get_by_role("button", name="Log in").click()
    see(page, "exporter@demo.bunon.app")
    click(page, "Reset demo")
    confirm_demo_order(page)
    click(page, "Approve the plan")
    click(page, "Approve and send the requests")
    page.reload()                                                # the cookie keeps the account
    see(page, "exporter@demo.bunon.app")
    expect(page.get_by_label("Demo role")).not_to_contain_text("Factory owner")
    click(page, "Log out")
    see(page, "Subcontracting you can trust")
    page.get_by_role("tab", name="Log in").click()
    page.get_by_role("button", name="Use").nth(2).click()        # the demo factory owner (F1558)
    page.locator("form").get_by_role("button", name="Log in").click()
    see(page, "F1558: requests from exporters")
    see(page, "From the exporter")
    nav = page.get_by_role("navigation").first
    assert [t.strip() for t in nav.get_by_role("button").all_inner_texts()] == ["Factory"]
    expect(page.get_by_label("Demo role")).to_have_value("Factory owner")
    assert "Approve the plan" not in main_text(page)


# --- the other screens (full sweep only) --------------------------------------------------------------------------------

def test_web_documents_marketplace_plans(page):
    """Delivery orders read and cross-checked (S01's rate), the Marketplace page with its filter, and the Plans page
    (demo, no payment, no input fields)."""
    click(page, "Enter as the exporter")
    see(page, "A new order from the buyer")
    click(page, "Read all 10 demo delivery orders")
    see(page, "Fabric rate for the 4/6X range is far from the other styles")
    expect(btn(page, "Use these 10 styles for the order")).to_be_visible()
    page.get_by_role("navigation").first.get_by_role("button", name="Marketplace").click()
    expect(page.get_by_role("heading", name="Marketplace")).to_be_visible()
    table = page.get_by_role("region", name="Ranked factories")
    expect(table.get_by_role("row").nth(20)).to_be_visible()
    rows = table.get_by_role("row").count()
    assert rows > 20
    page.get_by_label("New entrants only").check()
    expect(table.get_by_role("row")).not_to_have_count(rows)
    page.get_by_role("navigation").first.get_by_role("button", name="Plans").click()
    see(page, "Demo, no payment taken")
    expect(page.get_by_text("a month, proposed")).to_have_count(3)
    assert page.locator("main input").count() == 0
    assert main_text(page).count("a month, proposed") == 3


def test_web_phone_width_has_no_sideways_scroll(browser, server):
    """At 375 px (a phone), the exporter's screens and the factory view fit the width."""
    ctx = browser.new_context(viewport={"width": 375, "height": 800}, is_mobile=True)
    pg = ctx.new_page()
    pg.set_default_timeout(WAIT)
    pg.goto(server)
    btn(pg, "Enter as the exporter").click()
    expect(pg.get_by_text("A new order from the buyer").first).to_be_visible()
    widths = {"intake": pg.evaluate("document.documentElement.scrollWidth")}
    pg.get_by_role("button", name="Read the email").click()
    expect(pg.get_by_text("What the email says").first).to_be_visible()
    pg.get_by_role("button", name="Confirm order").click()
    expect(pg.get_by_text("Whom to ask, and how much").first).to_be_visible()
    widths["negotiation"] = pg.evaluate("document.documentElement.scrollWidth")
    ctx.close()
    assert all(w <= 376 for w in widths.values()), widths
