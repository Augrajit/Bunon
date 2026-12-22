"""The demo programme (SPEC.md D30): the 10 anonymised delivery orders' styles at their real quantities, all
subcontracted. A style always goes whole to one factory (interview). Read from `data/demo/docs/programme.json`
(written by `bunon.anonymise`, code-parsed, no LLM)."""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from bunon import config as C
from bunon.schemas import OrderConstraints, StyleOrder

PROGRAMME_PATH = C.ROOT / "data" / "demo" / "docs" / "programme.json"


def load_styles(path: Path = PROGRAMME_PATH) -> list[StyleOrder]:
    out = []
    for p in json.loads(path.read_text(encoding="utf-8")):
        by_range: dict[str, int] = {}
        for r in p["rows"]:
            by_range[r["range"]] = by_range.get(r["range"], 0) + r["qty"]
        out.append(StyleOrder(style_id=p["style"], qty=p["qty"], item=p["item"] or "",
                              ranges=sorted(by_range), colours=sorted({r["colour"] for r in p["rows"]}),
                              qty_by_range=dict(sorted(by_range.items()))))
    return out


def fabric_kg_per_piece(style: StyleOrder) -> float:
    """D31: fabric per piece from the delivery orders' rates per dozen by size range, plus the fabric waste."""
    if not style.qty_by_range:
        return C.FABRIC_KG_PER_TEE
    kg = sum(q * C.FABRIC_KG_PER_PIECE_BY_RANGE.get(r, C.FABRIC_KG_PER_TEE) for r, q in style.qty_by_range.items())
    return kg / sum(style.qty_by_range.values()) * (1 + C.FABRIC_WASTE_PCT)


@dataclass(frozen=True)
class DocFabric:
    """What a demo delivery order itself says about fabric (code-parsed text, no AI)."""
    rates: dict[str, str]        # size range -> kg per dozen, as written (".1", "1.40")
    booking_kg: float            # the document's own booking, all colours


_FABRIC_LINE = re.compile(r"TOP FABRIC\s+.+?\s(4/6X|7/16)\s+([\d.]+) KG\s+[\d.]+%\s+[\d.,]+ KG\s+([\d.,]+) KG")


@lru_cache(maxsize=None)
def document_fabric(style_id: str) -> DocFabric | None:
    path = PROGRAMME_PATH.parent / f"{style_id}.txt"
    if not re.fullmatch(r"S\d{2}", style_id) or not path.exists():
        return None
    rows = _FABRIC_LINE.findall(path.read_text(encoding="utf-8"))
    return DocFabric({r: rate for r, rate, _ in rows}, sum(float(kg.replace(",", "")) for *_, kg in rows)) if rows else None


def fabric_note(style: StyleOrder, booked_kg: float) -> str | None:
    """D52: said on screen when a delivery order's own fabric rate is not the one Bunon books at. The booking uses one
    standard rate per size range (config.FABRIC_KG_PER_PIECE_BY_RANGE), so a wrong rate on one document is not followed."""
    doc = document_fabric(style.style_id)
    if doc is None:
        return None
    odd = [(r, rate, C.FABRIC_KG_PER_PIECE_BY_RANGE[r] * 12) for r, rate in doc.rates.items()
           if r in style.qty_by_range and abs(float(rate) - C.FABRIC_KG_PER_PIECE_BY_RANGE[r] * 12) > 0.005]
    if not odd:
        return None
    says = "; ".join(f"{rate} kg a dozen for {r}, where the other styles say {std:g} kg" for r, rate, std in odd)
    return (f"The delivery order says {says}. Followed as written it books {doc.booking_kg:,.0f} kg. Bunon did not follow it: it "
            f"booked {booked_kg:,.0f} kg at the usual rate. Confirm the rate with the buyer before buying fabric.")


def material_bdt_per_piece(style: StyleOrder) -> float:
    """Exporter-supplied material per piece of a style: fabric (kg x price) plus trims (placeholders)."""
    return fabric_kg_per_piece(style) * C.FABRIC_BDT_PER_KG + C.TRIMS_BDT_PER_PIECE


def as_programme(order: OrderConstraints, styles: list[StyleOrder] | None = None) -> OrderConstraints:
    """The order with the programme's styles as its subcontracted part (own capacity 0: every style goes out)."""
    styles = styles if styles is not None else load_styles()
    return order.model_copy(update={"styles": styles, "total_qty": sum(s.qty for s in styles),
                                    "own_capacity_qty": 0})
