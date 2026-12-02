"""Accuracy of document reading (SPEC.md D45, DOCS_PROPOSAL §d): compare what the AI read, after the code's quote
checks, with an answer key typed by a teammate (never by the AI), and print fields correct / total per document type
and per field, plus precision, recall and the share the quote check left empty.

    .venv/Scripts/python.exe -m bunon.doc_eval                 # with the answer key: accuracy
    .venv/Scripts/python.exe -m bunon.doc_eval --quote-report  # without one: what the quote check kept and emptied

Answer key: `data/demo/docs/answer_key.json` (typed by a person), one entry per document:
    {"S01.txt": {"type": "delivery_order",
                 "fields": {"style": "S01", "qty": 1920, "ship_date": null, ...},
                 "rows":   [{"po": "7000000001", "range": "4/6X", "colour": "PINK", "size": "4", "qty": 120}, ...],
                 "packs":  [...], "fabric": [{"colour": "PINK", "range": "4/6X", "rate_kg_per_dozen": 0.1, ...}],
                 "trims":  [{"name": "CARE LABEL", "waste_pct": 2, ...}]}}
Only the values in the key are scored. Table lines are matched by their key columns (`MATCH`), not by position, so a
missing or extra line costs only its own values. A value counts as correct when it equals the typed one (numbers
exactly, text ignoring case and spaces); `null` in the key means "not stated" and is correct when the reading is empty.
Uses the cache only (offline): run `bunon.warm_cache` first. A style-sheet type can be added when its key exists.
"""
from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path

from bunon import config as C
from bunon import docread as dr
from bunon.llm import LLMClient

KEY_PATH = C.DOC_DIR / "answer_key.json"
MATCH = {"rows": ("po", "colour", "size"), "packs": ("pack", "colour", "ratio"), "fabric": ("colour", "range"),
         "trims": ("name",)}
# field -> field type for the per-type table (DOCS_PROPOSAL §d)
FIELD_TYPE = {"qty": "quantity", "units": "quantity", "net_kg": "quantity", "booking_kg": "quantity", "net": "quantity",
              "booking": "quantity", "rate_kg_per_dozen": "rate", "waste_pct": "waste", "size": "size", "range": "size",
              "ratio": "size", "order_date": "date", "ship_date": "date", "cancel_date": "date", "factory": "factory",
              "factory_address": "factory"}


def norm(v) -> str | float | None:
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v)
    try:
        return float(str(v).replace(",", ""))
    except ValueError:
        return " ".join(str(v).lower().split())


def _key(line: dict, cols: tuple[str, ...]) -> tuple:
    return tuple(norm(line.get(c)) for c in cols)


def score(reading: dr.DocReading, key: dict) -> list[tuple[str, str, object, object]]:
    """(table, field, read value, typed value) for every value in the answer key."""
    out = []
    got = {f.name: f.value for f in reading.fields}
    for name, want in key.get("fields", {}).items():
        out.append(("header", name, got.get(name), want))
    for t, cols in MATCH.items():
        read = {}
        for ln in reading.tables.get(t, []):
            read.setdefault(_key(ln.values, cols), ln.values)
        for want_line in key.get(t, []):
            have = read.get(_key(want_line, cols), {})
            for name, want in want_line.items():
                out.append((t, name, have.get(name), want))
    return out


def evaluate(key: dict, client: LLMClient | None = None) -> dict:
    client = client or LLMClient(mode="offline")
    per_doc, per_field = {}, defaultdict(lambda: [0, 0])
    per_type, per_kind = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    produced = correct_produced = expected = correct_expected = 0
    for name, k in sorted(key.items()):
        r = dr.read_text(name, dr.demo_text(name), demo=True, client=client)
        if r.source not in ("cache", "live"):
            per_doc[name] = None
            continue
        s = score(r, k)
        ok = 0
        for t, f, got, want in s:
            good = norm(got) == norm(want)
            ok += good
            per_field[f"{t}.{f}"][0] += good
            per_field[f"{t}.{f}"][1] += 1
            per_type[FIELD_TYPE.get(f, "text")][0] += good
            per_type[FIELD_TYPE.get(f, "text")][1] += 1
            per_kind[k.get("type", "delivery_order")][0] += good
            per_kind[k.get("type", "delivery_order")][1] += 1
            if norm(got) is not None:
                produced += 1
                correct_produced += good
            if norm(want) is not None:
                expected += 1
                correct_expected += good and norm(got) is not None
        per_doc[name] = (ok, len(s))
    return {"per_doc": per_doc, "per_field": dict(per_field), "per_type": dict(per_type), "per_kind": dict(per_kind),
            "precision": correct_produced / produced if produced else None,
            "recall": correct_expected / expected if expected else None}


def quote_report(client: LLMClient | None = None) -> dict:
    """Without an answer key: per table and field, how many values the reading had and how many the quote check
    emptied (the person fills those in)."""
    client = client or LLMClient(mode="offline")
    kept, emptied, docs = defaultdict(int), defaultdict(int), {}
    for n in dr.demo_docs():
        r = dr.read_text(n, dr.demo_text(n), demo=True, client=client)
        docs[n] = r.source
        for f in r.fields:
            (kept if f.status == "ok" else emptied if f.status == "rejected" else defaultdict(int))[f"header.{f.name}"] += 1
        for t, lines in r.tables.items():
            for ln in lines:
                for c, v in ln.values.items():
                    if c in ln.rejected:
                        emptied[f"{t}.{c}"] += 1
                    elif v is not None:
                        kept[f"{t}.{c}"] += 1
    return {"docs": docs, "kept": dict(kept), "emptied": dict(emptied)}


def _pct(a, b):
    return f"{a}/{b} ({a / b:.0%})" if b else "—"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--quote-report", action="store_true", help="report the quote check (no answer key needed)")
    ap.add_argument("--key", type=Path, default=KEY_PATH)
    a = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")
    if a.quote_report or not a.key.exists():
        if not a.quote_report:
            print(f"No answer key at {a.key}: showing the quote-check report instead.\n")
        q = quote_report()
        print("| Field | Values kept | Emptied by the quote check |\n|---|---|---|")
        for f in sorted(set(q["kept"]) | set(q["emptied"])):
            k, e = q["kept"].get(f, 0), q["emptied"].get(f, 0)
            print(f"| {f} | {k} | {e} |")
        k, e = sum(q["kept"].values()), sum(q["emptied"].values())
        print(f"\n**{e} of {k + e} values the AI gave were emptied by the quote check ({e / (k + e):.1%}).** "
              f"Documents: {', '.join(f'{n} ({s})' for n, s in q['docs'].items())}")
        return 0
    res = evaluate(json.loads(a.key.read_text(encoding="utf-8")))
    print("| Document | Fields correct |\n|---|---|")
    for n, v in res["per_doc"].items():
        print(f"| {n} | {'not read (no cached reading)' if v is None else _pct(*v)} |")
    print("\n| Document type | Fields correct |\n|---|---|")
    for t, (g, n) in sorted(res["per_kind"].items()):
        print(f"| {t} | {_pct(g, n)} |")
    print("\n| Field type | Fields correct |\n|---|---|")
    for t, (g, n) in sorted(res["per_type"].items()):
        print(f"| {t} | {_pct(g, n)} |")
    print("\n| Field | Correct |\n|---|---|")
    for f, (g, n) in sorted(res["per_field"].items()):
        print(f"| {f} | {_pct(g, n)} |")
    p, r = res["precision"], res["recall"]
    print(f"\nPrecision (values given that are right): {p:.1%}. Recall (typed values read right): {r:.1%}."
          if p is not None and r is not None else "")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
