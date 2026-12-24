"""Record the demo video from the running app: one clip per segment, each fitted to its voiceover, joined after the opener.

    1. start the app on port 8093 with local storage (BUNON_STORAGE=local)
    2. python video/voice.py                         # seg1.mp3 ... seg8.mp3 and the word times (edge-tts)
    3. python video/make_video.py record [inspector_url]   # raw clips, one browser context each (Playwright record_video)
    4. python video/make_video.py join               # video/bunon_demo.mp4

Every screen is the real app (or the real MCP Inspector) answering live; nothing is drawn on it but a visible mouse
pointer and a page zoom, so the text is readable at 1080p. Steps the voiceover does not cover run off camera.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
RAW = HERE / "frames"          # raw recordings and marks (ignored by git)
APP = "http://127.0.0.1:8093"
SIZE = {"width": 1920, "height": 1080}
ZOOM = 1.3
TAIL = 0.7                     # seconds of quiet after each voiceover
OPENER_S = 20.0
OPENER_VOICE_AT = 0.3


def voice_file(k) -> Path:
    """A person's own recording (my_voice.py writes my<k>.wav) if there is one, else the AI voice."""
    own = HERE / f"my{k}.wav"
    return own if own.exists() else HERE / f"seg{k}.mp3"


def said(k, word: str, nth: int = 1) -> float:
    """When segment k's voice says `word` (the nth time)."""
    words = json.loads((RAW / f"seg{k}_words.json").read_text(encoding="utf-8"))
    return [t for t, w in words if w.lower() == word.lower()][nth - 1]


# Segments recorded in parts, cut where the voice moves on
SPLIT5 = said(5, "On") - 0.4                                        # the replies, then day 12
SPLIT7B = (said("7b", "posts") + 0.1, said("7b", "builds") + 0.2)   # the request and reply, the update, the record

CURSOR = """
(() => {
  const setup = () => {
    document.documentElement.style.zoom = '%s';
    const c = document.createElement('div');
    c.style.cssText = 'position:fixed;left:0;top:0;width:34px;height:34px;z-index:2147483647;pointer-events:none;zoom:%s';
    c.innerHTML = '<svg width="34" height="34" viewBox="0 0 24 24"><path d="M4 2l14 11h-6.5l3.8 7.4-2.9 1.4-3.7-7.5L4 18.5z" fill="#111" stroke="#fff" stroke-width="1.5"/></svg>';
    const r = document.createElement('div');
    r.style.cssText = 'position:fixed;width:44px;height:44px;border-radius:50%%;border:4px solid #c2410c;z-index:2147483646;pointer-events:none;opacity:0;zoom:%s';
    document.documentElement.append(c, r);
    addEventListener('mousemove', e => { c.style.transform = `translate(${e.clientX - 5}px,${e.clientY - 3}px)`; }, true);
    addEventListener('mousedown', e => { r.style.left = e.clientX - 26 + 'px'; r.style.top = e.clientY - 26 + 'px';
      r.animate([{opacity: 1, transform: 'scale(.4)'}, {opacity: 0, transform: 'scale(1.3)'}], 550); }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();
"""
SCROLL = """([y, ms]) => new Promise(done => { const a = scrollY, t0 = performance.now();
  const max = document.documentElement.scrollHeight - innerHeight; y = Math.max(0, Math.min(y, max));
  const f = t => { const k = Math.min(1, (t - t0) / ms), e = k < .5 ? 2*k*k : 1 - (2 - 2*k)**2 / 2;
    scrollTo(0, a + (y - a) * e); k < 1 ? requestAnimationFrame(f) : done(); }; requestAnimationFrame(f); })"""


def ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def run(*args) -> None:
    subprocess.run([ffmpeg(), "-v", "error", "-y", *map(str, args)], check=True)


def seconds(path: Path) -> float:
    """Duration of a media file, decoded (works for webm, which has no duration in its header here)."""
    out = subprocess.run([ffmpeg(), "-i", str(path), "-f", "null", "-"], capture_output=True, text=True).stderr
    h, m, s = out.rsplit("time=", 1)[1].split()[0].split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


