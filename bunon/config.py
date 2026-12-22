"""All constants and assumptions in one place.

Anything marked ASSUMPTION is a placeholder until the team's research comes in
(see RESEARCH_ASKS.md). The UI shows these as "assumed".
"""
from __future__ import annotations

import os
from datetime import date
from pathlib import Path

# --- Paths ---------------------------------------------------------------
ROOT = Path(__file__).resolve().parent.parent
RAW_CSV = ROOT / "data" / "raw" / "factories.csv"          # gitignored
PUBLIC_DB = ROOT / "data" / "processed" / "bunon.db"       # committed
PRIVATE_MAPPING = ROOT / "data" / "private" / "mapping.csv"  # gitignored
LLM_CACHE_DIR = ROOT / "data" / "llm_cache"

# --- Reproducibility -----------------------------------------------------
DATA_AS_OF = date(2026, 11, 20)  # snapshot date of the Open Supply Hub export and synthetic history (data_gen)
AS_OF = date(2027, 1, 3)        # planning date of the demo order ("day 0"; PLAN_V2 decision: January 2027)
SYNTH_SEED = 42                 # fixed before the first run (PLAN.md §3)
ID_SEED = 20261114              # separate seed: pseudonym IDs never change with SYNTH_SEED

# --- Cleaning ------------------------------------------------------------
COORD_DECIMALS = 2              # public DB coordinates rounded to ~1.1 km
WORKERS_ROUND_TO = 50           # public DB worker counts rounded (PLAN.md §12 open Q2, default yes)

# Area labels by address keyword, first match wins. Specific areas before "dhaka",
# because "Dhaka" also appears as the division name in many addresses.
DISTRICT_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("ashulia_savar", ("ashulia", "savar")),
    ("gazipur", ("gazipur", "tongi", "kaliakoir", "sreepur", "konabari", "kashimpur")),
    ("narayanganj", ("narayanganj", "fatullah", "siddhirganj", "rupganj")),
    ("narsingdi", ("narsingdi",)),
    ("manikganj", ("manikganj",)),
    ("mymensingh", ("mymensingh", "valuka", "bhaluka")),
    ("cumilla", ("cumilla", "comilla")),
    ("chattogram", ("chattogram", "chittagong")),  # needs lat < 23.0 (see data_gen)
    ("dhaka_city", ("mirpur", "dhaka")),
]
CHATTOGRAM_MAX_LAT = 23.0       # "Dhaka-Chittagong Highway" appears in Narayanganj/Cumilla addresses

TEE_REGEX = r"t[\s-]?shirt|tee\b"

# --- Synthetic data (PLAN.md §3) -----------------------------------------
HISTORY_START = date(2023, 11, 1)
HISTORY_END = date(2026, 10, 31)

PCS_PER_OPERATOR_DAY = 40.0     # ASSUMPTION (research ask 1)
SEWING_SHARE_RANGE = (0.55, 0.70)  # ASSUMPTION (research ask 2)
OVERDECLARE_LOGMEAN, OVERDECLARE_LOGSD = 0.10, 0.12

FULLY_BOOKED_SHARE = 0.35       # ASSUMPTION (research ask 3)
# ASSUMPTION, calibrated once to the PLAN.md §3 rule (median feasible candidate = 8-15% of Q):
# Beta(2, 200) -> mean ~1% of declared capacity; median candidate 13.8% of Q; top 5 cover 1.67 Q.
SPARE_SHARE_BETA = (2.0, 200.0)
SPARE_DAILY_CAP = 1_000         # ASSUMPTION: at most about one line offered to outside work

