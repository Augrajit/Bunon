"""Draw Bunon's flat app logo from the team's embroidered badge (design/logo/, DATA_PROVENANCE.md): the বুনন
wordmark, a thread tail running from under the word to a needle, one colour. The letters are real glyph outlines
from Noto Sans Bengali Black (OFL), shaped with HarfBuzz so the vowel sign sits correctly; the thread and needle
are simple paths. Writes:

  frontend/design/logo-wordmark.svg   the draft wordmark (currentColor; the app sets the logo red)
  frontend/design/favicon-draft.svg   a square favicon: the first letter with the thread and needle, logo red

    python tools/make_logo.py        (needs uharfbuzz and fonttools; run in a scratch environment)
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FONT = ROOT / "frontend/node_modules/@fontsource/noto-sans-bengali/files/noto-sans-bengali-bengali-900-normal.woff"
OUT = ROOT / "frontend/design"  # drafts for the team; the app's logo slot is frontend/src/brand/logo.svg
LOGO_RED = "#D7191F"  # the badge's red: used in the logo only, never as a UI colour

import uharfbuzz as hb  # noqa: E402
from fontTools.pens.boundsPen import BoundsPen  # noqa: E402
from fontTools.pens.svgPathPen import SVGPathPen  # noqa: E402
from fontTools.pens.transformPen import TransformPen  # noqa: E402
from fontTools.ttLib import TTFont  # noqa: E402


def shaped_paths(text: str, size: float, x0: float, base: float):
    """SVG path data and bounds for `text`, `size` px tall per em, baseline at `base` (y grows down)."""
    raw = FONT.read_bytes()
    tt = TTFont(FONT)
    upem = tt["head"].unitsPerEm
    face = hb.Face(hb.Blob(raw)) if not raw[:4] == b"wOFF" else None
    if face is None:  # HarfBuzz needs the plain font: decompress the WOFF via fontTools
        import io
        buf = io.BytesIO()
        tt.flavor = None
        tt.save(buf)
        raw = buf.getvalue()
        tt = TTFont(io.BytesIO(raw))
        face = hb.Face(hb.Blob(raw))
    font = hb.Font(face)
    b = hb.Buffer()
    b.add_str(text)
    b.guess_segment_properties()
    hb.shape(font, b, {})
    gs = tt.getGlyphSet()
    names = tt.getGlyphOrder()
    s = size / upem
    pen = SVGPathPen(gs)
    bounds = BoundsPen(gs)
    x = 0
    for info, pos in zip(b.glyph_infos, b.glyph_positions):
        g = names[info.codepoint]
        t = (s, 0, 0, -s, x0 + (x + pos.x_offset) * s, base - pos.y_offset * s)
        gs[g].draw(TransformPen(pen, t))
        gs[g].draw(TransformPen(bounds, t))
        x += pos.x_advance
    return pen.getCommands(), bounds.bounds  # bounds in output coordinates (y down): (xmin, ymin, xmax, ymax)


def needle(cx: float, cy: float, length: float, width: float) -> str:
    """A needle pointing down-left at about 60 degrees, eye at the top; returned as a path with an eye hole."""
    import math
    a = math.radians(-62)
    ux, uy = math.cos(a), math.sin(a)          # along the needle, towards the eye (up-right)
    px, py = -uy, ux                           # across
    tip = (cx - ux * length / 2, cy - uy * length / 2)
    top = (cx + ux * length / 2, cy + uy * length / 2)
    w = width / 2
    body = (f"M{tip[0]:.1f},{tip[1]:.1f} "
            f"L{top[0] + px * w:.1f},{top[1] + py * w:.1f} "
            f"A{w:.1f},{w:.1f} 0 0 0 {top[0] - px * w:.1f},{top[1] - py * w:.1f} Z")
    ex, ey = top[0] - ux * width * 1.6, top[1] - uy * width * 1.6   # the eye, cut out (even-odd)
    eye_l, eye_w = width * 1.3, width * 0.28
    eye = (f"M{ex + ux * eye_l / 2:.1f},{ey + uy * eye_l / 2:.1f} "
           f"L{ex + px * eye_w:.1f},{ey + py * eye_w:.1f} L{ex - ux * eye_l / 2:.1f},{ey - uy * eye_l / 2:.1f} "
           f"L{ex - px * eye_w:.1f},{ey - py * eye_w:.1f} Z")
    return body + " " + eye, top


def wordmark() -> str:
    d, (x0, y0, x1, y1) = shaped_paths("বুনন", 100, 6, 92)
    # Needle to the right of the word, pointing down-left like the badge's; the thread leaves the bottom of the
    # vowel sign under ব, sweeps under the word and comes up into the needle's eye from the right.
    nx, ny = x1 + 34, (y0 + y1) / 2 + 6
    nd, eye = needle(nx, ny, 84, 10)
    start = (x0 + (x1 - x0) * 0.17, y1 - 4)
    thread = (f"M{start[0]:.1f},{start[1]:.1f} C{start[0] + 70:.1f},{y1 + 34:.1f} {eye[0] + 34:.1f},{y1 + 14:.1f} "
              f"{eye[0] - 4:.1f},{eye[1] + 9:.1f}")
    w, h = nx + 36, y1 + 30
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.0f} {h:.0f}" role="img" aria-label="বুনন Bunon">'
            f'<title>বুনন Bunon</title>'
            f'<path fill="currentColor" d="{d}"/>'
            f'<path fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" d="{thread}"/>'
            f'<path fill="currentColor" fill-rule="evenodd" d="{nd}"/></svg>\n')


def favicon() -> str:
    d, (x0, y0, x1, y1) = shaped_paths("ব", 100, 8, 80)
    nd, eye = needle(92, 54, 62, 11)
    thread = (f"M{x0 + 8:.1f},{y1 + 4:.1f} C{x0 + 40:.1f},{y1 + 22:.1f} {eye[0] + 22:.1f},{y1 + 12:.1f} "
              f"{eye[0] - 4:.1f},{eye[1] + 9:.1f}")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 112">'
            f'<rect width="120" height="112" rx="22" fill="#FFFFFF"/>'
            f'<path fill="{LOGO_RED}" d="{d}"/>'
            f'<path fill="none" stroke="{LOGO_RED}" stroke-width="8" stroke-linecap="round" d="{thread}"/>'
            f'<path fill="{LOGO_RED}" fill-rule="evenodd" d="{nd}"/></svg>\n')


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "logo-wordmark.svg").write_text(wordmark(), encoding="utf-8")
    (OUT / "favicon-draft.svg").write_text(favicon(), encoding="utf-8")
    print("wrote", OUT / "logo-wordmark.svg", OUT / "favicon-draft.svg", file=sys.stderr)