class Clip:
    """One segment: its own browser context and recording. Off-camera steps come before go(); cues follow the voice."""

    def __init__(self, browser, k: int, state, url: str = APP, zoom: float = ZOOM, part: str = "", frm: float = 0.0,
                 to: float | None = None):
        """`part`, `frm`, `to`: a segment recorded in two parts; this one covers the voiceover from `frm` to `to` s."""
        self.k, self.name, self.frm = k, f"seg{k}{part}", frm
        self.words = json.loads((RAW / f"seg{k}_words.json").read_text(encoding="utf-8"))
        self.length = to or seconds(voice_file(k)) + TAIL
        self.ctx = browser.new_context(viewport=SIZE, record_video_dir=str(RAW / "raw"), record_video_size=SIZE,
                                       storage_state=state, color_scheme="light")
        self.ctx.add_init_script(CURSOR % (zoom, 1 / zoom, 1 / zoom))
        self.pg = self.ctx.new_page()
        self.t_page = time.perf_counter()
        self.pg.set_default_timeout(40_000)
        self.pg.on("dialog", lambda d: d.accept())
        self.pg.goto(url)
        self.pos = (1100, 600)
        self.t0 = None

    # on camera
    def go(self):
        self.pg.mouse.move(*self.pos)
        self.pg.wait_for_timeout(250)
        self.t0 = time.perf_counter() - self.frm

    def cue(self, word: str, nth: int = 1, lead: float = 0.0):
        """Wait until the voice says `word` (the nth time), minus `lead` seconds."""
        hits = [t for t, w in self.words if w.lower().strip(".,") == word.lower()]
        self.until(hits[nth - 1] - lead)

    def until(self, t: float):
        left = t - (time.perf_counter() - self.t0)
        if left > 0.02:
            time.sleep(left) if left < 0.05 else self.pg.wait_for_timeout(left * 1000)
        elif left < -0.6:
            print(f"  seg {self.k}: {-left:.1f} s behind at {t:.1f} s")

    def at(self, loc, dx: float = 0.5, dy: float = 0.5):
        b = loc.bounding_box()
        return b["x"] + b["width"] * dx, b["y"] + b["height"] * dy

    def hover(self, loc, dx: float = 0.5, dy: float = 0.5, steps: int = 28):
        x, y = self.at(loc, dx, dy)
        self.pg.mouse.move(x, y, steps=steps)
        self.pos = (x, y)

    def click(self, loc):
        self.hover(loc)
        self.pg.mouse.down()
        self.pg.mouse.up()

    def scroll(self, loc, top: float = 200, ms: int = 800):
        """Scroll slowly until `loc` sits `top` pixels from the top of the window."""
        y = self.pg.evaluate("scrollY") + loc.bounding_box()["y"] - top
        self.pg.evaluate(SCROLL, [y, ms])

    def scroll_to(self, y: float, ms: int = 800):
        self.pg.evaluate(SCROLL, [y, ms])

    # helpers on the page
    def b(self, name: str):
        return self.pg.get_by_role("button", name=name, exact=True)

    def text(self, t: str):
        return self.pg.get_by_text(t).first

    def role(self, r: str):
        self.pg.get_by_label("Demo role").select_option(r)

    def card(self, title: str):
        return self.pg.locator(".card").filter(has=self.pg.get_by_role("heading", name=title)).first

    def end(self) -> dict:
        self.until(self.length + 0.3)
        marks = {"start": self.t0 + self.frm - self.t_page, "length": self.length - self.frm}
        state = self.ctx.storage_state()
        video = self.pg.video
        t_close = time.perf_counter() - self.t_page
        self.ctx.close()
        out = RAW / f"{self.name}.webm"
        shutil.move(video.path(), out)
        # The recording starts a little after new_page() and stops at close: line the marks up with its real length.
        marks["close"] = t_close
        marks["video"] = seconds(out)
        (RAW / f"{self.name}_marks.json").write_text(json.dumps(marks))
        print(f"{self.name} recorded", {a: round(v, 2) for a, v in marks.items()}, flush=True)
        return state


# --- the segments --------------------------------------------------------------------------------------------------------

def seg2(br, state):
    c = Clip(br, 2, state)
    enter = c.b("Enter as the exporter")
    enter.wait_for()
    c.pg.wait_for_timeout(900)
    c.pg.evaluate("scrollTo(0, 160)")
    c.go()
    c.hover(c.text("Subcontracting you can trust"), 0.6, 0.5)
    c.cue("subcontracting", lead=0.2)
    c.click(enter)
    c.text("A new order from the buyer").wait_for()
    c.pg.evaluate("scrollTo(0, 0)")
    c.cue("plans", lead=0.3)
    c.hover(c.text("A new order from the buyer"), 0.5, 0.6)
    c.cue("warns", lead=0.6)
    c.hover(c.b("Read the email"))
    return c.end()