# Prices on a CM basis (SPEC.md D12): the subcontractor is paid for cut-make; the EXPORTER supplies the fabric.
# Interview (single-source expert input, Nov 2026; DATA_PROVENANCE.md section 6): sewing is about 150 BDT per
# set (top + trousers); a T-shirt-only rate is not confirmed yet.
SEWING_PRICE_BDT_PER_SET_REF = 150.0  # stated in the interview: about 150 BDT per set (top + trousers)
TEE_SHARE_OF_SET_PRICE = 0.40         # PLACEHOLDER (Bunon assumption, not from the interview): tee's share of a set
BASE_CM_PRICE_BDT = SEWING_PRICE_BDT_PER_SET_REF * TEE_SHARE_OF_SET_PRICE  # = 60 BDT, PLACEHOLDER derived by Bunon (DATA_PROVENANCE.md 6.1)
FABRIC_BDT_PER_KG = 350.0             # PLACEHOLDER: midpoint of the interview's stated 300-400 BDT/kg
FABRIC_KG_PER_TEE = 0.19              # PLACEHOLDER (Bunon estimate): ~1.2 m2 of 160 GSM jersey incl. cutting waste
TRIMS_BDT_PER_PIECE = 10.0            # PLACEHOLDER (Bunon assumption, no source): label, thread, poly bag
# D31: fabric per piece from the anonymised delivery orders (exporter supplies the fabric, confirmed in the interview):
# 1 kg per dozen in size range 4/6X and 1.40 kg per dozen in 7/16 in nine of the ten orders (S01's .1 kg is a known
# error and is not used), 2% fabric waste. The flat FABRIC_KG_PER_TEE stays for orders without styles.
FABRIC_KG_PER_PIECE_BY_RANGE = {"4/6X": 1.0 / 12, "7/16": 1.40 / 12}
FABRIC_WASTE_PCT = 0.02
# Exporter-supplied material, charged on every piece made, buffer pieces included.
MATERIAL_COST_BDT_PER_PIECE = FABRIC_BDT_PER_KG * FABRIC_KG_PER_TEE + TRIMS_BDT_PER_PIECE  # = 76.5 BDT, PLACEHOLDER derived by Bunon (DATA_PROVENANCE.md 6.1)
SURPLUS_SALVAGE_BDT_PER_PIECE = 0.0  # PLACEHOLDER: conservative, buffer pieces carry full cost
PRICE_LOGSD = 0.12
PRICE_THETA_CORR = 0.20         # cheaper -> slightly less reliable

# --- Fill and lateness: PLACEHOLDER PENDING RESEARCH (SPEC.md D2, chosen before re-running) ---
# Two-part fill: a job is delivered in full with p_full = sigmoid(theta); otherwise
# fill = sigmoid(SHORT_FILL_LOGIT + SHORT_FILL_THETA_COEF * z(theta) + N(0, SHORT_FILL_NOISE_SD)).
THETA_MEAN, THETA_SD = 1.0, 0.8          # PLACEHOLDER: median p_full ~0.73
THETA_COMPLIANT_BONUS = 0.3
THETA_SIZE_COEF = 0.15
SHORT_FILL_LOGIT = 2.2                   # PLACEHOLDER: short deliveries miss ~5-15%
SHORT_FILL_THETA_COEF = 0.3
SHORT_FILL_NOISE_SD = 0.5
OVERSTRETCH_THRESHOLD = 1.0              # PLACEHOLDER: only beyond TRUE capacity
OVERSTRETCH_RANGE = (0.85, 0.97)         # PLACEHOLDER

LATE_BASE_LOGIT, LATE_THETA_COEF, LATE_NOISE_SD = -1.6, -0.6, 0.5  # PLACEHOLDER: median P(late) ~0.17
LATE_SCALE_RANGE = (1.0, 3.0)            # PLACEHOLDER: ~3.5 days late when late
LATE_GAMMA_SHAPE = 1.5
FULL_FILL_THRESHOLD = 0.995              # reliability model: fill >= this counts as "delivered in full"

ACCEPT_BETA = (6.0, 2.0)

# History length mixture: (weight, poisson mean)
HISTORY_MIX: list[tuple[float, float]] = [(0.20, 1.0), (0.30, 6.0), (0.50, 18.0)]
JOB_DAYS_RANGE = (10, 30)
UTILISATION_RANGE = (0.4, 1.0)           # PLACEHOLDER
SEASONAL_CAPACITY_RANGE = (0.7, 1.6)   # spare capacity varies through the year

# Eid months, approximate (year, month). Labelled approximate in DATA_PROVENANCE.
EID_MONTHS = {(2024, 4), (2024, 6), (2025, 3), (2025, 6), (2026, 3), (2026, 5)}
EID_DELAY_DAYS = (2, 4)                  # PLACEHOLDER: Eid costs a few days of delay, not quantity (SPEC.md D3)
MONSOON_MONTHS = {6, 7, 8, 9}
MONSOON_LATE_BUMP = 0.05                 # PLACEHOLDER
MONSOON_EXTRA_DAYS = 1                   # PLACEHOLDER

