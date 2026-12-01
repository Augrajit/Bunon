"""Field accuracy of photo reading (D43): compare what the AI read (after the code's parsing) with the values the team
typed by hand for each photo, and print the result as Markdown for SPEC.md.

    .venv/Scripts/python.exe tools/eval_photos.py                         # the demo photos (data/demo/photos/)
    .venv/Scripts/python.exe tools/eval_photos.py --real PATH/TO/FOLDER   # real photos: local only, paid key only

Each photo `<name>.jpg` needs an answer key `<name>.answer.json` typed by a person, for example
    {"kind": "register", "fields": {"date": "2027-01-15", "pieces_done": 1800, "workers_present": 42},
     "rows": [{"line": "L-3", "pieces": 900}]}
Only the fields in the answer key are scored. A field counts as correct when the code's value equals the typed one
(numbers exactly, dates as dates, text ignoring case and spaces).

Privacy: real photos are read only with --real, only when a paid key is declared (BUNON_GEMINI_PAID=1; on the free tier
Google may use images to improve its products), and their answers are cached in data/private/photo_eval_cache/
(gitignored), never in data/llm_cache/. Never commit real photos or their answer keys.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from bunon import config as C  # noqa: E402
from bunon import photos as ph  # noqa: E402
from bunon.llm import LLMClient, photo_reading_enabled  # noqa: E402

MIME = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
PRIVATE_CACHE = ROOT / "data" / "private" / "photo_eval_cache"


def same(got, want) -> bool:
    if want is None:
        return got is None
    if isinstance(want, (int, float)) and not isinstance(want, bool):
        return isinstance(got, (int, float)) and abs(float(got) - float(want)) < 1e-6
    return " ".join(str(got or "").lower().split()) == " ".join(str(want).lower().split())


def score(reading: ph.PhotoReading, key: dict) -> list[tuple[str, bool, object, object]]:
    out = []
    got = {f.name: f.value for f in reading.fields}
    for name, want in key.get("fields", {}).items():
        out.append((name, same(got.get(name), want), got.get(name), want))
    for i, row in enumerate(key.get("rows", [])):
        have = {f.name: f.value for f in reading.rows[i]} if i < len(reading.rows) else {}
        for name, want in row.items():
            out.append((f"row {i + 1} {name}", same(have.get(name), want), have.get(name), want))
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--real", type=Path, help="a folder of REAL photos (local evaluation only, paid key only)")
    a = ap.parse_args()
    if a.real:
        if not photo_reading_enabled():
            print("Refused: real photos go to the AI only with a paid key (set BUNON_GEMINI_PAID=1 once billing is on).")
            return 2
        folder, cache = a.real.resolve(), PRIVATE_CACHE
        print("Real photos: answers cached in data/private/photo_eval_cache/ (gitignored). Do not commit the photos.\n")
    else:
        folder, cache = C.PHOTO_DIR, C.LLM_CACHE_DIR
    photos = sorted(p for p in folder.glob("*") if p.suffix.lower() in MIME and p.with_suffix(".answer.json").exists())
    if not photos:
        print(f"No photo with an answer key (<name>.answer.json) in {folder}.")
        return 1
    client = LLMClient(cache_dir=cache)
    total, right, by_field = 0, 0, {}
    lines = ["| Photo | Fields correct | Wrong |", "|---|---|---|"]
    for p in photos:
        key = json.loads(p.with_suffix(".answer.json").read_text(encoding="utf-8"))
        r = ph.read_photo(key.get("kind", "register"), p.read_bytes(), MIME[p.suffix.lower()], None, None, client)
        if r.source in ("disabled", "unavailable"):
            lines.append(f"| {p.name if not a.real else 'photo ' + str(photos.index(p) + 1)} | not read ({r.source}) | |")
            continue
        s = score(r, key)
        ok = sum(1 for _, good, _, _ in s if good)
        total, right = total + len(s), right + ok
        for name, good, _, _ in s:
            base = name.split(" ")[-1]
            c = by_field.setdefault(base, [0, 0])
            c[0] += good
            c[1] += 1
        wrong = "; ".join(f"{n}: read {g!r}, typed {w!r}" for n, good, g, w in s if not good)
        label = p.name if not a.real else f"photo {photos.index(p) + 1}"  # real file names are not printed
        lines.append(f"| {label} | {ok}/{len(s)} | {wrong if not a.real else ('yes' if wrong else '')} |")
    print("\n".join(lines))
    if total:
        print(f"\n**Field accuracy: {right}/{total} ({right / total:.0%}).** By field: "
              + ", ".join(f"{k} {v[0]}/{v[1]}" for k, v in sorted(by_field.items())))
        print(f"Live calls made: {client.calls}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