def seg3(br, state):
    c = Clip(br, 3, state)
    read = c.b("Read all 10 demo delivery orders")
    read.wait_for()
    c.pg.wait_for_timeout(800)
    c.pg.evaluate("e => scrollTo(0, scrollY + e.getBoundingClientRect().y - 420)", read.element_handle())
    c.go()
    c.click(read)
    s01 = c.pg.locator("details.msg > summary").filter(has_text="S01").first
    s01.wait_for()
    c.cue("every", lead=0.5)
    c.click(s01)
    c.pg.wait_for_timeout(150)
    c.scroll(s01, 60, 600)
    q = c.pg.locator("details.msg[open] td .quote").first
    c.cue("match", lead=0.3)
    c.hover(q, 0.5, 0.5)
    c.cue("real", lead=0.2)
    flag = c.pg.locator(".msg.attention").filter(has_text="Fabric rate for the 4/6X range").first
    flag.wait_for()
    c.scroll(flag, 330, 1500)
    c.cue("one", lead=0.2)
    c.hover(flag.get_by_text("0.1 kg/dzn", exact=True), 0.5, 0.5)
    c.cue("normal", lead=0.4)
    c.hover(flag.get_by_text("1 kg/dzn", exact=True), 0.5, 0.5)
    return c.end()


def seg4(br, state):
    c = Clip(br, 4, state)
    c.b("Read the email").click()                                  # off camera: confirm the demo order
    c.text("What the email says").wait_for()
    c.b("Confirm order").click()
    c.text("Chance every style ships on time").wait_for()
    c.pg.locator(".memo, .brief").first.wait_for()
    c.b("Approve the plan").wait_for()
    c.pg.wait_for_timeout(1500)
    c.pg.evaluate("scrollTo(0, 0)")
    c.go()
    metric = c.pg.locator(".metric").first
    plan = c.card("The plan")
    c.scroll(metric, 150, 900)
    c.hover(plan.get_by_role("cell", name="F0288"), 0.5, 0.5)
    c.cue("per", lead=0.2)
    c.hover(plan.get_by_role("row").nth(1).locator("td").nth(2), 0.5, 0.5)
    c.cue("optimiser", lead=0.2)
    c.hover(plan.get_by_role("row").nth(2).locator("td").nth(2), 0.5, 0.5)
    c.cue("ships", lead=0.4)
    c.hover(metric.locator(".s"), 0.85, 0.5)
    c.cue("ninety", nth=1, lead=0.2)
    c.cue("raises", lead=0.5)
    c.hover(metric.locator(".v"), 0.3, 0.5)
    return c.end()


def seg5(br, state):
    c = Clip(br, 5, state, part="a", to=SPLIT5)
    pg = c.pg
    c.b("Approve the plan").click()                                # off camera: send the requests, day 2
    c.b("Approve and send the requests").click()
    c.b("Next: day 2, the factories reply").click()
    c.b("Approve the split").wait_for()
    replies = c.card("Day 2: replies and offers")
    replies.wait_for()
    pg.wait_for_timeout(1200)
    pg.evaluate("e => scrollTo(0, scrollY + e.getBoundingClientRect().y - 200)", replies.element_handle())
    c.go()
    c.hover(replies.locator("td.quote").nth(0), 0.4, 0.5)
    c.cue("reads", lead=0.3)
    c.hover(replies.locator("td.quote").nth(1), 0.4, 0.5)
    return c.end()