DISTRICT_SHOCK_PROB = 0.03      # per (district, month)
NATIONAL_SHOCK_PROB = 0.02      # per month
DISTRICT_SHOCK_FILL = (0.5, 0.8)
DISTRICT_SHOCK_DELAY = (5, 15)
NATIONAL_SHOCK_FILL = (0.85, 0.95)
NATIONAL_SHOCK_DELAY = (2, 5)

CATASTROPHE_PROB = 0.01                  # PLACEHOLDER
CATASTROPHE_FILL = (0.0, 0.4)
DATA_ERROR_PROB = 0.01

MIN_BATCH_CHOICES = (500, 1_000, 2_000, 3_000)  # ASSUMPTION (research ask 9)
SETUP_DAYS_RANGE = (3, 7)

# --- Demo order (fictional; PLAN.md §8) -----------------------------------
# The demo order (SPEC.md D30). DEMO_PROGRAMME: the 10-style programme (16,800 pcs, all subcontracted, whole
# styles); off until step 4 re-pins every demo number, then it becomes the default. BUNON_DEMO_PROGRAMME=1 turns it on.
DEMO_PROGRAMME = os.environ.get("BUNON_DEMO_PROGRAMME", "1") == "1"
PIECE_DEMO_TOTAL_QTY = 150_000    # the pre-D30 demo (one undivided product, piece split); kept for regression tests
PIECE_DEMO_OWN_CAPACITY = 100_000
DEMO_TOTAL_QTY = 16_800 if DEMO_PROGRAMME else PIECE_DEMO_TOTAL_QTY
DEMO_OWN_CAPACITY = 0 if DEMO_PROGRAMME else PIECE_DEMO_OWN_CAPACITY
DEMO_SUBCONTRACT_QTY = 50_000  # the synthetic data's reference scale (data_gen "no hero" checks); not the demo order
DEMO_DEADLINE = date(2027, 1, 31)   # buyer's stated ex-factory date = the planning deadline (interview)
DEMO_FOB_USD = 2.40             # ASSUMPTION (research ask 8)
DEMO_PENALTY_PCT_PER_WEEK = 5.0  # ASSUMPTION (research ask 5)
DELIVERY_POINT_NAME = "Exporter consolidation point, Gazipur (district point, not a real factory)"
DELIVERY_POINT_LATLNG = (24.00, 90.42)  # ASSUMPTION: approximate Gazipur point, to confirm

# --- Success, quality and loss (interview, SPEC.md D12) -------------------------
# Success = GOOD pieces (after QC) delivered by the deadline >= (1 - tolerance) x subcontracted quantity.
DELIVERY_TOLERANCE_PCT = 0.02        # PLACEHOLDER (interview: a small shortfall is accepted); UI slider
SAFETY_MARGIN_DEFAULT_PCT = 0.0      # interview: optional, default 0%; the manager's minimum over-allocation
# Expected loss if the subcontracted part fails: a MANAGER INPUT, not parsed from the buyer email.
# Default PLACEHOLDER = two weeks of the demo email's penalty (5%/week of FOB 2.40 USD x 150,000 pcs).
DEFAULT_LOSS_ON_FAILURE_BDT = 4_400_000.0
# QC (PLACEHOLDERS until the interview gives figures): per-factory defect rate and whole-lot rejection.
QC_DEFECT_MEAN = 0.035               # INTERVIEW (D31, single source): 3-4% of pieces rejected at QC; midpoint
QC_DEFECT_FACTORY_CONC = 40.0        # spread between factories (Beta concentration)
QC_DEFECT_JOB_CONC = 200.0           # spread between jobs of one factory
QC_DEFECT_THETA_COEF = -0.3          # more reliable factories reject slightly fewer pieces (logit shift per sd)
QC_LOT_REJECT_MEAN = 0.005           # PLACEHOLDER (D31: interview says "rare"; no figure): a whole lot fails final QC
REJECT_SALVAGE_BDT_PER_PIECE = 30.0  # PLACEHOLDER (D31): a rejected piece (or lot) is sold at a loss, not thrown away
QC_LOT_REJECT_CONC = 50.0
QC_LOT_PRIOR_STRENGTH = 50.0         # reliability model: pooled Beta prior strength for lot rejection

