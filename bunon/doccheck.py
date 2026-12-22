"""Code cross-checks on delivery orders after they are read (SPEC.md D44, DOCS_PROPOSAL §c). No AI: every finding comes
from the numbers the person confirmed (read from the document under the quote rule, or typed), and shows the values that
triggered it side by side with their quotes. A finding is never a decision: the person decides.

Within one document: size lines and pack lines against the header quantity; net fabric against pieces / 12 x rate per
dozen; booking against net x (1 + waste); missing ship date, factory or factory address / contact.
Across documents: a fabric rate per dozen far from the other styles' median for the same size range (catches S01's
".1 KG" where every other style books 4/6X at 1 KG).
"""
from __future__ import annotations

import statistics
from dataclasses import dataclass, field

from bunon import config as C


@dataclass
class Side:
    label: str
    value: object
    quote: str | None = None      # the document's own words, when the value was read from it


@dataclass
class Finding:
    kind: str                     # size_total / pack_total / fabric_net / fabric_booking / fabric_rate / missing
    style: str
    title: str
    left: Side
    right: Side | None = None
    note: str = ""


@dataclass
class Doc:
    """A document's confirmed values (header: name -> (value, quote); tables: name -> list of lines)."""
    name: str
    header: dict[str, tuple[object, str | None]]
    tables: dict[str, list[dict]] = field(default_factory=dict)   # line: {"values": {...}, "quote": str, "quotes": {}}

    def h(self, k):
        return self.header.get(k, (None, None))

    @property
    def style(self) -> str:
        return str(self.h("style")[0] or self.name)

    def lines(self, t: str) -> list[dict]:
        return self.tables.get(t, [])


def from_reading(r) -> Doc:
    return Doc(r.name, {f.name: (f.value, f.quote if f.status == "ok" else None) for f in r.fields},
               {t: [{"values": dict(x.values), "quote": x.quote, "quotes": dict(x.quotes)} for x in ls]
                for t, ls in r.tables.items()})


def _q(line: dict, k: str) -> str | None:
    """The document's quote for one value of a line; none once the person typed or corrected that value."""
    if k in line.get("typed", []):
        return None
    return line.get("quotes", {}).get(k) or line.get("quote")


def _n(v) -> float | None:
    try:
        return None if v is None or v == "" else float(v)
    except (TypeError, ValueError):
        return None


def _fmt(x: float) -> str:
    return f"{x:,.0f}" if float(x).is_integer() else f"{x:,.2f}".rstrip("0").rstrip(".")


def check_document(d: Doc) -> list[Finding]:
    out: list[Finding] = []
    qty, qty_quote = d.h("qty")
    qty = _n(qty)
    rows = [x["values"] for x in d.lines("rows")]
    row_q = [_n(r.get("qty")) for r in rows]
    if qty is not None and rows:
        s = sum(q for q in row_q if q is not None)
        unread = sum(1 for q in row_q if q is None)
        if abs(s - qty) > 0.5 or unread:
            out.append(Finding("size_total", d.style, "Size lines do not add up to the order quantity",
                               Side("Header quantity", _fmt(qty), qty_quote),
                               Side(f"Sum of {len(rows) - unread} size lines", _fmt(s)),
                               f"{unread} line(s) have no quantity." if unread else ""))
    packs = d.lines("packs")
    if qty is not None and packs:
        units = [_n(p["values"].get("units")) for p in packs]
        s = sum(u for u in units if u is not None)
        if abs(s - qty) > 0.5 or any(u is None for u in units):
            out.append(Finding("pack_total", d.style, "Pack lines do not add up to the order quantity",
                               Side("Header quantity", _fmt(qty), qty_quote),
                               Side(f"Sum of {len(packs)} pack lines", _fmt(s), "; ".join(p["quote"] or "" for p in packs))))
    for line in d.lines("fabric"):
        v = line["values"]
        rate, net, booking, waste = (_n(v.get(k)) for k in ("rate_kg_per_dozen", "net_kg", "booking_kg", "waste_pct"))
        colour, rng = v.get("colour"), v.get("range")
        what = f"{colour or '?'} {rng or '?'}"
        if rate is not None and net is not None and colour and rng:
            pieces = sum(_n(r.get("qty")) or 0 for r in rows if r.get("colour") == colour and r.get("range") == rng)
            if pieces:
                expected = pieces / 12 * rate
                if abs(expected - net) > max(C.DOC_KG_TOLERANCE, 0.01 * net):
                    out.append(Finding("fabric_net", d.style, f"Net fabric for {what} does not match the rate",
                                       Side("Net on the document", f"{_fmt(net)} kg", _q(line, "net_kg")),
                                       Side(f"{_fmt(pieces)} pieces ÷ 12 × {_fmt(rate)} kg/dzn", f"{_fmt(expected)} kg",
                                            _q(line, "rate_kg_per_dozen"))))
        if net is not None and booking is not None and waste is not None:
            expected = net * (1 + waste / 100)
            if abs(expected - booking) > max(C.DOC_KG_TOLERANCE, 0.01 * booking):
                out.append(Finding("fabric_booking", d.style, f"Fabric booking for {what} does not match net plus waste",
                                   Side("Booking on the document", f"{_fmt(booking)} kg", _q(line, "booking_kg")),
                                   Side(f"{_fmt(net)} kg net × (1 + {_fmt(waste)}%)", f"{_fmt(expected)} kg",
                                        _q(line, "net_kg"))))
    missing = [label for k, label in (("ship_date", "Ship date"), ("factory", "Factory"),
                                      ("factory_address", "Factory address / contact")) if d.h(k)[0] in (None, "")]
    if missing:
        out.append(Finding("missing", d.style, "Not stated on the delivery order: " + ", ".join(m.lower() for m in missing),
                           Side(" · ".join(missing), "not stated"), None, "Ask the buyer or the merchandiser before booking."))
    return out