def seg5b(br, state):
    """Day 12, recorded apart: approving the split, the fabric and each factory's confirmation happen off camera."""
    c = Clip(br, 5, state, part="b", frm=SPLIT5)
    pg = c.pg
    c.b("Approve the split").click()
    c.text("Waiting for F0288 and F1558 to confirm the order.").wait_for()
    c.role("Factory owner")
    for fid in ("F0288", "F1558"):
        pg.wait_for_function("f => [...document.querySelectorAll('select')].some(s => s.value === f)", arg=fid)
        pg.get_by_role("region", name="Order to confirm").get_by_role("button", name="Confirm the order").click()
        pg.wait_for_timeout(700)
    c.role("Merchandiser")
    c.b("Next: day 12, the daily updates arrive").click()
    head = c.text("F1558 is at 64% of its daily target")
    head.wait_for()
    c.card("Rescue options").wait_for()
    pg.wait_for_timeout(1500)
    c.role("Floor representative")
    c.b("Post floor report").wait_for()
    pg.wait_for_timeout(800)
    pg.evaluate("scrollTo(0, 0)")
    c.go()
    c.cue("fifteen", lead=0.5)
    c.hover(head, 0.3, 0.6)
    c.cue("sixty-four", lead=0.5)
    c.hover(head, 0.42, 0.6)
    c.cue("The", nth=1, lead=0.1)
    post = c.b("Post floor report")
    c.scroll(c.card("Today's reports"), 60, 900)
    c.cue("representative", lead=0.3)
    c.hover(pg.get_by_label("Pieces counted"), 0.4, 0.5)
    c.cue("hundred", nth=1, lead=0.1)
    c.click(post)
    flag = c.text("Counts differ at F1558 by 11%")
    flag.wait_for()
    pg.wait_for_timeout(250)
    c.scroll(c.card("Today's reports"), 60, 400)
    c.cue("eighteen", lead=0.6)
    c.hover(c.card("Today's reports").locator("td .quote").first, 0.3, 0.5)
    c.cue("flags", lead=0.6)
    c.hover(flag, 0.6, 0.5)
    return c.end()


def seg6(br, state):
    c = Clip(br, 6, state)
    pg = c.pg
    c.text("F1558 is at 57% of its daily target").wait_for()
    c.role("Merchandiser")
    opts = c.card("Rescue options")
    c.b("Choose this rescue").wait_for()
    pg.wait_for_timeout(1800)
    pg.evaluate("scrollTo(0, 0)")
    c.go()
    lead = pg.locator("p.lead").first
    c.hover(lead, 0.45, 0.75, 20)
    c.cue("prices", lead=0.5)
    c.scroll(opts, 110, 800)
    move = pg.get_by_label("Move an unstarted style to another factory")
    row = pg.get_by_role("row").filter(has_text="Move an unstarted style to another factory")
    over = pg.get_by_role("row").filter(has_text="Overtime at the same factory")
    c.cue("Moving", lead=0.4)
    c.click(move)
    c.cue("twenty-eight", nth=1, lead=0.1)
    c.hover(row.locator("td").nth(6), 0.4, 0.4)                    # S07, S09 to F2829
    c.cue("lowest", lead=0.3)
    c.hover(row.locator("td").nth(5), 0.7, 0.4)                    # its total
    c.cue("against", lead=0.2)
    c.hover(over.locator("td").nth(5), 0.7, 0.6)                   # overtime's total
    c.cue("overtime", lead=0.2)
    c.click(c.b("Choose this rescue"))
    c.b("Approve the move plan").wait_for()
    c.click(c.b("Approve the move plan"))
    send = c.b("Approve and send")
    send.wait_for()
    c.scroll(c.card("Messages to approve"), 330, 500)
    c.cue("message", lead=0.0)
    c.hover(c.card("Messages to approve").locator("td.note").first, 0.4, 0.4, 16)
    c.cue("approves", lead=0.5)
    c.click(send)
    c.text("Sent in the app").wait_for()
    return c.end()


def seg7(br, state):
    c = Clip(br, 7, state)
    pg = c.pg
    c.b("Next: day 26, the goods arrive for inspection").click()   # off camera: the goods arrive
    c.role("Quality inspector")
    qc = c.b("Record QC")
    qc.wait_for()
    pg.wait_for_timeout(1500)
    pg.evaluate("scrollTo(0, 0)")
    c.go()
    c.click(qc)
    c.text("The record from this order").wait_for()
    mine = pg.locator(".msg.out").first                             # the exporter's own form, below the factories' ratings
    mine.wait_for()
    pg.wait_for_timeout(150)
    c.scroll(mine, 560, 700)
    c.cue("rated", lead=0.3)
    c.hover(mine, 0.3, 0.3, 18)
    c.cue("Factories", lead=0.1)
    c.scroll_to(0, 700)
    rec = c.card("Verified record per factory")
    c.hover(rec.locator("tbody tr").first.locator("td").nth(4), 0.4, 0.5)
    c.cue("payment", lead=0.5)
    c.hover(c.card("Payments").locator("tbody tr").first.locator("td").nth(2), 0.5, 0.5)
    c.cue("so", lead=0.4)
    c.click(pg.get_by_role("navigation").first.get_by_role("button", name="Marketplace"))
    pg.get_by_role("heading", name="Marketplace").wait_for()
    new = pg.get_by_label("New entrants only")
    new.wait_for()
    c.cue("work", lead=0.3)
    c.click(new)
    c.cue("evidence", lead=0.4)
    c.click(pg.locator("table button.link").first)                 # the new factory's vouch and site visit
    c.text("Vouched for by").wait_for()
    c.hover(c.text("Vouched for by"), 0.3, 0.5, 18)
    return c.end()


