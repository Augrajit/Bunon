"""Delay attribution (PLAN_V2 §5, cut a; HANDOFF task 4.2): why was a factory late, for its record.

The AI only suggests (`agent.suggest_attribution`, task `attribution_v2`); a person on the exporter side decides
(`OrderBook.decide_attribution`) and the factory can dispute (`OrderBook.dispute_attribution`). The code rules
here hold for both the AI and the person:

- `outside_event` needs a recorded event (a news item recorded on this order) in the factory's district or
  nationwide, running at some point between the day the split was agreed and the day of the update
  (`matching_events`). Without one, the AI's suggestion is cut to `unclear`, and a person cannot record it.
- `factory` and `exporter_side` need a reason quoted word for word from the factory's update; without one, the
  AI's suggestion is cut to `unclear` (a person may still decide, with their role recorded).
No number is produced here; dates are story days from the store.
"""
from __future__ import annotations

from dataclasses import dataclass

CATEGORIES = ("factory", "outside_event", "exporter_side", "unclear")
LABELS = {"factory": "the factory's side", "outside_event": "an outside event", "exporter_side": "our side (exporter)",
          "unclear": "unclear"}


@dataclass(frozen=True)
class NewsEvent:
    event_id: str        # e.g. "<order>:news-1"; the AI may cite only these ids
    area: str            # a district or "national"
    kind: str            # disruption type, from the news reading
    start_day: int
    end_day: int
    quote: str           # the words of the news item that say what happened


@dataclass(frozen=True)
class Delay:
    delay_id: str
    factory_id: str
    district: str
    day: int             # day of the update that reported it
    delay_days: int
    update_text: str
    cause_quote: str | None


def matching_events(events: list[NewsEvent], district: str, from_day: int, to_day: int) -> list[NewsEvent]:
    """Recorded events that could explain a delay: same district or nationwide, and running at some point in
    [from_day, to_day] (production start to the update)."""
    return [e for e in events if (e.area == district or e.area == "national")
            and e.start_day <= to_day and e.end_day >= from_day]


# --- D45: a stated fabric cause against the challans (code; the person still decides) ---------------------------------
import re  # noqa: E402

# "fabric", "kapor" / "kapod" (Banglish), "কাপড়" (Bangla), "cloth"; a factory's own words, matched in code
FABRIC_WORDS = re.compile(r"\b(fabric|fabrics|febric|kapor|kapod|cloth)\b|কাপড়|কাপড়", re.IGNORECASE)


def mentions_fabric(text: str | None) -> bool:
    return bool(text and FABRIC_WORDS.search(text))


# --- D52: a power cut starts as "unclear" (code; the person still decides) --------------------------------------------
# electricity, load shedding, generator, "current chilo na" (Banglish), "বিদ্যুৎ", "কারেন্ট" (Bangla)
POWER_WORDS = re.compile(r"\b(electricity|load[ -]?shedding|gen[ea]rator|power (?:cuts?|failure|outage|supply)|no power|"
                         r"bidd?yut|biddut|current (?:chilo|cilo|nai|nei|gese|gelo|ase|ashe|jay|chole))\b|"
                         r"বিদ্যুৎ|কারেন্ট|লোডশেডিং|জেনারেটর", re.IGNORECASE)


def mentions_power(text: str | None) -> bool:
    return bool(text and POWER_WORDS.search(text))


def apply_power_rule(category: str | None, notes: list[str], stated: str | None) -> tuple[str | None, list[str]]:
    """A power cut is not the factory's doing by itself, and a broken generator does not settle whose side it was: the
    suggestion starts as unclear. A recorded outage still makes it an outside event (the rule above)."""
    if category != "factory" or not mentions_power(stated):
        return category, notes
    return "unclear", [*notes, "The AI read this as the factory's side. A power cut, even with a broken generator, starts as "
                               "unclear until there is more evidence."]


@dataclass(frozen=True)
class FabricEvidence:
    """The factory says fabric came late: what the challans recorded on this order show."""
    stated_quote: str                 # the factory's words that name fabric
    needed_day: int                   # planned handover: fabric needed when production starts (the plan)
    needed_date: str                  # ISO
    challans: tuple[dict, ...]        # this factory's receipts: challan_no, received_date, story_day, date_as_written, source, kg
    late: bool | None                 # True: the last challan is after the planned handover; None: no challan recorded

    @property
    def summary(self) -> str:
        if self.late is None:
            return "No challan is recorded for this factory, so the code cannot confirm late fabric."
        last = max(self.challans, key=lambda r: r["story_day"])
        if self.late:
            return (f"The last challan ({last['challan_no'] or 'no number'}) was received on day {last['story_day']}, "
                    f"after the planned handover on day {self.needed_day}.")
        return (f"Every challan was received by day {last['story_day']}, on or before the planned handover on day "
                f"{self.needed_day}: the challans do not show fabric late.")


def fabric_evidence(delay: Delay, receipts: list[dict], needed_day: int, needed_date: str) -> FabricEvidence | None:
    """Only when the factory's stated cause names fabric. `receipts`: this order's fabric_receipts rows."""
    text = delay.cause_quote or delay.update_text
    if not mentions_fabric(text):
        return None
    mine = tuple(sorted((r for r in receipts if r["factory_id"] == delay.factory_id), key=lambda r: r["story_day"]))
    late = None if not mine else max(r["story_day"] for r in mine) > needed_day
    return FabricEvidence(text, needed_day, needed_date, mine, late)


def apply_fabric_rule(category: str | None, notes: list[str], ev: FabricEvidence | None) -> tuple[str | None, list[str]]:
    """When the stated cause is fabric, 'our side (exporter)' is suggested only if a challan shows the fabric late, and
    is suggested when one does. A person still decides."""
    if ev is None:
        return category, notes
    notes = list(notes)
    if ev.late:
        if category != "exporter_side":
            notes.append("The factory names fabric and the challan shows it arrived after the planned handover: "
                         "suggested 'our side (exporter)'.")
        return "exporter_side", notes
    if category == "exporter_side":
        notes.append("The factory names fabric, but " + ("no challan is recorded" if ev.late is None else
                     "the challans show it on time") + ": 'our side (exporter)' is not suggested; cut to unclear.")
        return "unclear", notes
    return category, notes
