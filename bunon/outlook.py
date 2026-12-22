"""What the follow-up screen says about the engine's results (SPEC.md D52). Nothing here changes an engine number.

The engine's percentage answers one narrow question: does every factory ship by its date, possibly short? Once a
factory reports, its projection is taken as certain (`loop._certain`), so the percentage can RISE when a factory falls
behind, and reads 100% when every factory has reported (HANDOFF known issue 9). It is therefore not the headline:

- `level`: how urgent it is, from the pieces short and the days left to act (never from the percentage);
- `losses`: the expected loss in taka of doing nothing against the rescues the exporter can decide alone, with the
  cancellation risk beside it (an assumption) and "about the same" when two options cannot be told apart;
- `chance_note`: what the percentage measures and why it moved.
"""
from __future__ import annotations

from dataclasses import dataclass

from bunon import config as C

OWN_RESCUES = ("move", "surge")   # the exporter can decide these alone; a new date needs the buyer


# --- the warning level -----------------------------------------------------------------------------------------------

def level(fc, last_day: int | None, prev_p: float | None = None) -> tuple[str, int | None]:
    """(level, days left to act). Pieces short decide first: "act today" when the last rescue day is today or already
    past, else "act soon" with the days left. No pieces short: "behind target" when a factory makes less than
    OUTPUT_WARN_RATIO of its daily target, "watch" when the chance fell since the last forecast, else "on track"."""
    from bunon import loop as lp
    if fc.order_shortfall > 0:
        left = 0 if last_day is None else max(0, last_day - fc.day)
        return ("act today", 0) if left == 0 else ("act soon", left)
    if lp.point_is_styles(fc) and fc.behind_target:
        return "behind target", None
    if lp.chance_dropped(fc, prev_p):
        return "watch", None
    return "on track", None


# --- expected loss ---------------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class Choice:
    kind: str
    title: str
    total_bdt: float            # extra cash + expected short pieces and rejects, if the order ships
    risk_bdt: float             # (1 - chance) x the loss when a late factory cancels the order (an assumption)

    @property
    def with_risk(self) -> float:
        return self.total_bdt + self.risk_bdt


@dataclass(frozen=True)
class Losses:
    do_nothing: Choice
    normal_bdt: float | None    # expected even if every updated factory made all its pieces: not caused by the delay
    own: tuple[Choice, ...]     # rescues the exporter can decide alone, cheapest first (without the risk)
    buyer: Choice | None        # needs the buyer's agreement
    verdict: str                # none / clear / same / depends
    best: tuple[str, ...]       # the option(s) the verdict is about
    cancel_loss_bdt: float

    @property
    def delay_bdt(self) -> float | None:
        return None if self.normal_bdt is None else max(0.0, self.do_nothing.total_bdt - self.normal_bdt)


def cancel_risk_bdt(chance: float | None, cancel_loss: float) -> float | None:
    return None if chance is None else (1.0 - chance) * cancel_loss


def losses(v, order) -> Losses | None:
    """The expected-loss comparison (whole styles only; None otherwise). The verdict compares the options WITH the
    cancellation risk: `same` when the two cheapest are within TIE_PCT, `depends` when the cheapest changes once the risk
    is included, `clear` otherwise, `none` when there is no rescue the exporter can decide alone."""
    from bunon import optimizer as op
    loss = op.loss_on_failure_bdt(order)
    got = {o.kind: Choice(o.kind, o.title, (o.cost_delta_bdt or 0.0) + o.quality_cost_bdt,
                          cancel_risk_bdt(o.p_after, loss) or 0.0)
           for o in v.options if o.allowed and o.quality_cost_bdt is not None}
    if "accept_shortfall" not in got:
        return None
    nothing = got["accept_shortfall"]
    own = tuple(sorted((got[k] for k in OWN_RESCUES if k in got), key=lambda c: (c.total_bdt, c.kind)))
    if not own or v.forecasts[0].order_shortfall <= 0:
        return Losses(nothing, v.normal_loss_bdt, own, got.get("renegotiate_date"), "none", (), loss)
    first, second = sorted((*own, nothing), key=lambda c: (c.with_risk, c.kind))[:2]
    if second.with_risk <= first.with_risk * (1 + C.TIE_PCT):
        verdict, best = "same", (first.kind, second.kind)
    elif first.kind != own[0].kind:
        verdict, best = "depends", (own[0].kind, first.kind)
    else:
        verdict, best = "clear", (first.kind,)
    return Losses(nothing, v.normal_loss_bdt, own, got.get("renegotiate_date"), verdict, best, loss)


# --- the percentage --------------------------------------------------------------------------------------------------

CHANCE_LABEL = "Chance every factory ships on its date (possibly short)"


def chance_note(v) -> str:
    """Why the percentage reads as it does after an update."""
    fc = v.forecasts[0]
    told = sorted(fc.projections)
    others = sorted(ln.factory_id for ln in v.point.plan.lines if ln.factory_id not in told)
    if fc.p_after == 0:
        return ("It counts only shipping dates. With no pieces made, a factory's styles would not ship at all, so it is 0%.")
    who = " and ".join(told)
    if not others:
        return ("It counts only shipping dates, never the pieces short. Every factory has now reported, and Bunon takes what "
                "they report as certain to ship, so no lateness risk is left in it.")
    moved = "It rose because" if fc.p_after > fc.p_before else "It moved because" if fc.p_after < fc.p_before else "It counts"
    if moved == "It counts":
        return "It counts only shipping dates, never the pieces short."
    return (f"It counts only shipping dates, never the pieces short. {moved} {who} reported: Bunon now takes its projected "
            f"pieces as certain to ship, so only the risk that {' or '.join(others)} is late is left in it.")


# --- why no move is offered ------------------------------------------------------------------------------------------

def move_blocked_note(v) -> str | None:
    """Plain words when unstarted styles exist but the move is not offered: a move rehouses every one of them or none."""
    room = v.move_room
    if room is None:
        return None
    return (f"{room['factory_id']} can't take all the unstarted styles ({', '.join(room['styles'])}: {room['pieces']:,} pieces; "
            f"it has room for {room['room']:,}), and no second factory fits the rest within the plan's limits (smallest "
            "batch, district share).")
