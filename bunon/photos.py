"""Reading a photo of a handwritten production register page or a fabric challan into fields a person confirms (D43).

The AI (Gemini, images; only on a paid key, `llm.PaidTierRequired`) returns every field as a value, the text as written on
the paper ("as written") and its own low / medium / high estimate of how sure it is (the API returns no confidence; the
estimate is the model's, labelled so in the app). Then code checks every field:
- a number or date must be stated in its own "as written" text (the quote rule of agent.py, with textnum);
- plausible ranges (workers, kg per roll), totals that add up, pieces not above what the factory was given, dates inside
  the order's window, styles and colours that exist on the delivery orders.
A person confirms or corrects every field before anything is saved (service.py); nothing is saved from this module.
No number in a check comes from the AI; demo photos are hand-written by the team with invented names (data/demo/photos/).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
from typing import Literal

from pydantic import BaseModel, Field

from bunon import config as C
from bunon import textnum as tn
from bunon.llm import CacheMiss, LLMClient, LLMError

PHOTO_VERSION = "photo_v1"
Kind = Literal["register", "challan"]
Estimate = Literal["low", "medium", "high"]


# --- what the AI returns ---------------------------------------------------------------------------------------------

class PField(BaseModel):
    value: str | None = Field(None, description="The value, copied from the paper (numbers as digits, dates as written); null if absent or unreadable")
    as_written: str | None = Field(None, description="The exact characters written on the paper for this field (keep the writer's spelling and digits)")
    confidence: Estimate = Field("low", description="How sure you are that you read this field correctly")


class RegisterRow(BaseModel):
    line: PField = Field(default_factory=PField, description="Sewing line or hour label of this row")
    pieces: PField = Field(default_factory=PField, description="Pieces finished in this row")


class RegisterLLM(BaseModel):
    date: PField = Field(default_factory=PField, description="Date of the register page")
    factory_name: PField = Field(default_factory=PField, description="Factory name written on the page")
    line: PField = Field(default_factory=PField, description="Sewing line, if the page is for one line")
    workers_present: PField = Field(default_factory=PField, description="Workers (operators) present")
    workers_planned: PField = Field(default_factory=PField, description="Workers planned / on the roll for the line or factory")
    pieces_done: PField = Field(default_factory=PField, description="Total pieces finished so far (cumulative), as written")
    notes: PField = Field(default_factory=PField, description="Any remark written on the page")
    rows: list[RegisterRow] = Field(default_factory=list, description="Per line or per hour counts, if the page lists them")


class ChallanRow(BaseModel):
    style: PField = Field(default_factory=PField, description="Style number (like S03) for this fabric")
    colour: PField = Field(default_factory=PField, description="Fabric colour")
    rolls: PField = Field(default_factory=PField, description="Number of rolls")
    kg: PField = Field(default_factory=PField, description="Weight in kg")


class ChallanLLM(BaseModel):
    date: PField = Field(default_factory=PField, description="Date of the challan")
    challan_no: PField = Field(default_factory=PField, description="Challan number")
    rows: list[ChallanRow] = Field(default_factory=list, description="One row per fabric line on the challan")
    total_rolls: PField = Field(default_factory=PField, description="Total rolls written on the challan")
    total_kg: PField = Field(default_factory=PField, description="Total kg written on the challan")


PROMPT = """You read a PHOTO of a handwritten {what} from a garment subcontracting factory in Bangladesh. The writing may
mix English, Bangla and Banglish, Bangla digits and day-first dates.

For every field return:
- value: the value as written on the paper (digits as written, the date as written); null if it is not on the paper or
  you cannot read it. Never guess, never compute, never add or convert anything.