def _rates(d: Doc) -> dict[str, tuple[float, str | None]]:
    """A style's fabric rate per size range (the first line with a rate), with its quote."""
    out: dict[str, tuple[float, str | None]] = {}
    for line in d.lines("fabric"):
        v = line["values"]
        rate, rng = _n(v.get("rate_kg_per_dozen")), v.get("range")
        if rate is not None and rng and rng not in out:
            out[rng] = (rate, _q(line, "rate_kg_per_dozen"))
    return out


def check_rates(docs: list[Doc]) -> list[Finding]:
    """A style's rate per dozen against the median of the OTHER styles in the same size range (at least three others,
    so that one wrong rate cannot move the median)."""
    rates = {d.style: _rates(d) for d in docs}
    out = []
    for style, by_range in rates.items():
        for rng, (rate, quote) in by_range.items():
            others = [(s, r[rng]) for s, r in rates.items() if s != style and rng in r]
            if len(others) < 3:
                continue
            med = statistics.median(r for _, (r, _) in others)
            if med > 0 and abs(rate / med - 1) > C.DOC_RATE_OUTLIER_PCT:
                ref_style, (ref_rate, ref_quote) = min(others, key=lambda o: abs(o[1][0] - med))
                names = ", ".join(sorted(s for s, _ in others))
                out.append(Finding("fabric_rate", style, f"Fabric rate for the {rng} range is far from the other styles",
                                   Side(f"{style}, {rng}", f"{_fmt(rate)} kg/dzn", quote),
                                   Side(f"{ref_style}, {rng}", f"{_fmt(ref_rate)} kg/dzn", ref_quote),
                                   f"{len(others)} other styles ({names}) book {rng} at a median of {_fmt(med)} kg/dzn. "
                                   f"At {_fmt(rate)} kg/dzn the booking would be {_fmt(round(max(rate, med) / min(rate, med), 1)) if rate else '—'}× "
                                   f"{'too small' if rate < med else 'too large'} if the others are right."
                                   + (f" Bunon plans every style at {_fmt(C.FABRIC_KG_PER_PIECE_BY_RANGE[rng] * 12)} kg/dzn for {rng}, "
                                      "not at this document's rate." if rng in C.FABRIC_KG_PER_PIECE_BY_RANGE else "")))
    return out


def check_all(docs: list[Doc]) -> list[Finding]:
    out = []
    for d in docs:
        out += check_document(d)
    out += check_rates(docs)
    return sorted(out, key=lambda f: f.kind == "missing")   # numbers first, then missing details (stable order)