# --- News-driven disruptions (SPEC.md D7) -----------------------------------
# FIXED TABLE: the LLM only picks a severity label from the text; these numbers are ours.
# fill_mult: share of planned output still delivered by affected factories.
# lost_day_share: share of the event's duration that turns into delivery delay.
# default_days: duration used when the text states no number of days.
SEVERITY_TABLE = {        # PLACEHOLDER pending research
    "low":    {"fill_mult": 0.95, "lost_day_share": 0.3, "default_days": 2},
    "medium": {"fill_mult": 0.85, "lost_day_share": 0.6, "default_days": 3},
    "high":   {"fill_mult": 0.65, "lost_day_share": 1.0, "default_days": 7},
}
MAX_EVENT_DELAY_DAYS = 14
# Bangla place names, so a Bangla headline's quote can be checked against the district it names.
DISTRICT_KEYWORDS_BN: dict[str, tuple[str, ...]] = {
    "ashulia_savar": ("আশুলিয়া", "সাভার"),
    "gazipur": ("গাজীপুর", "টঙ্গী", "কোনাবাড়ি", "কাশিমপুর", "শ্রীপুর"),
    "narayanganj": ("নারায়ণগঞ্জ", "ফতুল্লা"),
    "chattogram": ("চট্টগ্রাম",),
    "dhaka_city": ("ঢাকা", "মিরপুর"),
    "mymensingh": ("ময়মনসিংহ", "ভালুকা"),
}
NATIONAL_KEYWORDS = ("nationwide", "national", "country", "across bangladesh", "দেশব্যাপী", "সারাদেশে", "সারা দেশে")

# --- LLM (PLAN.md §7) ------------------------------------------------------
# Verified 15 Nov 2026 at aistudio.google.com/docs: gemini-3.5-flash-lite is "Stable" and has a
# free tier (free-tier content may be used to improve Google products; we send only fictional
# emails, pseudonymous IDs and synthetic numbers). SDK: google-genai 3.3.0, generateContent.
LLM_PROVIDER = "gemini"
LLM_MODEL = "gemini-3.5-flash-lite"
# D43: photo reading (handwritten production registers, fabric challans)
GEMINI_PAID_ENV = "BUNON_GEMINI_PAID"   # "1" only on a billing-enabled key: images never go to the free tier
PHOTO_MAX_BYTES = 8 * 1024 * 1024       # one photo per request (Gemini inline limit: 20 MB for the whole request)
PHOTO_TIME_LIMIT_S = 60                  # the visitor is told it is too slow after this
PHOTO_DIR = ROOT / "data" / "demo" / "photos"   # the team's hand-written demo photos (invented names; simulated)
KG_PER_ROLL_RANGE = (8.0, 45.0)          # PLACEHOLDER: a plausible fabric roll weight (research ask 31)
MAX_WORKERS_PER_FACTORY = 5000           # PLACEHOLDER: above this a worker count is flagged, not dropped
FABRIC_OVER_RECEIPT_PCT = 0.10           # PLACEHOLDER: received above booking by more than this is flagged
# D44: delivery-order intake (text-layer PDFs; DOCS_PROPOSAL §b, §c)
DOC_DIR = ROOT / "data" / "demo" / "docs"  # the anonymised delivery orders (S01-S10); the only documents in the demo
DOC_MAX_BYTES = 10 * 1024 * 1024         # one uploaded PDF
DOC_MAX_PAGES = 20
DOC_MIN_TEXT_CHARS = 200                 # less text than this: a scan without a text layer (no OCR here)
DOC_TIME_LIMIT_S = 60                    # the visitor is told it is too slow after this
DOC_RATE_OUTLIER_PCT = 0.50              # ASSUMPTION: a fabric rate this far from other styles' median (same range) is flagged
DOC_KG_TOLERANCE = 0.05                  # kg rounding allowed when net and booking are checked (document rounds to 2 decimals)
LLM_TEMPERATURE = 0.0
LLM_SEED = 42
LLM_MODE_ENV = "BUNON_LLM_MODE"  # "offline" (default: cache only) or "live"
# Live-call caps for the public demo (one "call" = one request to the provider; a what-if question
# can take up to ~10, a memo up to 2). Cached answers never count. Override with the env vars /
# Streamlit secrets BUNON_LIVE_CALLS_PER_VISITOR and BUNON_LIVE_CALLS_PER_DAY (read at call time).
LIVE_CALLS_PER_VISITOR = 40
LIVE_CALLS_PER_DAY = 400
LLM_BUDGET_PATH = ROOT / "data" / "runtime" / "llm_budget.json"  # gitignored; daily counter
# The pre-D31 database (QC 2%, lot rejection 2%), frozen for the piece-split regression tests, run uncalibrated.
PIECE_REGRESSION_DB = ROOT / "tests" / "fixtures" / "bunon_pre_d31.db"
PIECE_DEMO_EMAIL_PATH = ROOT / "data" / "demo" / "buyer_email_en.txt"
DEMO_EMAIL_PATH = ROOT / "data" / "demo" / "buyer_email_programme_en.txt" if DEMO_PROGRAMME else PIECE_DEMO_EMAIL_PATH