def sign_in(pg, nth: int) -> None:
    """The app's published demo logins: 0 the exporter, 2 the factory owner (F1558). Fills the form, does not send it."""
    pg.get_by_role("tab", name="Log in").click()
    pg.get_by_role("button", name="Use", exact=True).nth(nth).click()


def seg7b(br):
    """What the demo factory account sees, in three parts. Everything the exporter (the demo exporter account) and the
    other factory (a throwaway local account for F0288) do in between is real and off camera."""
    import secrets
    off = br.new_context(viewport=SIZE)
    ex = off.new_page()
    ex.set_default_timeout(40_000)
    ex.on("dialog", lambda d: d.accept())
    b = lambda n: ex.get_by_role("button", name=n, exact=True)
    ex.goto(APP)
    sign_in(ex, 0)
    ex.locator("form").get_by_role("button", name="Log in").click()
    b("Reset demo").click()
    for name in ("Read the email", "Confirm order", "Approve the plan", "Approve and send the requests"):
        b(name).click()
    b("Next: day 2, the factories reply").wait_for()

    c = Clip(br, "7b", None, part="a", to=SPLIT7B[0])
    pg = c.pg
    sign_in(pg, 2)
    login = pg.locator("form").get_by_role("button", name="Log in")
    pg.wait_for_timeout(500)
    pg.evaluate("e => scrollTo(0, scrollY + e.getBoundingClientRect().y - 560)", login.element_handle())
    c.pos = (1500, 900)
    c.go()
    c.hover(pg.locator("form input[type=email]"), 0.5, 0.6, 18)
    c.cue("too", lead=0.3)
    c.click(login)
    ask = pg.get_by_text("From the exporter").first
    ask.wait_for()
    pg.wait_for_timeout(150)
    c.scroll(ask, 130, 450)
    c.hover(ask, 0.8, 2.0, 14)
    c.cue("replies", lead=0.8)
    c.click(pg.get_by_label("Pieces you can make"))
    pg.keyboard.type("6720")
    c.click(pg.get_by_label("Message", exact=True))
    pg.keyboard.type("Thik ache bhai, 6720 pcs shomoy moto dibo")
    c.click(c.b("Send answer"))
    state = c.end()

    b("Next: day 2, the factories reply").click()
    b("Approve the split").click()
    ex.get_by_text("to confirm the order.").first.wait_for()
    for who in ("F1558", "F0288"):
        ctx = br.new_context(viewport=SIZE, storage_state=state if who == "F1558" else None)
        f = ctx.new_page()
        f.set_default_timeout(40_000)
        f.goto(APP)
        if who == "F0288":
            f.get_by_role("tab", name="Sign up").click()
            f.get_by_label("Account type").select_option("factory_owner")
            f.locator("form input[type=email]").fill(f"f0288-{secrets.token_hex(4)}@example.test")
            f.locator("form input[type=password]").fill(secrets.token_urlsafe(16))
            f.get_by_placeholder("F1558").fill("F0288")
            f.get_by_role("button", name="Create account").click()
        f.get_by_role("button", name="Confirm the order").click()
        f.get_by_text("You confirmed this order").first.wait_for()
        ctx.close()
    ex.reload()
    b("Next: day 12, the daily updates arrive").wait_for()
    # the clock moves without opening the exporter's day-12 page, so the factory posts its update first
    ex.evaluate("""async () => { const h = {'Content-Type': 'application/json', 'X-Bunon-Role': 'Merchandiser'};
      const o = await (await fetch('/api/orders', {headers: h, credentials: 'include'})).json();
      const r = await fetch(`/api/orders/${o[o.length - 1].order_id}/advance`, {method: 'POST', headers: h,
        credentials: 'include', body: JSON.stringify({to: 'update'})}); if (!r.ok) throw new Error(await r.text()); }""")

    c = Clip(br, "7b", state, part="b", frm=SPLIT7B[0], to=SPLIT7B[1])
    pg = c.pg
    done = pg.get_by_label("Pieces finished so far")
    done.wait_for()
    pg.get_by_label("Workers present").fill("42")
    pg.get_by_label("Workers planned").fill("60")
    pg.get_by_label("Days late (0 if on time)").last.fill("1")      # as in the demo's story: a power cut, one day late
    pg.get_by_label("Why late?").fill("Current chilo na")
    pg.wait_for_timeout(500)
    pg.evaluate("e => scrollTo(0, scrollY + e.getBoundingClientRect().y - 330)", done.element_handle())
    c.pos = (700, 420)
    c.go()
    c.click(done)
    pg.keyboard.type("1800")
    c.click(c.b("Post update"))
    state = c.end()

    ex.reload()                                                    # off camera: the rescue, QC, the exporter's rating
    ex.get_by_text("of its daily target").first.wait_for()
    ex.get_by_label("Move an unstarted style to another factory").check()
    for name in ("Choose this rescue", "Approve the move plan", "Approve and send",
                 "Next: day 26, the goods arrive for inspection"):
        b(name).click()
    ex.get_by_label("Demo role").select_option("Quality inspector")
    b("Record QC").click()
    form = ex.locator(".msg.out").filter(has_text="Rate F1558")
    for label, score in (("Communication", 4), ("Kept its word on dates", 3), ("Quality as promised", 4)):
        form.get_by_role("radiogroup", name=label).get_by_role("button", name=f"{score} of 5").click()
    form.get_by_role("button", name="Save rating").click()
    ex.get_by_text("The exporter rated F1558").first.wait_for()
    off.close()

    c = Clip(br, "7b", state, part="c", frm=SPLIT7B[1])
    pg = c.pg
    rec = c.card("F1558: your record")
    rec.wait_for()
    pg.get_by_text("The exporter rated F1558").first.wait_for()
    pg.wait_for_timeout(800)
    pg.evaluate("e => scrollTo(0, scrollY + e.getBoundingClientRect().y - 60)", rec.element_handle())
    c.pos = (1300, 800)
    c.go()
    c.hover(rec.locator("tr").nth(2).locator("td").nth(0), 0.6, 0.5)
    c.cue("that", lead=0.1)
    c.scroll(c.card("Ratings after delivery"), 60, 700)
    c.hover(pg.get_by_text("The exporter rated F1558").first, 0.9, 0.7, 16)
    c.end()