- as_written: the exact characters on the paper for that field, so a person can compare.
- confidence: low, medium or high: how sure you are that you read it correctly.
Copy totals as written even if they do not add up; the checking is done elsewhere.
{extra}"""

EXTRA = {
    "register": "This is a page of a daily PRODUCTION REGISTER: date, factory, line, workers present and planned, pieces "
                "finished so far, remarks, and possibly one row per line or per hour.",
    "challan": "This is a FABRIC DELIVERY CHALLAN: date, challan number, one row per fabric line (style, colour, rolls, kg), "
               "and totals.",
}
SCHEMA = {"register": RegisterLLM, "challan": ChallanLLM}
WHAT = {"register": "production register page", "challan": "fabric delivery challan"}


# --- the checked result ----------------------------------------------------------------------------------------------

@dataclass
class FieldOut:
    name: str
    label: str
    kind: Literal["int", "float", "date", "text"]
    value: object = None                  # parsed by code (int, float, ISO date string or text); None if not usable
    as_written: str | None = None
    ai_estimate: Estimate | None = None   # the AI's own estimate (not a measured confidence)
    checks: list[str] = field(default_factory=list)   # code's findings, shown to the person
    blocking: bool = False                # the value cannot be saved as it is (not a number, negative, no date)

    @property
    def attention(self) -> bool:
        return self.ai_estimate in ("low", None) or bool(self.checks) or self.value is None


@dataclass
class PhotoReading:
    kind: Kind
    fields: list[FieldOut]
    rows: list[list[FieldOut]]
    source: str                 # cache / live / unavailable / disabled
    notes: list[str]


@dataclass
class PhotoContext:
    """What the code checks against (from the engine and the delivery orders; never from the AI)."""
    start: date
    end: date
    factories: dict[str, int]                         # factory_id -> pieces it was given (approved plan)
    styles: dict[str, tuple[int, tuple[str, ...], float]]   # style -> (cut pieces, colours, booked fabric kg)


LABELS = {
    "date": "Date", "factory_name": "Factory (as written)", "line": "Line", "workers_present": "Workers present",
    "workers_planned": "Workers planned", "pieces_done": "Pieces done so far", "notes": "Notes",
    "challan_no": "Challan no.", "total_rolls": "Total rolls", "total_kg": "Total kg",
    "style": "Style", "colour": "Colour", "rolls": "Rolls", "kg": "Kg", "pieces": "Pieces",
}
KINDS = {"date": "date", "workers_present": "int", "workers_planned": "int", "pieces_done": "int", "total_rolls": "int",
         "total_kg": "float", "rolls": "int", "kg": "float", "pieces": "int"}


def _field(name: str, f: PField | None) -> FieldOut:
    kind = KINDS.get(name, "text")
    out = FieldOut(name, LABELS.get(name, name), kind, as_written=f.as_written if f else None,
                   ai_estimate=f.confidence if f else None)
    raw = (f.value if f else None) or None
    if raw is None:
        out.checks.append("not read")
        return out
    return parse_value(out, raw, check_written=True)


def parse_value(out: FieldOut, raw, check_written: bool = False) -> FieldOut:
    """Parse a value by its kind (code, textnum). With `check_written`, a number or date must be stated in the field's
    own "as written" text, as with every AI-read value in Bunon."""
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        out.value = None
        return out
    s = str(raw)
    if out.kind in ("int", "float"):
        nums = tn.numbers_in(s)
        if not nums:
            out.value, out.blocking = None, True
            out.checks.append(f"not a number: {s!r}")
            return out
        v = nums[0]
        if v < 0:
            out.blocking = True
            out.checks.append("cannot be negative")
        out.value = int(round(v)) if out.kind == "int" else float(v)
        if out.kind == "int" and abs(v - round(v)) > 1e-9:
            out.checks.append("expected a whole number")
        if check_written and out.as_written and not tn.states_number(out.as_written, v):
            out.checks.append("the value is not what the paper says (check the as-written text)")
    elif out.kind == "date":
        ds = tn.dates_in(s) or _short_dates(s)
        if not ds:
            out.value, out.blocking = None, True
            out.checks.append(f"not a date: {s!r}")
            return out
        out.value = ds[0].isoformat()
        if check_written and out.as_written and not (tn.states_date(out.as_written, ds[0])
                                                     or ds[0] in _short_dates(out.as_written)):
            out.checks.append("the date is not what the paper says (check the as-written text)")
    else:
        out.value = s.strip()
    return out


def _short_dates(text: str) -> list[date]:
    """Day-first dates as registers write them: 15/01/27, 15-1-2027, 15.01.27 (Bangla digits too)."""
    import re
    t = tn.normalise(text) if hasattr(tn, "normalise") else text
    out = []
    for d, m, y in re.findall(r"(?<!\d)(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})(?!\d)", t):
        y = int(y) + (2000 if len(y) == 2 else 0)
        try:
            out.append(date(y, int(m), int(d)))
        except ValueError:
            continue
    return out


def _get(fields: list[FieldOut], name: str) -> FieldOut | None:
    return next((f for f in fields if f.name == name), None)


def check_register(fields: list[FieldOut], rows: list[list[FieldOut]], ctx: PhotoContext | None,
                   factory_id: str | None) -> None:
    """Code checks for a register page (they add to each field's checks)."""
    _check_date(_get(fields, "date"), ctx)
    wp, wl = _get(fields, "workers_present"), _get(fields, "workers_planned")
    for w in (wp, wl):
        if w is not None and isinstance(w.value, int) and w.value > C.MAX_WORKERS_PER_FACTORY:
            w.checks.append(f"more than {C.MAX_WORKERS_PER_FACTORY:,} workers (a placeholder limit): check")
    if wp and wl and isinstance(wp.value, int) and isinstance(wl.value, int) and wp.value > wl.value:
        wp.checks.append(f"more workers present ({wp.value}) than planned ({wl.value})")
    pd = _get(fields, "pieces_done")
    if pd is not None and isinstance(pd.value, int) and ctx is not None and factory_id in ctx.factories:
        given = ctx.factories[factory_id]
        if pd.value > given:
            pd.checks.append(f"above the {given:,} pieces {factory_id} was given in the plan")
    counts = [r for r in rows if isinstance(_get(r, "pieces").value if _get(r, "pieces") else None, int)]
    if pd is not None and isinstance(pd.value, int) and counts:
        total = sum(_get(r, "pieces").value for r in counts)
        if total != pd.value:
            pd.checks.append(f"the rows add up to {total:,}, not {pd.value:,} (a running total may be intended: check)")


def check_challan(fields: list[FieldOut], rows: list[list[FieldOut]], ctx: PhotoContext | None) -> None:
    """Code checks for a fabric challan."""
    _check_date(_get(fields, "date"), ctx)
    lo, hi = C.KG_PER_ROLL_RANGE
    for r in rows:
        st, col, rolls, kg = (_get(r, n) for n in ("style", "colour", "rolls", "kg"))
        if ctx is not None and st is not None and st.value:
            sid = str(st.value).upper().replace(" ", "")
            if sid not in ctx.styles:
                st.checks.append(f"{st.value} is not a style on this order's delivery orders")
            else:
                st.value = sid
                colours = ctx.styles[sid][1]
                if col is not None and col.value and colours and not any(str(col.value).lower() in c.lower() or
                                                                       c.lower() in str(col.value).lower()
                                                                       for c in colours):
                    col.checks.append(f"{col.value} is not a colour of {sid} ({', '.join(colours)})")
        if rolls and kg and isinstance(rolls.value, int) and isinstance(kg.value, float) and rolls.value > 0:
            per = kg.value / rolls.value
            if not lo <= per <= hi:
                kg.checks.append(f"{per:.1f} kg a roll is outside {lo:g}-{hi:g} kg (a placeholder range): check")
    for total_name, part in (("total_rolls", "rolls"), ("total_kg", "kg")):
        t = _get(fields, total_name)
        parts = [_get(r, part).value for r in rows if _get(r, part) is not None and _get(r, part).value is not None]
        if t is not None and t.value is not None and parts:
            s = sum(parts)
            if abs(s - t.value) > 0.05:
                t.checks.append(f"the rows add up to {s:,.1f}, not {t.value:,.1f}" if part == "kg"
                                else f"the rows add up to {int(s)}, not {int(t.value)}")


def _check_date(d: FieldOut | None, ctx: PhotoContext | None) -> None:
    if d is None or d.value is None or ctx is None:
        return
    v = date.fromisoformat(d.value)
    if not ctx.start - timedelta(days=30) <= v <= ctx.end:
        d.checks.append(f"outside this order's window ({ctx.start:%d %b} to {ctx.end:%d %b %Y})")


def read_photo(kind: Kind, image: bytes, mime: str, ctx: PhotoContext | None = None, factory_id: str | None = None,
               client: LLMClient | None = None) -> PhotoReading:
    """Read one photo (AI, cached by the photo's SHA-256), then run every code check. Never saves anything."""
    if kind not in SCHEMA:
        raise ValueError(f"unknown document type {kind!r}")
    if not image or len(image) > C.PHOTO_MAX_BYTES:
        raise ValueError(f"the photo must be between 1 byte and {C.PHOTO_MAX_BYTES // 2**20} MB")
    if mime not in ("image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"):
        raise ValueError(f"unsupported image type {mime!r} (JPEG, PNG, WEBP or HEIC)")
    client = client or LLMClient()
    prompt = PROMPT.format(what=WHAT[kind], extra=EXTRA[kind])
    try:
        out, meta, _ = client.complete_json_images(f"photo_{kind}", PHOTO_VERSION, prompt, [(image, mime)], SCHEMA[kind])
    except CacheMiss as e:
        from bunon.llm import PaidTierRequired
        return PhotoReading(kind, blank_fields(kind), [], "disabled" if isinstance(e, PaidTierRequired) else "unavailable",
                            [str(e)])
    except LLMError as e:
        return PhotoReading(kind, blank_fields(kind), [], "unavailable", [f"The AI could not read it: {e}"])
    names = [n for n in SCHEMA[kind].model_fields if n != "rows"]
    fields = [_field(n, getattr(out, n)) for n in names]
    row_names = ("line", "pieces") if kind == "register" else ("style", "colour", "rolls", "kg")
    rows = [[_field(n, getattr(r, n)) for n in row_names] for r in out.rows]
    if kind == "register":
        check_register(fields, rows, ctx, factory_id)
    else:
        check_challan(fields, rows, ctx)
    return PhotoReading(kind, fields, rows, meta.source, [])


def blank_fields(kind: Kind) -> list[FieldOut]:
    """The empty form (typed by hand when the AI is unavailable or disabled)."""
    return [FieldOut(n, LABELS.get(n, n), KINDS.get(n, "text")) for n in SCHEMA[kind].model_fields if n != "rows"]
