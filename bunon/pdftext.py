"""Layout-aware text from a PDF's text layer (SPEC.md D45): every piece of text is placed by its own coordinates. Pieces
at the same height become one line, ordered left to right and padded to their x position, so a table row keeps its
cells together. `pdftotext -layout` merged some delivery orders' rows one line off (the trims names of S06 and S08 sat
beside the next row's values); grouping by the drawn height keeps each name with its own values.

No OCR: a PDF without a text layer gives no text. Used by the anonymiser (local, on the real files) and by uploads.
"""
from __future__ import annotations

import io
import unicodedata

Y_TOLERANCE = 2.0      # points: pieces whose baselines differ by less than this are on one line
POINTS_PER_CHAR = 4.0  # x position -> column, so columns line up in the text


def _pieces(page) -> list[tuple[float, float, str]]:
    out: list[tuple[float, float, str]] = []

    def visit(text, cm, tm, font, size):
        # NFKC: typographic ligatures ("ﬁ" for "fi") back to letters, so words match as typed
        t = unicodedata.normalize("NFKC", text).replace("\n", " ").rstrip()
        if t.strip():
            x = tm[4] * cm[0] + tm[5] * cm[2] + cm[4]
            y = tm[4] * cm[1] + tm[5] * cm[3] + cm[5]
            out.append((y, x, t))

    page.extract_text(visitor_text=visit)
    return out


def page_lines(pieces: list[tuple[float, float, str]]) -> list[str]:
    """Group pieces by height (top of the page first), then lay each line out by x."""
    rows: list[list[tuple[float, float, str]]] = []
    for p in sorted(pieces, key=lambda p: (-p[0], p[1])):
        if rows and abs(rows[-1][0][0] - p[0]) < Y_TOLERANCE:
            rows[-1].append(p)
        else:
            rows.append([p])
    lines = []
    for row in rows:
        line = ""
        for _, x, t in sorted(row, key=lambda p: p[1]):
            col = max(0, int(x / POINTS_PER_CHAR))
            line = line + " " * max(1 if line else 0, col - len(line)) + t.strip()
        lines.append(line.rstrip())
    return lines


def layout_text(data: bytes) -> str:
    from pypdf import PdfReader
    reader = PdfReader(io.BytesIO(data))
    return "\n\n".join("\n".join(page_lines(_pieces(p))) for p in reader.pages)