def seg8(br, state, inspector: str | None):
    """The real MCP Inspector asking Bunon's server (if it is running), then the app's login page with the logo."""
    words = json.loads((RAW / "seg8_words.json").read_text(encoding="utf-8"))
    t = [t for t, w in words if w.startswith("Boo-nun")][-1] - 0.4 if inspector else 0.0
    if inspector:
        c = Clip(br, 8, None, inspector, zoom=1.25, part="a", to=t)
        pg = c.pg
        pg.locator("[role=switch]").first.wait_for(state="attached")
        pg.locator("[role=switch]").first.click(force=True)
        pg.get_by_text("Tools", exact=True).first.wait_for()
        pg.wait_for_timeout(1500)
        side = pg.get_by_label("Close monitoring sidebar")
        if side.count():
            side.first.click()
        pg.get_by_text("Tools", exact=True).first.click()
        tool = pg.get_by_text("get_rescue_options").first
        tool.click()
        day = pg.locator("input:not([type=checkbox]),textarea").last
        day.fill("12")
        execute = pg.get_by_role("button", name="Execute").first
        execute.click()                                            # once off camera: the first answer plans the order
        pg.get_by_text("F2829").first.wait_for()
        pg.get_by_text("Results", exact=True).first.locator("xpath=preceding::button[1]").click()   # back to the form
        execute.wait_for()
        if day.input_value() != "12":
            day.fill("12")
        pg.wait_for_timeout(800)
        pg.evaluate("scrollTo(0, 0)")
        c.go()
        c.hover(tool, 0.5, 0.5)
        c.cue("every", lead=0.3)
        c.hover(day, 0.2, 0.5)
        c.cue("Boo-nun", lead=0.2)
        c.click(execute)
        pg.get_by_text("F2829").first.wait_for()
        c.cue("exporter's", lead=0.3)
        c.hover(pg.get_by_text("91.8").first, 0.5, 0.5)
        c.end()
    c = Clip(br, 8, None, part="b", frm=t)
    c.b("Enter as the exporter").wait_for()
    c.pg.wait_for_timeout(900)
    c.pg.evaluate("scrollTo(0, 160)")
    c.go()
    c.hover(c.pg.locator(".logo-text, .logo").first, 0.36, 0.6, 30)
    return c.end()