# --- Optimiser defaults (PLAN.md §5) --------------------------------------
QC_DAYS = 3
SURGE_SHARE = 0.15             # PLACEHOLDER: extra daily output a factory gets from overtime (research ask 18)
SURGE_PRICE_FACTOR = 1.25      # PLACEHOLDER: CM premium paid on overtime pieces (research ask 18)
# Whole styles (SPEC.md D30): "move part of a running style" is NOT built until the interviewee confirms it ever
# happens; it is listed as a disabled rescue option. Do not switch this on without that confirmation.
RESCUE_SPLIT_RUNNING_STYLE = False
# D31 (interview): the warning signal is output against the daily target; attendance is reported with it.
TIE_PCT = 0.02                 # display rule (D52, product owner): options within 2% are "about the same"
OUTPUT_WARN_RATIO = 0.90       # PLACEHOLDER: warn when a factory makes less than 90% of its planned daily output
REPORT_MISMATCH_PCT = 0.05     # PLACEHOLDER: flag when the floor representative's count and the factory's differ by more
NEW_ENTRANT_VISIT_DAYS = 90    # PLACEHOLDER: a site visit at most this many days old makes a new factory eligible
PRICE_MATCH_TOLERANCE = 0.02   # PLACEHOLDER: a quoted rate within 2% of our planned CM rate counts as the same rate
PRICE_RANGE_BDT = (30.0, 120.0)  # PLACEHOLDER: quoted CM rates outside this range are flagged for a human, not dropped
WARN_DROP_PP = 0.05            # PLACEHOLDER: a drop of 5 points in the order's chance since the last forecast is a warning (research ask 19)
PAYMENT_TERM_DAYS = 30        # PLACEHOLDER: days after delivery the exporter pays a subcontractor (research ask 17)
PLANNED_SLACK_DAYS = 4
ROAD_CIRCUITY = 1.35            # ASSUMPTION
ROAD_KM_PER_DAY = 200           # ASSUMPTION
TRUCK_BDT_PER_KM = 60.0         # ASSUMPTION (research ask 6)
PCS_PER_TRUCK = 12_000          # ASSUMPTION (research ask 6)
USD_BDT = 122.0                 # ASSUMPTION: exchange rate, to confirm on the day
WEEKS_AT_RISK = 2               # order cancelled after 2 weeks late (demo email)
FIXED_COST_PER_FACTORY_BDT = 20_000.0  # ASSUMPTION: onboarding, QC visits, coordination
N_SIMS = 20_000
SIM_SEED = 7
MAX_FACTORIES = 5
UNPROVEN_CAP_PCT = 0.15
THIN_HISTORY_JOBS = 3
LOT_SIZE = 100
TARGET_P_MEET = 0.90
BUFFER_GRID = (0.0, 0.025, 0.05, 0.075, 0.10, 0.125, 0.15, 0.20, 0.25)  # ceiling 25% (SPEC.md D2)
PARTIAL_LOTS_DEFAULT = True     # SPEC.md D2: work finished by the latest ship date counts
DISTRICT_CAP_SHARE = 0.60       # SPEC.md D3: max share of allocation in one district (correlated shocks)
MAX_SINGLE_FACTORY_SHARE_OF_Q = 0.40  # "no hero" check on the demo order (PLAN.md §3)