def record(only: list[int], inspector: str | None) -> None:
    RAW.mkdir(exist_ok=True)
    with sync_playwright() as p:
        br = p.chromium.launch(slow_mo=60)                         # smooth pointer moves replace the larger slow_mo
        sf = RAW / "state.json"
        for k in only:
            state = str(sf) if k != "7b" and k > 2 and sf.exists() else None
            fn = {2: seg2, 3: seg3, 4: seg4, 6: seg6, 7: seg7}.get(k)
            if fn:
                new = fn(br, state)
            elif k == "7b":
                seg7b(br)
                continue
            elif k == 5:
                sf.write_text(json.dumps(seg5(br, state)))
                new = seg5b(br, str(sf))
            else:
                seg8(br, state, inspector)
                continue
            sf.write_text(json.dumps(new))
        br.close()


# --- fit to the voiceover and join ---------------------------------------------------------------------------------------

X264 = ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-r", "30"]
AAC = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"]


def join() -> None:
    parts = []
    for k in (1, 2, 3, 4, 5, 6, 7, "7b", 8):
        voice = voice_file(k)
        out = RAW / f"fit{k}.mp4"
        if k == 1:
            length, delay = max(OPENER_S, seconds(voice) + OPENER_VOICE_AT + TAIL), int(OPENER_VOICE_AT * 1000)
            inputs, chains, names = ["-i", HERE / "bunon_opener.mp4"], ["[0:v]fps=30,format=yuv420p[p0]"], ["[p0]"]
        else:
            length, delay, inputs, chains, names = seconds(voice) + TAIL, 0, [], [], []
            clips = [RAW / f"seg{k}{p}.webm" for p in ("", "a", "b", "c") if (RAW / f"seg{k}{p}_marks.json").exists()]
            for i, clip in enumerate(clips):
                m = json.loads((RAW / f"{clip.stem}_marks.json").read_text())
                start = max(0.0, m["start"] + m["video"] - m["close"])
                inputs += ["-i", clip]
                # trim to the part's own length; freeze the last frame if the recording is shorter
                chains.append(f"[{i}:v]trim=start={start:.3f},setpts=PTS-STARTPTS,fps=30,scale=1920:1080,setsar=1,"
                              f"tpad=stop_mode=clone:stop_duration=5,trim=duration={m['length']:.3f},"
                              f"setpts=PTS-STARTPTS,format=yuv420p[p{i}]")
                names.append(f"[p{i}]")
        n = len(names)
        chains.append(f"{''.join(names)}concat=n={n}:v=1:a=0,tpad=stop_mode=clone:stop_duration=3,trim=duration={length:.3f}[v]")
        chains.append(f"[{n}:a]adelay={delay}:all=1,apad,atrim=duration={length:.3f},aresample=48000[a]")
        run(*inputs, "-i", voice, "-filter_complex", ";".join(chains), "-map", "[v]", "-map", "[a]", *X264, *AAC, out)
        parts.append(out)
        print(f"segment {k}: {length:.1f} s", flush=True)
    lst = RAW / "parts.txt"
    lst.write_text("".join(f"file '{p.name}'\n" for p in parts))
    final = HERE / "bunon_demo.mp4"
    run("-f", "concat", "-safe", "0", "-i", lst, "-af", "alimiter=limit=0.85:level=false" if voice_file(1).suffix == ".wav" else "loudnorm=I=-16:TP=-1.5:LRA=11", "-c:v", "copy", *AAC,
        "-movflags", "+faststart", final)
    total = seconds(final)
    print(f"{final}: {total:.1f} s" + ("  OVER 3:00: speed up segment 7" if total >= 180 else ""))


if __name__ == "__main__":
    what, rest = (sys.argv[1] if len(sys.argv) > 1 else "join"), sys.argv[2:]
    if what == "record":
        urls = [a for a in rest if a.startswith("http")]
        record([int(a) if a.isdigit() else a for a in rest if not a.startswith("http")] or [2, 3, 4, 5, 6, 7, "7b", 8], urls[0] if urls else None)
    else:
        join()
