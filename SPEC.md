# SPEC: Bunon

The living specification. PLAN.md is the original plan. This file records what the system actually does and **why it changed**.

## Business rules (fixed)

- The buyer's deadline is fixed. Only quantities, factory choice and plans change.
- Success (since D12): the **good** pieces (after QC) delivered by the deadline must reach (1 − tolerance) × the subcontract quantity Q. Tolerance is a setting (placeholder 2%). Before D12: all on-time pieces ≥ Q.
- Compliance is a hard constraint: **RSC-covered OR a BSCI audit still valid on the buyer's deadline** (since D12; before: valid on the data date).
- Humans approve every decision. Nothing is sent automatically.
- The LLM explains and plans. It never invents or edits numbers.

Module contracts live in `bunon/schemas.py`. The optimiser formulation is in PLAN.md §5, with the changes logged below.

---

## Decision log

### D1: 14 Nov 2026: plan v2 accepted
Eight review changes; see PLAN.md "Changes in v2".

### D2: 15 Nov 2026: Day 2 checkpoint → recalibration, partial lots, material cost

**Checkpoint result (before), Day 1 calibration, commit `488ffde`:**

| Setting | Ours best P(meet) | Buffer | Baseline | Baseline + same buffer |
|---|---|---|---|---|
| As planned ("late = 0"), buffer ≤ 20% | 0.487 (S = 6) | 20% | 0.000 | 0.118 |
| "Late = 0", buffer ≤ 60% | 0.725 (S = 4) | 50% | 0.000 | 0.319 |
| Partial lots, buffer ≤ 50% | 0.952 (S = 4) | 40% | 0.000 | 0.724 |

Realised synthetic history: mean fill 0.79, 36% of jobs late, about 7.3 days late on average.
Cause: placeholder parameters that were too pessimistic, plus a fill model in which no job is ever delivered in full.

**Decisions (product owner):**
1. **Partial lots is the default** delivery model: work finished by the latest ship date counts. "Late = 0" remains a toggle for comparison.
2. **The buffer ceiling stays at 25%.** A 40% buffer is not commercially credible. Grid: 0, 2.5, 5, 7.5, 10, 12.5, 15, 20, 25%.
3. **Recalibrate fill and lateness to realism, not to the P(meet) result.** The values below were chosen and written here *before* regenerating. Whatever comes out is reported as is.
4. **Material cost** (fabric + trims, supplied by the exporter) is charged on every allocated piece, so buffer pieces carry their real price.

**Values chosen before re-running.** All are placeholders pending research, and **none is sourced**: they are engineering judgment about how a subcontractor that keeps getting work behaves.

| Parameter | Before | After | Why |
|---|---|---|---|
| Fill model | logit-normal, never 1.0 | **two-part:** a job is delivered in full with probability `p_full_i`; otherwise fill is logit-normal below 1 | Factories cut 3–5% extra to cover rejects, so delivering the full quantity is the normal outcome. A model that can never deliver in full makes any plan without buffer fail by construction |
| `p_full_i` (full-delivery probability) | — | sigmoid(N(1.0, 0.8) + 0.3·compliant + 0.15·z(size)): median about 0.73 | Most jobs from a factory you'd shortlist arrive in full; weak factories about 40–50% |
| Fill when short | sigmoid(N(2.2, 0.9)) for all jobs | sigmoid(2.2 + 0.3·z(reliability) + N(0, 0.5)): mean about 0.89 | A short delivery typically misses 5–15% (rejects, cutting problems) |
| Over-stretch | committed > 0.9 × true capacity → × U(0.75, 0.95); utilisation U(0.3, 1.1) | committed > **1.0** × true capacity → × U(0.85, 0.97); utilisation U(0.4, 1.0) | Factories mostly accept within their claims. A real shortfall only occurs when a job exceeds *true* capacity (about 15% of jobs, from over-declaration) |
| Eid month factor | × 0.90 | × 0.95 | The holiday is planned around; it costs a few days, not a tenth of the month |
| P(late), median factory | sigmoid(−1.0 …) ≈ 0.27 | sigmoid(**−1.6** − 0.6·z + N(0, 0.5)) ≈ 0.17 | A subcontractor near the exporter is chased daily; slipping on 1 job in 5–6 is plausible, 1 in 3 is not |
| Days late, when late | Gamma(1.5, U(2, 6)), ceil → about 7 days | Gamma(1.5, **U(1, 3)**), ceil → about 3.5 days | Typical slips are a few days; week-plus delays are the tail (shocks, catastrophes) |
| Monsoon | +0.10 P(late), +2 days | +0.05, +1 day | Not relevant to a December order; reduced so it doesn't distort the factory averages |
| Catastrophe rate | 2% of jobs | 1% of jobs | A fire or a long strike hitting one specific job is rare |
| Shocks (district 3%/month, national 2%/month, and their sizes) | — | **unchanged** | They are the correlated-risk story and were not part of the critique |
| Material cost (fabric + trims) | not charged | **180 BDT/piece** | Materials are about 60–70% of FOB for a basic knit tee: 0.65 × USD 2.40 × 122 ≈ 190 BDT. Rounded down; placeholder |
| Surplus buffer pieces | — | salvage value 0 | Conservative: the buffer price is its full cost |

**Expectation stated in review:** a non-zero plain baseline and a recommended buffer under 15%. If either fails, stop and report.

**After:** re-run on 15 Nov 2026 with the values above, unchanged after seeing results. Full tables in `CHECKPOINT_DAY2.md`.

Realised synthetic history (clean accepted jobs): mean fill 0.926; **47% delivered in full** (intended about 73% before the job-level effects); 24% late, by 4.2 days on average; 4.8% shock-tagged.
Why 47% and not 73%: over-stretch (about 15% of jobs), Eid months (about 17% of jobs) and shocks each turn an otherwise-full job into a short one. The Eid effect is the least realistic: a holiday should delay a job, not shorten it. **Noted, not changed.**
Model calibration on the holdout: 10.0% of jobs fall below p10 (target 10%). Predicted P(full) is 0.491 vs 0.483 observed. RMSE 0.072 vs 0.097 for naive.

| Setting (shocks on) | Baseline P | Baseline + b* P | Ours P | b* | Ours cost | Buffer price |
|---|---|---|---|---|---|---|
| Partial lots, S = 4 (default) | **0.033** | 0.892 | **0.913** | **20%** | 12.45M BDT | 2.06M BDT |
| Partial lots, S = 6 | 0.038 | 0.910 | 0.918 | 20% | 12.45M | 2.06M |
| "Late = 0", S = 4 | 0.033 | 0.615 | 0.699 (target not met) | 25% | 12.93M | 2.57M |

Frontier at S = 4 (ours / baseline + same buffer): 10% → 0.745 / 0.600; 12.5% → 0.832 / 0.723; **15% → 0.880 / 0.802**; 20% → 0.913 / 0.892.

**Against the stated expectation:**
- Non-zero plain baseline: **met, but tiny** (0.033).
- Recommended buffer under 15%: **not met** (20%). The best plan at 15% reaches 0.880.
- At equal buffer, factory choice adds +0.08 at 15% and +0.02 at 20%. Most of the gain at the recommended buffer comes from the buffer itself.
- The recommended plan puts 65% of the volume in one district (ashulia_savar), because the MIP does not see correlated shocks.

**Status:** stopped for a product decision, per instruction 5. Thin UI and deploy are not started.

### D3: 15 Nov 2026: implementation fix, district cap, one re-run

**Decisions (product owner):**
1. The "buffer < 15%" expectation was a rule of thumb and is **dropped as a gate**. The 25% ceiling and the 0.90 target stay.
2. **Implementation fix against a pre-stated value:** Eid was implemented as a *quantity* loss (× 0.95), but D2 states "it costs a few days". It is now a **delay of 2–4 days, added only to jobs that were already late**. D2 also says the holiday "is planned around", and adding it to every Eid-month job would have raised late jobs from 24% to 38%, against D2's "1 in 5–6" intent. This is the same pattern as the monsoon effect.
3. **District cap on by default for our optimiser:** at most 60% of the allocation in one district. Reason: the optimiser ignored correlated district risk that the simulation models. The baselines stay naive (no cap).
4. One re-run, reported without further changes. **No more calibration changes until research values arrive.**

**On "~73% of jobs delivered in full":** D2 states 0.73 as the **median per-factory P(full) before job-level effects**, and the generator now matches it (median 0.747). **Overall, 56% of jobs are delivered in full**, because the pre-stated over-stretch (~15–18% of jobs), shocks (~5%) and catastrophes (1%) turn full jobs into short ones. Reaching 73% *overall* would need a median per-factory P(full) of about 0.97, which contradicts D2's "weak factories about 40–50%". The reliability mean was therefore **not** changed. If the intent was 73% overall, that is a calibration change for when research arrives.

**Before (D2) → after (D3)**, S = 4, partial lots, shocks on:

| | D2 | D3 |
|---|---|---|
| History: share of jobs in full / mean fill / late / days late | 47% / 0.926 / 24% / 4.2 | 56% / 0.934 / 24% / 4.6 |
| Model: below p10 / P(full) pred vs obs | 10.0% / 0.491 vs 0.483 | 8.3% / 0.592 vs 0.590 |
| Baseline P / cost | 0.033 / 10.27M | 0.046 / 10.27M |
| Baseline + b* P / cost | 0.892 / 12.33M | 0.895 / 12.33M |
| **Ours** P / b* / cost / buffer price | 0.913 / 20% / 12.45M / 2.06M | **0.914 / 20% / 12.42M / 2.05M** |
| Ours district shares | ashulia_savar 65%, gazipur 35% | **ashulia_savar 60%** (at the cap), gazipur 40% |
| Baseline + b* district shares | — | ashulia_savar 77%, gazipur 23% |

**Equal-reliability comparison** (smallest buffer at which the naive baseline reaches our P; search allowed up to 60%):

| Lot model | S | Ours: buffer / cost | Baseline to match: buffer / cost | Ours saves |
|---|---|---|---|---|
| Partial lots | 0 | 25% / 12.99M | 32.5% / 13.61M | 0.62M |
| Partial lots | 2 | 20% / 12.48M | 27.5% / 13.10M | 0.62M |
| **Partial lots** | **4** | **20% / 12.42M** | **22.5% / 12.61M** | **0.19M** |
| Partial lots | 6 | 20% / 12.45M | 22.5% / 12.63M | 0.18M |
| "Late = 0" | 4 | 15% / 11.98M (P 0.665) | 35% / 13.89M | 1.91M |

**Reading:** at the default setting, reliability-aware allocation saves 2.5 points of buffer and about 0.19M BDT (1.5%) for the same P(meet). The gap grows with tighter slack (0.62M at S ≤ 2) and is large under the strict "late = 0" view (1.9M). Most of the protection still comes from the buffer itself, and that is the honest pitch: **"we price the buffer and spend less of it"**, not "we pick magic factories".
Every plan uses only Ashulia/Savar and Gazipur factories, because they are closest to the Gazipur delivery point. Re-allocation after the largest factory (F2184) declines: P 0.911, +27,548 BDT.

### D4: 15 Nov 2026: LLM layer and the full walk-through (Days 3–4)

- **LLM:** `gemini-3.5-flash-lite` via `google-genai` 3.3.0, chosen from the current docs (see PROMPTS.md). The project was not eligible for the free tier, so a paid key was used (about 10 calls in total). The public app runs **offline** and replays cached answers. A new email on the public app goes to the manual order form; live mode needs `BUNON_LLM_MODE=live` and a key.
- **Locked re-plan:** when a factory declines on day k, factories that already confirmed keep their quantity as a **lower bound** (they may be asked for more, never less) and keep their original production window. New factories start on day k, so their window is k days shorter. The deadline does not move. On the demo order the locks do not bind: the re-plan matches exclude-and-re-solve exactly (P 0.911, +27,548 BDT, F1856 added).
- **Human in the loop:** the order is confirmed by a human after intake. The plan and the re-plan each have Approve / Reject, logged in `data/runtime/decisions.db` (gitignored, ephemeral on the host) with the acting **role**, never a name. Approval unlocks a **draft** PO text download; nothing is ever sent.
- **UI at narrow widths:** the funnel shows as two rows of three, and the approval buttons were widened.

### D5: 15 Nov 2026: natural-language steering (Day 5 stretch 1)

- **What:** "Ask for a change" turns a manager's sentence into changes to the sidebar settings only: target, slack, max factories, unproven cap, district cap, excluded factories. The human sees "now → proposed" with their own words quoted, and applies the change or not. Every applied change is logged.
- **Guardrails:** the deadline, quantity and compliance are not in the schema, so a request like "move the deadline" is shown as "Not changed". Values must be quoted from the instruction and inside the slider ranges (tests in `tests/test_agent.py`).
- **What it showed (demo order, synthetic data):**
  - "No more than three factories, new factories under 10%" → no plan within the 25% buffer ceiling reaches 90%; the best is 17.5%. The app says so instead of hiding it. That shows the trade-off a manager is asking for.
  - "Don't use F2184, plan 6 days of slack" → ours 92.7%; the naive rule needs a 25% buffer (+380,636 BDT) to match.
- New controls: a max-factories slider and a district-cap slider (100% = no cap) replace the on/off toggle. The defaults are unchanged, so the cached memos still apply. Checked at a 480 px content width: no metric or button is clipped.

### D6: 17 Nov 2026: reframe of the AI role, item 1: factory replies

**Decision (product owner):** the AI role was too thin (extracting stated fields, filling a memo). Reframe: the optimiser does the numbers; the LLM handles unstructured language and chooses which tools to run. Build in order, stopping after each: (1) factory reply parsing, (2) disruption from news text, (3) a tool-calling agent, (4) steering, which already exists (D5). Items 3 and 4 are cut before deploy or tests.

**Item 1, done:**
- Replies in English, Bangla or Banglish → accept / reject / counter, with quantity, delay and conditions, each with a verified quote (PROMPTS.md A2b). The code settles the final decision.
- **A counter changes the plan:** the stated quantity is locked exactly, and a stated delay of d days cuts that factory's slack by d. A reject is a locked re-plan.
- 4 demo replies in `data/demo/factory_replies.json` (1 English, 2 Banglish, 1 Bangla). All 4 were classified correctly live, and all answers are cached.
- What the replies showed, on synthetic data:
  - Losing 5,300 pieces at F2184 (→ 9,000) or a 5-day slip at F1064 drops P(meet) below 90% (0.864 / 0.883). The re-plan **cannot recover**, because the 5-factory limit (and, for the delay, the Ashulia/Savar district cap) binds.
  - The memos now lead with that and recommend escalating to the buyer.
  - A full rejection (F2214) is recoverable: P 0.918, +57,619 BDT, because the freed factory slot lets a new factory in.
- Fixed on the way: the re-plan's reported buffer is now the actual over-allocation, not the solver's grid value.
- Tests: 102 (13 new).

### D7: 17 Nov 2026: item 2: disruptions from news text

- **What:** a headline or short news item (English or Bangla) → area, disruption type, duration, severity label and confidence, each with a checked quote (PROMPTS.md A2c). **Severity maps to simulation parameters only through the fixed `config.SEVERITY_TABLE`**; the LLM sets no numbers. The human can correct area and severity before assessing.
- **Impact:** the event is applied to every simulation draw (not sampled). The app shows (1) the current plan's P(meet) if it happens and (2) a plan made knowing about it, before any purchase orders go out, so no quantities are locked. That plan can be approved or rejected like any other.
- **Severity table (placeholders pending research):**

  | Severity | Output delivered | Share of days lost as delay | Default days |
  |---|---|---|---|
  | low | 95% | 30% | 2 |
  | medium | 85% | 60% | 3 |
  | high | 65% | 100% | 7 |

  The "high" row is harsh: a high-severity flood in Gazipur takes the current plan from 91.4% to 0.0%, because 40% of its pieces are in Gazipur. The numbers are honest under the table, but the table itself needs real values.
- **What the 3 demo items showed:** local events can be routed around for 100–160k BDT, by moving volume out of the district. A nationwide hartal cannot: the best plan reaches 49.1%. Bunon should say so early, and it does.
- Tests: 107 (5 new).

### D8: 17 Nov 2026: item 3: tool-calling analyst

- **What:** section 8, "Ask a what-if question". The LLM chooses among `run_simulation`, `solve_plan` and `compare_plans` (at most 6 calls) and answers with placeholders only. Every call (arguments, facts, errors) is logged on screen. Details and live results: PROMPTS.md A2d.
- **Division of labour:** the optimiser and simulation produce every number; the LLM handles language, chooses the tools and their arguments, and explains. Tool arguments are range-checked in code, the same ranges as the sidebar.
- **Offline:** each model step is cached by conversation hash; the 3 example questions replay with no key.
- **Worth showing judges:** for "can *any* plan reach the target during a nationwide hartal?", the model loosened all limits on its own initiative to test the claim, then reported that none does (about 49% at best).
- **Item 4 (steering into OptimizerParams)** already exists (D5); not rebuilt.
- Tests: 113 (6 new, `tests/test_analyst.py`, scripted fake provider): answer facts only; offline replay; 6-call limit; retry then template; bad arguments reported to the model; exclusion and cap respected.

### D9: 17 Nov 2026: live LLM on the public demo, with caps

- **Why:** offline-only meant any text that was not an exact cached example (or any example after a sidebar change) gave "LLM unavailable (CacheMiss)" in the reply, news, steering and what-if steps. Judges will type their own text.
- **What:** the hosted app runs with `BUNON_LLM_MODE=live`. The cache is still read first, so the scripted story costs nothing and works if Gemini is down. New text goes to Gemini within two caps (placeholders in `bunon/config.py`, overridable as secrets): **40 live calls per visitor session** and **400 per day for the whole demo** (UTC day, counter in gitignored `data/runtime/llm_budget.json`). One call = one provider request; a what-if question uses up to about 10, a memo up to 2. When a cap is hit, the step falls back exactly as offline (hand entry or template) and says why.
- **Limits of the guard:** the visitor count is per browser session, so a reload resets it; the daily cap is the real ceiling. The counter file resets when Streamlit Cloud restarts the container. Set a budget alert in Google Cloud as the backstop.
- **Caching change:** LLM steps are no longer in `st.cache_data`, which would have served one visitor's failed or capped attempt to everyone. They are kept per session; successful answers are shared through the disk cache. Plan and re-plan numbers stay in `st.cache_data`.
- **Secrets:** the key and settings go in Streamlit Cloud → app settings → Secrets; `app.py` copies the four names it uses into the environment. Never committed.
- Tests: 118 (5 new: `tests/test_budget.py`, one in `tests/test_analyst.py`): per-visitor cap, daily cap across visitors, cached answers never counted, capped analyst does not reach the provider, fake providers uncapped unless asked.
- **Found in the live check (18 Nov):** a new question, "What if Narayanganj floods for 3 days?", was answered live as "a flood lasting 2 days". The tool reported only the resulting delay (2 days), so the model, not allowed to write "three", cited the wrong fact. Fix: `run_simulation` and `solve_plan` now also report the event's length (`event_days`) and the number of affected factories (`n_affected`). Second fix: the checker rejected factory IDs that a tool had returned in a new plan (it only looked at fact keys), which pushed the Ashulia example to the template; IDs inside text facts now count as known. Two example questions were re-run live and re-cached (Ashulia: re-plan 91.7%, +162,720 BDT; hartal: same numbers as before, 10.9% → best 49.1%); the F2184 question was unchanged. Tests: 120.
- **Crash found by the user (18 Nov):** with max 3 factories and a 10% unproven cap, the plan reaches only 17.5%; when F2314 then declines, no re-plan covers the order (confirmed factories cannot be cut, the 3-factory cap leaves room for one late starter). The app showed the empty result as a plan ("approve the re-plan with 0 factories", 0 BDT) and crashed on the approval buttons. Fix: an infeasible re-plan (scripted decline, factory reply or news) now shows "No feasible re-plan", suggests loosening a sidebar limit or escalating, offers nothing to approve and makes no LLM call for a memo. Regression test in `tests/test_engine.py`.
- **Slider sweep (18 Nov):** every sidebar control at its ends, plus tight and loose combinations and each toggle off (20 settings), with every action clicked (plan, approve, scripted decline, 4 replies, 3 news items, what-if, steering), offline. No crashes. One misleading screen fixed: with max 1–2 factories no plan exists at all, and the page said "showing the most likely plan" over an empty plan; it now says "No feasible plan", why, and what to loosen, and stops there.
- The sweep is now a test: `tests/test_app_sweep.py`, 20 settings, opt-in with `pytest -m sweep` (several minutes; the normal `pytest -q` skips it). It runs offline and writes the decision log to a temporary file (`BUNON_DECISIONS_DB`), so it never touches the real log.

### D10: 18 Nov 2026: release check (Day 6)

- **Clean clone:** `git clone` from GitHub into a new folder, new Python 3.11 venv, `pip install -r requirements-dev.txt` (86 s), no `.env`, no API key, **no `PYTHONUTF8`**. `pytest -q`: 116 passed, 5 skipped (all five need `data/raw` or `data/private`, which are not published, as intended). Sweep cases `default` and the unproven-cap cases: passed. Cold start of the app: first screen about 1 s, "Confirm order" to plans and memo 4.2 s; headline numbers unchanged (naive 5%, naive + buffer 89%, Bunon 91%).
- **Privacy scan:** every file in the clean clone (99 files, including every text cell of `bunon.db` and the cached LLM prompts and answers) checked against the private raw export: 3,048 factory names, 3,214 os_ids, 3,139 addresses. **0 matches.** No `data/raw`, `data/private`, `data/runtime` or `.env` in the clone. The scan printed only counts.
- **Live app (awake), new visitor:** first screen 6.1 s, email 0.5 s, "Confirm order" to plans and memo 6.1 s, no errors. Waking after a quiet period: about 30–40 s (observed 18 Nov).
- **README:** results table, how the AI is used, full feature status and the release check. All README numbers recomputed from code before writing (4.6%, 89.5%, 91.4%, 12,417,585 BDT; 22.5% / +192,021 BDT to match; decline 91.1% / +27,548 BDT; 231 candidates).

### D11: 18 Nov 2026: UI refresh (demo login, welcome page, theme, navigation)

- **Scope:** `app.py`, `.streamlit/config.toml`, `assets/hero_sewing.svg` and the sweep test only. No engine change (`data_gen`, `reliability`, `optimizer`, `simulation`, `agent` untouched).
- **Demo login:** a landing page with prefilled demo email and password and a primary **Continue as demo exporter** button (one click). Nothing is checked or stored: the login only sets `authed` in `st.session_state`. The page says "Demo access. No account needed." Logout clears the session (except the anonymous live-call counter id) and returns to the login page. A browser reload also starts a new session, so it returns to the login page too (one click to get back in).
- **Welcome page:** hero with an original SVG illustration of garment workers at sewing machines (credit shown, recorded in DATA_PROVENANCE.md §4; 6.1 KB), the five-step "How to use Bunon" guide matching the app flow, and **Start a new order**.
- **Theme:** light base, one accent (deep indigo #3730A3), dark grey text (#1F2937), 17 px base font for projectors, rounded cards with soft shadows (metrics, bordered containers, step cards). Base theme in `.streamlit/config.toml`, the rest in one CSS block (`THEME_CSS`). Synthetic badges kept, plus a "Synthetic data prototype" badge on every page.
- **Transitions:** CSS only: 250 ms fade-in on content and cards, hover lift on cards and buttons; all switched off under `prefers-reduced-motion`.
- **Navigation:** the sidebar lists the eight steps as links to anchors on the step headers, plus **Welcome** and **Log out**.
- **Checks:** unit tests 121 passed; the sweep test now logs in, starts an order, runs every action and logs out at 20 settings; story walked with no API key in live and offline mode (no errors; cached memo; new text falls back to hand entry).
- **19 Nov 2026 addendum: redesign after review.** The first theme read as generic (emoji brand, indigo pills, shadows, hover lift, numbered circles). Replaced with a restrained business look: Inter font, slate text (#0F172A), one deep-navy accent (#1E3A5F), flat white panels with hairline borders (6 px radius, no shadows), uppercase small labels, a "B" wordmark instead of the emoji. Hover now only darkens borders (no lift); the fade-in stays (220 ms, opacity only); both off under `prefers-reduced-motion`. Login: the photo fills the window behind a dark overlay, white sign-in card on the right, credit in the corner. Welcome: a photo banner with the greeting, then five flat "STEP 01-05" panels. The synthetic badge is kept on every page (outlined amber label). Chart colours follow the palette.
- **Photo:** the user asked for a real photo of workers at sewing machines. The reference photo they shared had no known licence, so it is not used. Chosen instead: "Working conditions of Garment workers in Bangladesh" by Fahad Faisal, Wikimedia Commons, CC BY-SA 4.0 (credit with author, licence and source links shown on both pages; resized copy shared under the same licence; see DATA_PROVENANCE.md §4). The app falls back to the original SVG if `assets/factory_floor.jpg` is missing.

### D12: 26 Nov 2026: interview inputs, good pieces within a tolerance, QC, January order (PLAN_V2, 26–28 Nov)

**Context:** PLAN_V2.md was approved on 26 Nov (trust-layer direction; decisions listed at its top). This entry is the first milestone: the interview inputs and the new success rule, before the app is restructured around the order timeline. Interview: one anonymised expert (DATA_PROVENANCE.md §6), single source, so every number stays a labelled placeholder.

**Changes:**
- **Success rule:** P(good pieces delivered by the deadline ≥ (1 − tolerance) × Q). Tolerance in `OptimizerParams.tolerance_pct` (default `DELIVERY_TOLERANCE_PCT` = 2%, placeholder); each plan carries `min_good_qty`. UI slider "Accepted shortfall".
- **QC:** synthetic history gains `qc_rejected_qty` and `lot_rejected` (separate random stream: every earlier synthetic value is unchanged; verified by comparing the old and new DB). The reliability model (`eb-3`) learns a per-factory defect rate (empirical Bayes, shrunk to the pooled mean) and a whole-lot rejection chance (Beta-Binomial). The simulation draws both; a rejected lot counts as 0 good pieces. The optimiser's expected yield `q_effective` includes the good share.
- **Prices on a CM basis:** the subcontractor is paid cut-make only; the exporter supplies fabric. CM 60 BDT and material 76.5 BDT per piece, both **placeholders derived by Bunon** from the interview's per-set sewing price and per-kg fabric price (the interviewee stated neither per-shirt figure; calculation in DATA_PROVENANCE.md §6.1), charged on every piece made (was 180). Correction to PLAN_V2 audit item 6(f): the cost model was already CM-shaped (material was charged as exporter-supplied); only the values were off.
- **Loss on failure** is a manager input (`OrderConstraints.loss_on_failure_bdt`, sidebar number field), no longer computed from the email's penalty clause. Default placeholder 4,400,000 BDT (≈ the old two-week penalty, so the optimiser's risk weight is about where it was).
- **Safety margin** (`min_buffer_pct`, default 0%): a floor on the buffer the search may pick. Bunon can still recommend a larger buffer.
- **January order:** order date (planning day 0) 3 Jan 2027, buyer deadline 31 Jan 2027 (was 20 Nov → 20 Dec 2026). `DATA_AS_OF` (20 Nov 2026) is now separate from the planning date `AS_OF`. Demo email: PO NB-2701, "no later than 31 January 2027". The window is 2 days shorter (28 vs 30 days).
- **Compliance at the deadline:** a BSCI audit must still be valid on the deadline. On this order the candidate count goes from 231 to **221** (shorter window and the stricter rule together).
- **Bug fix (since D7): event re-plans counted the event's delay twice** (once by cutting slack in the optimiser's view, again in the simulation), and also cut capacity by the output factor. Now `optimizer.search_with_events` optimises on the adjusted view but scores every plan like the current one (original slack, event applied once), and capacity shrinks only for days lost beyond the slack. Used by the news step and the what-if `solve_plan`. The app now says when keeping the current plan is at least as good ("Do not re-plan for this event alone").
- **Demo fixtures aligned with the new plan:** the 4 demo replies now name the new plan's quantities, and the Bangla reject is from F0824 (F2214 is no longer in the plan). These are interim; the hand-written personas (`data/demo/personas.json`, format committed) replace them. **F2184's Banglish counter (9,000 of 12,400) now has no feasible re-plan:** with the other four factories locked, Gazipur would hold 62.6% of the pieces (cap 60%) and the 5-factory limit leaves no room for a new one. The app says "No feasible re-plan"; the README demo path uses F1064's delay counter instead.
- Sweep hardened: it now fails if intake is not cached or the plan section does not render (it had passed hollow when the email changed). The infeasible re-plan case moved to a unit test (decline on day 12 with max 4 factories), since with the January window max 3 factories has no plan at all.

**Before → after on the demo order** (seed 42, 20,000 simulations, target 90%, defaults):

| | Before (Dec order, D10) | After (Jan order, D12) |
|---|---|---|
| Candidates | 231 | 221 |
| Naive: declared capacity + lowest price | 4.6% | 1.2% |
| Naive + the same buffer | 89.5% (20%) | 77.8% (25%) |
| **Bunon** | **91.4%** (20% buffer, 12,417,585 BDT) | **87.5%** (25% buffer, 8,237,537 BDT): **below the 90% target** |
| Naive rule, buffer to match Bunon | 22.5%, +192,021 BDT | 32.5%, +250,477 BDT |
| Largest factory declines on day 3 (locked re-plan) | 91.1% | 84.0% (F1856 declines) |
| News: Gazipur flood (high) | current 0% → re-plan 83.0% | |
| News: nationwide hartal (medium, 2 days) | current 52.3%; best new plan 41.9% → app advises keeping the current plan | |

Costs fell because material dropped from 180 to 76.5 BDT per piece (the CM rate rose from 30 to 60).

**Why Bunon now misses 90% (attribution, same January order, 25% buffer ceiling):** without QC, 90.2% at tolerance 0 and 91.8% at 2%. With QC defects only: 91.4%. With whole-lot rejection only: 88.5%. With both: 87.5%. **The whole-lot rejection placeholder (about 2% per lot, five lots) is the main cause:** one rejected lot of ~13,000 pieces outweighs the 25% buffer in about one run in ten. This is the most sensitive placeholder in the model and needs a real figure from the interview. It was **not** tuned to restore 90% (project rule: calibrate to realism, not to results).

**Tests:** 137 (from 121): `tests/test_quality.py` (12, incl. the hash-seed check below; good pieces vs tolerance, lot rejection, no-QC fallback, plan threshold, QC learnt from history, compliance at the deadline, loss as manager input, safety margin, January dates, event re-plan scoring, event capacity), `tests/test_personas.py` (4). Changed expectations: January dates in the intake test, the new reply quantities, and the infeasible re-plan case. Sweep: now 24 settings (adds tolerance 0% and 5%, safety margin 25%, loss 0), offline, with the cache refreshed live (about 20 calls on fictional text).

**Doc fixes (audit item 6):** README decisions range and results; PROMPTS.md tier wording (Gemini 3.5 Flash-Lite has a free tier per Google's docs; this project has used a paid key since D4; the current key's tier is being checked); DATA_PROVENANCE.md §2 history description brought in line with the code (it still described the pre-D2 fill model and Eid as a quantity loss), duplicate section number fixed, interview logged as §6.

**Milestone review (fresh reviewer subagent, 26 Nov):** reproduced every number above and found no weakening of the no-numbers rule, the approval rule or privacy. Findings fixed before commit:
- **Blocker:** re-plan diffs were sorted by quantity only; the new plan has a tie (F0824 and F2184, 12,400 each), so the order followed Python's per-run hash seed and changed the re-plan memo prompt and its cache key. Under two of six seeds the offline demo fell back to the template. Now sorted by (quantity, factory id); a test runs the re-plan under three hash seeds, and an offline app walk under the two failing seeds hits the cache for every answer.
- `warm_cache` now warms the locked re-plan the app actually runs (it warmed the exclude-and-re-solve variant).
- The sweep covers the three new sidebar controls at their ends.
- `replan_from_reply` now includes the QC good share in its expected yield, like the other two places.
- RESEARCH_ASKS.md lists the new placeholders (items 11–15; whole-lot rejection marked the most sensitive).
- Nits: config cross-reference fixed; a plan mixing factories with and without a QC model now raises instead of silently dropping QC; `_fit_qc` returns no QC model when the history is too thin to estimate the spread.
- Not changed: news and what-if re-plans simulate each grid point twice (optimiser view, then re-scoring); acceptable at today's run time, to revisit with the rescue module.

**Open:** the nationwide-hartal case shows the optimiser minimises cost plus a risk penalty and does not maximise probability directly, so its best plan under a correlated national event can be worse than the current one; the app now says so. To revisit with the rescue module (PLAN_V2 §5).

### D13: 26 Nov 2026: order store, service layer, and the app around one order's timeline (PLAN_V2, 29 Nov – 2 Dec)

**Branch:** `v2` (main and the live app unchanged until the product owner approves a merge; first candidate: the thin loop around 4 Dec).

- **Order store (`bunon/store.py`):** SQLite with every table from PLAN_V2 §4 (orders, sourcing_rounds, messages, offers, allocations, progress_updates, forecasts, rescue_options, qc_records, payments, events, attributions, share_settings). `events` is append-only and is the order's timeline; each row carries the **story clock** (day 0 = order received, 3 Jan 2027) and a `source` (`platform`, `synthetic_history`, `simulated_persona`) so track records can later count platform evidence only. One store per visitor session (`data/runtime/sessions/<visitor>.db`, gitignored), so demo visitors never see each other's orders; restart deletes it.
- **Service layer (`bunon/service.py`, no Streamlit import, enforced by a test):** `PlanSettings` (the sidebar settings, frozen), `compute_plans` (was the app's `run_plans` body), `replan_after_decline`, `replan_after_reply`, `assess_news`, `analyst_toolbox`, `factory_record` (a factory's own record from the synthetic history, labelled so), and `OrderBook`: `confirm_order`, the story clock (`advance_to`, forward only), `propose` (once per plan id), `decide` (approve/reject; an approved plan supersedes the earlier approved one; also written to the decision log), `timeline`.
- **Roles:** exporter (owner / director, merchandiser, production manager, quality inspector) and factory (factory owner, floor supervisor), from PLAN_V2. The sidebar's demo role switcher replaces "Acting as"; only exporter roles can confirm orders or approve plans. Roles, never names.
- **App:** three views.
  - **Order timeline** (exporter, the demo): Day 0 · Order received (intake), Day 0 · Plan (headline, recommended plan, memo, approve), Day 3 · Follow-up (scripted decline, factory reply, news; each moves the story clock to day 3; preview until the sourcing and follow-up milestones), the "Ask Bunon" box, and the Timeline table of events.
  - **Show the maths** (exporter): funnel, reliability forecast (now with each factory's QC defect rate), plans compared and the buffer curve, and steering ("Ask for a change"), which moved here per the 26 Nov decision.
  - **Factory app** (factory roles): a phone frame on the laptop with the factory's inbox (empty until the sourcing milestone; nothing is ever sent automatically) and its own record from the synthetic history.
  - The planning settings moved into a collapsed sidebar expander (rendered for every role, so switching roles does not reset them).
- **Unchanged behaviour:** the engine, the prompts and every cached answer; the old demo path (read email → confirm → plan → memo → approve → decline → re-plan → reply → news → what-if) runs in the new layout. Approvals now also land on the order's timeline.

**Tests:** 148 (from 137): `tests/test_service.py` (11: no Streamlit import, every PLAN_V2 table, roles and safe session paths, compute_plans equals the engine, order lifecycle on the story clock, approval supersedes, unknown roles refused, factory record from synthetic history). The sweep follows the new layout: login → timeline → every action → the timeline records the confirmation and (when a plan exists) the approval on day ≥ 3 → Show the maths → steering → the factory app as "Floor supervisor" → logout.

**Milestone review (fresh reviewer subagent, 26 Nov):** no blockers. It verified that the engine and prompt inputs are unchanged from 252ceed and that every scripted LLM answer (intake, both memos, 4 replies and their re-plan memos, 3 news items, 3 what-if questions, 2 steering examples) still comes from the cache offline. Fixed before commit:
- **Roles enforced in the service, not only the UI:** `confirm_order`, `decide` and `record_steer` raise `PermissionError` for factory roles (tested).
- **A re-confirmed order (or a new login) starts again on day 0:** each confirmation is a new order id, and logout now deletes the session's store, as Restart does (tested).
- **Steering lands on the timeline** (`settings_changed` event with the role) via `OrderBook.record_steer`.
- **More order logic moved into the service:** building the confirmed order from the intake (`order_from_intake`) and the reply's checked quantity and delay (`reply_terms`).
- **After a deploy reload,** a stored `OrderBook` built from the old class is replaced (isinstance check).
- Nits fixed: order columns whitelisted in the store; the visitor id must be a 32-character hex id.
- Not changed: session stores are not cleaned up on the host apart from Restart and logout (ephemeral disk; to revisit); the order row keeps the settings at confirmation time; the LLM-step orchestration (memo, reply, news, what-if) stays in `app.py` as thin per-session wrappers around service and agent calls.

### D14: 26 Nov 2026: the thin loop, end to end (PLAN_V2, target 2 Dec)

**Branch:** `v2`. Placeholder persona text (developer's stand-in, flagged `placeholder: true`) until the team's hand-written personas replace it.

**The loop on the order timeline** (each step is a section; a human approves every message and plan; nothing is sent automatically; "sent" means shown in the factory's in-app inbox):
1. **Day 0 · Plan** (unchanged) → approve.
2. **Day 0 · Sourcing round:** the plan's five factories for their planned pieces, plus the best proven factory outside the plan (by forecast deliverable pieces) as a standby for its forecast capacity: F1856, F1064, F0824, F2184, F0288 and F2829. Request drafts are **fixed templates** in English, Banglish or Bangla (the persona's language); every number comes from the plan. Approve and send.
3. **Day 2 · Replies and offers:** the simulated factories answer (persona fixture). Each reply goes through the existing reply parser (quote-checked pieces and delay; the code settles accept / reject / counter). Stated prices are shown as quoted conditions; reading them as numbers is the offer-parser milestone.
4. **Day 2 · The split:** `loop.split_from_offers` re-optimises over the factories that said yes, each capped at the pieces it offered (or was asked for) and never above our forecast capacity; a stated delay cuts its slack; decliners are excluded. Owner approves.
5. **Day 12 · Daily update and warning:** a new LLM task, `update_v1` (`agent.parse_update`, same quote rule: pieces finished, days late, reason). `loop.forecast_after_update` projects the factory from the rate seen since production started (the day the split was agreed, day 2, plus its setup days), minus the stated delay, until its ship-by day, and re-simulates the order with that projection taken as certain; `loop.last_rescue_day` gives the latest day (never in the past) a factory outside the plan could still make the shortfall. The warning text is a fixed template over these numbers.
6. **Day 12 · Rescue:** `loop.rescue_options`: (a) move the shortfall (`loop.rescue_move`: the late factory locked at what it can make, taken as certain; confirmed factories keep at least their pieces and stay capped at what they offered; factories outside the round can join but start late), (b) accept the shortfall, offered only if the expected good pieces still meet the tolerance, (c) tell the buyer. A human chooses; the move is approved as a new allocation (a rejected move can be chosen again); rescue requests (template) are approved and sent; the simulated factories answer (day 13) and their replies are read by the reply parser.
7. **Day 26 · Receive and QC:** the quality inspector (only that role, enforced in the service) records received, rejected and lot-rejected pieces per factory, pre-filled from a scripted QC outcome (shares in the fixture, simulated) applied to what each factory can make (a late factory at its projection); invalid input is refused. The QC row keeps the delivery day (24–26) for the on-time check; the event sits on the story clock.
8. **Track record from this order:** per factory, from platform events only: answered, decision, delay reported, delivered on time (QC on or before the day goods are due at the exporter), QC pass rate.

**What a judge sees at default settings (seed 42; simulated factories with placeholder text):** first plan 87.5% → split from offers **84.1%**, below the 90% target, and the app says so (F0824 declines; F2829 in with 9,900) → F1064's day-12 update ("3,500 ready, 2 days late": 700 a day against 1,092 planned) → projected 9,800 of 13,100, **3,300 short** → chance **81.8%**, last day to rescue **day 16** → move the shortfall to F2829 (+3,300, within its offer of 15,200): **85.6% for +33,757 BDT**; "accept the shortfall" is also allowed (expected good pieces 51,719 ≥ 49,000) at 81.8% → QC on day 26 → F1064 delivered late (day 26 after a 2-day delay); the other four on time; QC pass 96.9–99.1%.

**Engine and store:** `bunon/loop.py` (pure, no LLM); `OrderBook` gains `draft_round`, `approve_round`, `receive` (persona messages become inbound messages, `source='simulated_persona'` on the timeline), `record_offer`, `offer_terms`, `record_update`, `record_forecast`, `choose_rescue`, `send_message`, `record_qc` and `track_record`; `Store` gains checked generic inserts for the loop tables. The persona fixture gains a sixth persona (the standby factory), a `placeholder` flag per message and a scripted `qc_script`.

**Moved:** the scripted decline, the demo replies and the news what-ifs now sit under **Show the maths** ("What-ifs on the first plan") and no longer move the story clock.

**Fixed while building:** the forecast and its rescue options are computed as of the update's own day; recomputing them on a later story day changed the plan after the rescue was approved.

**Milestone review (fresh reviewer subagent, 26 Nov):** reproduced every number, confirmed no LLM-written numbers, service-level role checks and a fully cached offline walk (identical under three hash seeds). Fixed before commit:
- **Blocker: the factory app showed unapproved request drafts in the factory's inbox.** The inbox now shows only messages a human approved and sent (or the factory's own), for the current order.
- **Production start:** the forecast assumed production from day 0; it now starts when the split is agreed (day 2) plus setup days. With that, a day-9 update came too early to judge, so the scripted update moved to **day 12** and its simulated figure to 3,500 pieces (placeholder text; changed for the story, as PLAN_V2 §7 allows for simulated personas, never the engine).
- **The move option is now scored like the forecast** (`loop.rescue_move`): the late factory's projection taken as certain, confirmed factories capped at what they offered (the earlier version used `replan_from_reply`, which ignored offer caps and asked F1856 for more than it offered: 87.8% for +371,500 BDT then, 85.6% for +33,757 BDT now).
- QC pre-fill uses what a late factory can make; invalid QC input is refused instead of crashing; a rejected move can be re-chosen; updates from factories no longer in the split are ignored; rescue replies are parsed.
- **Row ids are scoped to the order** (a re-confirmed order no longer takes over the previous one's rows); messages carry a `kind`, and the app selects by kind (older stores get the column added); QC, rescue choice and messages are idempotent.
- Nits fixed: the last rescue day is never in the past; a failed parse shows as "unreadable", not "not answered"; split and rescue approvals no longer show the "download the drafts" text; PERSONAS_GUIDE says six personas and warns that changed text needs a cache re-warm; the placeholder test now checks tagging, so un-flagging a message does not fail it.
- **Found by the full sweep after the review:** `app.py`'s module-reload list (the Streamlit Cloud hosting quirk) did not include the new `loop` module, so after a code change it kept the old `BufferPoint` class and pydantic rejected the rescue plan. `loop` is now listed, and a test checks that every `bunon` module the app uses is in the list.
- Not changed: `last_rescue_day` may name a factory that was never asked (it answers "until when could anyone still make this", not "who will"); the planner's capacity windows still start on day 0 (slightly optimistic against a day-2 start; to revisit with the offer parser).

**Parser findings on the placeholder text (all cached):** every offer and the update parse to their answer keys except F2829's standby reply ("…Rate 60 BDT per piece"), classified *counter* where the key says *accept*: a rate stated in answer to "your rate" is not a counter-offer. Harmless in the split (counter and accept are treated alike for capacity), but it goes into the offer-parser work (price as a quoted number, decision rules).

**Not yet (later milestones, as planned):** LLM-written drafts and explanations (templates for now), price as a number, several updates per factory, attribution of delay cause, the exporter's payment record, persona text from the team.

**Tests:** 164 (from 149): `tests/test_loop.py` (14, incl. move within offers, placeholder tagging and order-scoped rows; sourcing rule, draft numbers only from the plan, split never above an offer and without decliners, forecast arithmetic, last rescue day earlier for a bigger shortfall, accept-shortfall only within tolerance, update parser quote rules and offline fallback, the loop in the order book with role checks and the track record, placeholders flagged and covering the round). The sweep walks the whole loop at every setting (and to the track record at defaults), then the what-ifs under Show the maths. Cache: 10 new answers (6 offer replies, the update, 2 rescue replies, plus the superseded day-9 update), replayed offline under three hash seeds.

### D15: 26 Nov 2026: the exporter's payment record (PLAN_V2 cut b)

**Why:** the track record is two-sided (PLAN_V2 §0): factories should see whether an exporter pays on time, from platform records only.

**What:** `OrderBook.amounts_due` (per factory with recorded QC: good pieces × the CM rate of the approved allocation, due `PAYMENT_TERM_DAYS` = 30 days after the delivery day, a PLACEHOLDER, research ask 17), `record_payment` (exporter roles only, paid on today's story day, once per factory, event `payment_recorded`) and `exporter_record` (payments, paid on time, average days late, computed only from the `payments` table). The app shows a **Payments** section after the track record. The amount is computed, never typed and never from an LLM; a rejected lot is owed nothing (0 good pieces; whether a rejected lot is paid for at all is part of research ask 13).

**Numbers:** no engine number changes; no prompt changes; the cache is unaffected.

**Tests:** 166 (from 164): the amount is good pieces × rate with the due day; only exporters pay, once, and the on-time rate and days late recompute from the rows. The default sweep case now records the payments.

### D16: 26 Nov 2026: delays and stated causes counted by code (PLAN_V2 §0 item 2)

**Why:** "notices vague or repeated excuses" as an AI judgement is a fairness risk (it could penalise informal writing or Banglish). The AI only reads the stated cause with a quote (`update_v1`); code counts.

**What:** `track_record` gains `delays_reported` (updates with a verified delay), `delays_without_cause` (a delay whose cause did not pass the quote check) and `cause_repeats` (delays citing a cause already given on this order, compared case- and space-insensitively). The table says "No specific cause given" and "Same cause again", never "excuse". No engine or prompt change; cache unaffected.

**Tests:** 167: three delays (two "power cut", one without a cause) and one on-time update → 3 delays, 1 without a cause, 1 repeat.

### D17: 26 Nov 2026: the factory side in the phone view (PLAN_V2 milestone 5–9 Dec, tasks 2.1–2.2 of HANDOFF.md)

**What:** in the Factory app, a factory role (Factory owner or Floor supervisor) can answer a request it was sent (accept, counter-offer, decline; pieces it can make; days late; an optional message) and post a daily update (pieces finished, days late, reason). `OrderBook.factory_reply` and `OrderBook.factory_update` (factory roles only, checked in the service) store the numbers **as the factory typed them**: no AI reads them, so there is nothing to quote-check. The code still settles the decision with the reply parser's rule (`service.settle_decision`: a yes with fewer pieces or a delay is a counter; zero pieces is a decline). The first answer per factory stands; one update per factory per story day. Events carry `source='platform'` and the factory role.

**How the exporter sees it:** a factory that answered for itself gets no scripted persona reply (`receive` skips it); the offers table says "typed by the factory"; the daily-update section uses the latest update in the split, typed or scripted. If a factory is on track, the app says so, offers no rescue and goes on to QC (before this, a zero shortfall still showed "is behind").

**Limits:** the factory role is not tied to one factory (the demo picks the factory in a list); the exporter sees updates from day 12 on; one update drives the forecast at a time (HANDOFF task 3.1).

**Numbers:** none change at defaults (the scripted path is untouched); no prompt change; the cache is unaffected.

**Tests:** 170 unit (from 167): a reply needs a sent request and a factory role, and the first answer stands; a factory's own answer replaces its scripted reply and is a platform event; updates are stored as typed, once a day, and counted on the track record. New click-through `tests/test_factory_app.py` (`-m sweep`): F0824 accepts in the factory app instead of its scripted decline, the exporter's offers show it as typed, then F1856 posts an on-track update and the timeline goes straight to QC.

### D18: 26 Nov 2026: a factory's record across orders (HANDOFF task 4.1)

**What:** `OrderBook.factory_platform_record(factory_id)`: over every order in the visitor's store, the requests the factory was sent, how many it answered and took (accept or counter), deliveries checked at QC and the share on time, the QC pass rate (pieces-weighted) and the delays reported, computed from the platform rows through `track_record`. The Factory app shows it as **"My record on Bunon"** (labelled simulated) above the synthetic-history record, which stays separate. No engine or prompt change.

**Tests:** 172: two orders (one delivered on day 24, one on day 27, after the due day 25) → 2 of 2 answered, on time 50%, QC pass 2,950 / 3,000; an unknown factory has no record.

### D19: 26 Nov 2026: overtime ("surge") rescue option (HANDOFF task 3.3)

**What:** `loop.rescue_options` adds "Overtime at the same factory": the late factory makes `SURGE_SHARE` (15%, PLACEHOLDER) more a day at the rate seen over its remaining days (`Forecast.days_left`), never above the shortfall, at a `SURGE_PRICE_FACTOR` (1.25, PLACEHOLDER) premium on those pieces only; research ask 18. Its chance is re-simulated like the forecast (`loop._risk_with`, factored out of `forecast_after_update`; existing numbers unchanged, guarded by `test_published_demo_numbers`). Choosing it drafts an overtime request to the late factory (`loop.draft_surge_request`, a template in English, Banglish or Bangla whose numbers come from the forecast; message kind `surge_request`), sent only when an exporter approves it. QC pre-fill still uses the projection without the surge (the inspector enters what arrives).

**At defaults:** F1064 +945 with overtime (945 of 3,300 short): **83.1% for +11,692 BDT**, between accepting the shortfall (81.8%) and moving it (85.6%, +33,757 BDT).

**Tests:** 174 unit; the full 24-setting sweep passed on 26 Nov (25 click-throughs incl. the factory app); a new click-through chooses overtime, checks the draft stays a draft until approved, then sends it and goes on to QC.

### D20: 26 Nov 2026: the offer parser reads rate and ship date (`reply_v2`, HANDOFF task 2.3)

**Why:** offers carried prices only as free-text conditions, and F2829's standby reply ("Rate 60 BDT per piece", in answer to "your rate") was classified as a counter-offer (known issue from D14).

**What:**
- `agent.ReplyLLM` gains `price_bdt_per_piece` and `ship_date`, each with a verbatim quote; `REPLY_VERSION = "reply_v2"`; the prompt explains both (PROMPTS.md A2b). `validate_reply(..., planned_price)` checks the rate with `states_number` and the date with `states_date` (day first); a rate outside `PRICE_RANGE_BDT` (30–120, placeholder) is flagged for a human, not dropped.
- **Decision rule, in code:** a quoted rate more than `PRICE_MATCH_TOLERANCE` (2%, placeholder) above our planned CM rate for that factory makes a yes a counter; a counter whose only term is a rate at or within 2% of our planned rate becomes an accept. Our planned rate is the factory's synthetic CM rate, passed by the app (never shown to the LLM).
- Offers store `price_bdt_per_piece`, `ship_date` and their quotes; `OfferTerms.price`; `split_from_offers` prices a factory at its quoted rate; a ship date after the asked finish date becomes a delay in days (code) in `offer_terms`. The offers table shows the rate, our planned rate and the ship date.

**Live run (placeholder persona text):** all six offers match their answer keys in decision, quantity and rate: F1856 accept at 57 (planned 57.18), F2184 counter at 56 (planned 50.18), F2829 **accept** at 60 (planned 59.68; was counter), F1064, F0288 accept, F0824 reject. The four Show-the-maths demo replies keep their classifications.

**Numbers:** the split's allocation and every chance are unchanged (84.1% → 81.8% → move 85.6%, overtime 83.1%). The move's extra cost is **+34,813 BDT** (was +33,757): F2829's extra pieces are now priced at its quoted 60 BDT instead of the synthetic 59.68. The pinned test is updated.

**Cache:** 10 new answers under `reply_v2` (4 demo replies, 5 loop offers, F2829's rescue reply; F0824's decline has the same text and quantity as the demo's Bangla reply, so it shares that answer); replays offline under two hash seeds; the old `reply_v1` answers stay in the cache, unused. The default sweep case now asserts that no offer falls back to hand reading and that F2829 is an accept.

**Tests:** 179 unit (from 174): rate near our planned rate is not a counter, a higher rate makes a yes a counter, the asked rate is the one kept, ship dates day first, out-of-range rate flagged, quoted rates price the split and a late ship date is a delay. Full sweep: 26 passed.

### D21: 27 Nov 2026: AI-written messages to factories and the warning text (HANDOFF tasks 2.4, 3.2, 3.4)

**Why:** the request, rescue and overtime messages and the day-12 warning were fixed templates. PLAN_V2 §5 has the LLM write the words, with the numbers from code.

**What (same rule as the memo: the LLM writes no number):**
- `agent.write_message(kind, facts, language, template)` for `request`, `rescue` and `surge` (task `message_<kind>_<language>`, `message_v1`), in English, Banglish or Bangla (the factory's language). The facts come from code (`agent.message_facts`: pieces asked, finish-by date, GSM; extra pieces and the buyer's deadline). `validate_message`: `check_text` (no digits or English number words outside `{{key}}` placeholders, known keys only), no Banglish or Bangla number words (`textnum.bn_number_words`, at word edges, so "একটি" = "a/an" and "বিশেষ" = "special" are not flagged), the required placeholders present, no factory named, a word limit. One retry, then the deterministic template (`loop.draft_*`). The sourcing table, rescue and overtime drafts show "Written by: AI (checked)" or "template"; `messages.draft_of` records `llm` or `template`. A human still approves every message before it is sent.
- `agent.write_warning(facts)` (`warning_v1`): headline and explanation for the production manager from `agent.warning_facts` (the forecast and the last rescue day). Required placeholders: pieces done, the stated delay, the projection, the shortfall, the chance after the update and the last rescue date; vague amounts ("some", "a few", "several") are rejected, so the text cannot dodge a number. It must not choose a rescue option. The level is set by code (`loop.warning_level`: on track / watch / below target), shown next to the text. Template fallback: the previous fixed text, now in placeholder form.
- First live walk: the warning said "has finished some pieces and reports a delay of a few days"; that passed the digit check but hid the numbers, which led to the required-facts and vague-word rules. F0824's Bangla draft first fell back to the template because "একটি" (a/an) contains "এক" (one); "ek"/"এক" are now left out like English "one".

**At defaults (cached):** six request drafts (four English, Banglish for F1064 and F2184, Bangla for F0824), F2829's rescue request (3,300 pcs by 31 Jan 2027), F1064's overtime request (945 more, 10,745 in all), and the warning ("F1064 reports completing 3,500 pieces and projects a delay of 2 days … projected 9,800 … shortfall 3,300 … 81.8% … until 19 Jan 2027"). No engine number changes.

**Tests:** 188 unit (from 179): AI drafts render only plan numbers; five rule breaks (digit, Banglish number word, missing placeholder, named factory, unknown key) fall back to the template; Bangla/Banglish number words at word edges; an offline miss drafts with the template and `draft_round` records the source; the warning cites only forecast facts, falls back on a literal number or a vague amount, and the level is code. The default sweep case asserts all six drafts are AI-written from the cache and the warning is a cached LLM answer. Full sweep 26 passed; replay checked under two hash seeds.

**Not done:** an "explain the warning" step for other days or several updates (task 3.1), and the persona text from the team (the drafts do not depend on it).

### D22: 27 Nov 2026: forecast from several updates; a warning on a drop between updates (HANDOFF tasks 3.1, 3.2)

**Why:** the day-12 forecast used only the last update that arrived. If a second factory typed an update in the factory app, the first factory's update was dropped, and an on-time update could hide a late one (the factory-app test showed "on track" while F1064 was 3,300 short).

**What (all code, no LLM number):**
- `loop.Update(factory_id, pieces_done, delay_days, day)`, `loop.latest_updates` (the latest per factory) and `loop.forecast_from_updates(world, b, point, cands, updates)`: each factory with an update is projected from its latest one with the same arithmetic as before. All the projections are taken as certain **together** (`_certain` takes several ids, `_risk_with` takes `{factory: pieces}`), and the order is simulated once. The result is one `Forecast` per updated factory, the one furthest behind first. Each forecast carries the joint chance and the others' projections (`Forecast.others`, `.projections`, `.order_shortfall`). `forecast_after_update` is now the one-update case of it.
- Rescue options use the same footing. `rescue_move` locks every updated factory at what it can make; overtime and "accept the shortfall" are scored with all updates; the last rescue day uses the order-wide shortfall.
- `OrderBook.updates(order_id)` turns the recorded updates (typed, or read under the quote rule) into `Update`s; a delay stated with an offer is not an update. `OrderBook.previous_p(order_id, day)` gives the order's chance at the latest forecast before that day.
- A drop between updates triggers a warning: `loop.chance_dropped` / `warning_level(fc, target, prev_p)`. A fall of at least `config.WARN_DROP_PP` = 5 points (PLACEHOLDER, research ask 19) since the previous forecast from updates is "watch" (or "below target") even with no shortfall. A rise is never a warning.
- The warning text: `agent.warning_facts(..., prev_p)` adds `warn.order_shortfall` and `warn.others` with several updates, and `warn.p_prev` after an earlier forecast. These are required placeholders when present and left out otherwise, so the one-update prompt and its cached answer are unchanged.
- The app reads every factory's latest update, shows a table of the projections when there are several, and states the drop in a caption.

**Numbers (defaults, unchanged):** F1064 alone (3,500 done, 2 days late) projects 9,800 pieces, 3,300 short; the order's chance goes from 84.1% to 81.8%, and the move rescue gives 85.6%. **Example with two late factories** (not in the scripted demo): F1856 at 4,000 done and 3 days late projects 9,333 pieces (3,867 short, 79.7% alone). Together with F1064 the shortfall is 7,167 and the joint chance is 69.1%, below either one alone. No move plan is feasible under the current limits, overtime at F1856 gives 75.9%, and accepting the shortfall is no longer within tolerance.

**Tests:** 196 unit tests (from 188):
- one update through the multi path equals the old forecast, with the published 9,800 and 81.8%
- shortfalls add and the chance is joint and no higher than either factory alone
- the latest update per factory wins, and factories outside the plan are ignored
- an on-plan update elsewhere keeps the shortfall and never lowers the chance
- the move locks both late factories
- drop thresholds, including that a rise is not a warning
- service updates and previous chance
- warning facts with several updates: the template cites the order-wide shortfall and the previous chance

The factory-app click-through now has F1856's on-time typed update next to F1064's late scripted one: the table lists both, the warning shows, and the buyer is told. Full sweep passed.

**Not done:** a second scripted update day (needs the story-clock jumps of task 5.2). On the same story day a forecast row recorded before a second update keeps its earlier chance (`record_forecast` writes once per day and factory); `previous_p` reads only earlier days, so the drop rule is unaffected.

### D23: 27 Nov 2026: delay attribution: the AI suggests, code rules cut, a person decides, the factory disputes (HANDOFF task 4.2, PLAN_V2 cut a)

**Why:** a factory's record counted its delays and stated causes, but not whose doing a delay was. That matters for the next order. A late factory that was hit by a hartal is not the same as one that over-promised. PLAN_V2's rule is that the AI never decides against a party alone, and that "outside event" needs evidence.

**What:**
- **Code rules (`bunon/attribution.py`):** categories `factory`, `outside_event`, `exporter_side`, `unclear`. `matching_events` returns recorded news events in the factory's district or nationwide that run at some point between the day the split was agreed and the update.
- **AI suggestion (`agent.suggest_attribution`, `attribution_v1`):**
  - The prompt holds the update text and the matching events.
  - The answer holds a category, a reason quoted from the update, cited event ids, and an explanation with no numbers.
  - `validate_attribution` cuts the answer to `unclear` in two cases:
    - `outside_event` with no cited event that actually matches (an invented id, or none cited);
    - `factory` / `exporter_side` without a quote found in the update.
  - An explanation containing a number is dropped. An offline miss gives no suggestion, and the person decides alone.
- **Service:**
  - `record_news` (an exporter role; the area, type and severity come from `parse_news`; the length is the stated days or the severity table's default; the same item twice is one event)
  - `news_events`, `delays` (each factory's latest update with days late), `matching_events`, `record_suggestion`
  - `decide_attribution`: an exporter role decides. The rule holds for people too: `outside_event` without a matching event raises an error.
  - `dispute_attribution`: the factory's own role disputes, the dispute is kept on the row and in the timeline, and a new decision clears the flag.
  - `track_record` gains `delay_causes` (decided categories) and `causes_disputed`.
- **App:**
  - Day 12 gets "Why is it late?": recorded news (record one of the demo items), the AI suggestion with its notes and matching events, and a radio + "Record the cause".
  - The factory app shows the recorded cause with "Dispute this cause".
  - The track record gets a "Cause decided" column. The rescue is not held up by this step.

**At defaults (live, cached; F1064: "Line e current nai, 2 din late hobe"):**
- **No news recorded:** the AI suggests the factory's side ("a localized power outage on their specific production line").
- **Ashulia labour-unrest item recorded** (it matches by district and days): the AI says unclear, because unrest does not explain a power cut and no area-wide power cut is on record.
- Either way a person records the cause. No engine number changes.

**Tests:** 202 unit tests (from 196) in `tests/test_attribution.py`:
- event matching by district / national / days
- an outside event with a matching event is kept
- an outside event without one is cut to unclear (nothing recorded, an invented id, or a match but none cited)
- the factory's side without a quote from the update is cut, and an explanation with a number is dropped
- an offline miss gives no suggestion
- people decide (roles enforced; outside_event needs a matching, cited event)
- the factory disputes, the record counts the decision and the dispute, and a second decision with evidence clears it

The factory-app click-through now decides F1064's cause as the merchandiser, disputes it as the factory, and sees the dispute on the exporter side. The default sweep case asserts the suggestion replays from the cache. Full sweep passed.

**Open question:** whether "Line e current nai" (no power on the line) is the factory's side or unclear without an area-wide record is a judgement call. The AI chose the factory's side and a person can change it. Should the team prefer that a stated power cut is always "unclear" without a record, add it to the prompt's unclear rule.

### D24: 27 Nov 2026: a stated power cut is "unclear" without evidence; attribution never changes on-time

**Why (product owner's decision on the D23 open question):** under `attribution_v1` the AI read F1064's "Line e current nai" (no power on the line) as the factory's side. A stated outage is not evidence against the factory.

**What:**
- **Rule (`attribution_v2`, a prompt change):** a power cut or other utility outage (electricity, gas, water) is `unclear` unless one of two things holds:
  - (a) a recorded event is an area-wide or national outage of that utility: then `outside_event`, citing it;
  - (b) the factory's own words show it was its side (its generator or wiring failed, an unpaid bill): then `factory`, quoting those words.
  The stated outage alone is never `factory`. A person can still record any category; the D23 code rules still apply, so `outside_event` needs a matching recorded event.
- **Confirmed and tested:** a delay counts against the factory's on-time rate whatever its decided cause. `delivered_on_time` comes only from the QC day versus the due day (`track_record`), and `factory_platform_record` averages that. The decided cause is shown next to it as context (`delay_causes`) and is never read by either. New test: an "outside event" decision leaves `delivered_on_time` False and the on-time rate at 0.
- **Cache:** the two `attribution_v1` answers were removed and the `v2` ones warmed live. F1064 with no news recorded is now `unclear` ("no recorded regional outage event to support an outside cause"). With the Ashulia labour-unrest item recorded it is still `unclear` (the item is not an outage).
- **README roadmap:** an automatic news check of a stated cause (search Bangladeshi news for an outage in that area and date). Not built.

**Tests:** 203 unit tests (from 202). Full sweep passed.

### D25: 27 Nov 2026: story-clock jumps and a second update day (HANDOFF task 5.2)

**Why:** the pitch has three minutes, and the combined forecast (D22) never appeared in the scripted demo.

**What:**
- **Jump buttons** under "Order confirmed": `Day 2 · replies`, `Day 12 · update`, `Day 14 · second update`, `Day 26 · QC`. They are shown to exporter roles only, and only for checkpoints ahead of the clock.
  - A jump presses the same buttons a presenter would, with the demo's default choices: approve the plan, send the requests, next day, approve the split, next day, wait for day 14, and for day 26 also choose "move", approve it and send the rescue requests. Every approval is recorded under the current role, exactly as a click would be.
  - How it works: `_pressed(key)` beside each button, and `jump_continue()` after the view. The jump stops when nothing it waits for is on the page.
- **Second update day:**
  - `loop.UPDATE_DAY2 = 14`.
  - F0288 (English, "slow to answer") sends a placeholder update on day 14 (developer text, labelled placeholder, to be replaced by the team): "4,000 pcs sewn till today. Our fabric from the dyeing unit came late, so we are 2 days behind."
  - The button **Wait: day 14, more updates arrive** is shown until a rescue is chosen.
  - `OrderBook.rescue_day` fixes the forecast at the day the rescue was first chosen. An update that arrives after the choice reaches the factory inbox but does not change the approved rescue. So the day-12 path (rescue on day 12) keeps its published numbers.
- **Headers:** they follow the day ("Day 14 · Daily updates and warning", "Day 14 · Rescue").

**Numbers on the day-14 path** (cached live):
- F1064: 9,800 pieces, 3,300 short. F0288: 9,600 pieces, 1,800 short. 5,100 short in all.
- Chance 81.8% → 80.8%. This is not a "drop" warning (below the 5-point placeholder); the level is "below target".
- Last rescue day is day 14, today (17 Jan 2027).
- Move: F2829 +1,400 → 83.0%. Overtime at F1064 → 82.8%. F2829 accepts.
- The AI suggests "our side (exporter)" for F0288's late fabric, because the requests say the exporter supplies the fabric. A person decides.
- The day-12 numbers are unchanged.

**Tests:** 3 new click-throughs (`tests/test_jumps.py`, `-m sweep`):
- the jump to day 14 shows the two-factory table and a day-14 rescue, records two approvals under the merchandiser, and chooses no rescue;
- a rescue chosen on day 12 keeps the day-12 forecast through to QC;
- the jump to day 26 from the start ends at QC with the rescue chosen and the requests sent.

Unit tests 203. Full sweep 29 passed.

### D26: 27 Nov 2026: the factory controls who sees its record (HANDOFF task 4.3)

**Why:** the pitch says factories control what they share; it must exist, even in a simple form.

**Rules (the product owner's):**
- A factory chooses whether exporters it has **not** worked with can see its record. One switch, chosen by the factory when it joins (D28; first built with a "shared" default).
- It can **never** edit, delete or hide individual events. No such method exists, events are append-only, and the only setting is the whole record's visibility.
- A hidden record shows to those exporters as **"record not shared"**.
- Exporters it has worked with always see the events from their own orders, including late deliveries.

**What:**
- **Store:** `share_visibility` / `set_share_visibility` on the existing `share_settings` table (field `record`; `all_exporters` or `exporters_worked_with`, both checked by the table's constraint).
- **Service:**
  - `set_record_sharing(factory_id, share, role)`: factory roles only, logged as `sharing_changed`.
  - `record_shared(factory_id)`.
  - `record_for_exporter(factory_id, own_order_ids)`: `own` is the record from the viewer's orders, always shown; `others` is the record from every other order, or `None` with the label "record not shared".
  - `factory_platform_record` takes an optional set of orders.
- **App:**
  - The factory app has a toggle, "Let exporters I have not worked with see my record", with a caption stating the rules.
  - The exporter's sourcing table has a column "Record from other exporters": shared / record not shared.
  - A visitor's store holds one exporter's orders, so "another exporter" is the view with no own orders. The demo has no second exporter.

**Tests:** 205 unit tests (from 203) in `tests/test_sharing.py`:
- shared by default
- only factory roles switch it
- hidden → a new exporter sees exactly "record not shared"
- an exporter it worked with keeps its own orders' record, and the late delivery still counts
- events and the track record are unchanged by hiding
- switching back shows both orders
- no edit/delete/hide/remove method on the service or store, and an unknown visibility is refused

One click-through: F0288 hides its record in the factory app, and the exporter's sourcing table shows "record not shared" for it and "shared" for F1856. Full sweep 30 passed.

### D27: 27 Nov 2026: the QC pre-fill counts the overtime pieces (HANDOFF task 3.3 leftover)

**Why:** with overtime chosen, the QC table was pre-filled with the late factory's projection alone, so the overtime the exporter asked for (and pays a premium on) never reached the delivery figures.

**What:**
- `OrderBook.expected_pieces(order_id, fc)` (code, tested): each factory's approved pieces, capped at the latest projection from its updates.
  - With overtime chosen **and** its request sent, the late factory gets its projection plus `loop.surge_pieces(fc)` (placeholder model, research ask 18), never above its approved pieces.
  - With overtime chosen but the request not yet sent, only the projection counts.
- The QC section pre-fills from it and says so in its caption.
- The inspector still enters what actually arrives.

**Numbers (defaults, overtime path):** F1064 is expected to deliver 9,800 + 945 = 10,745 of its 13,100 pieces; before, 9,800. The move path and the day-12 numbers are unchanged.

**Tests:** 206 unit tests (+1: the projection alone before the request is sent; projection plus overtime after; other factories at their approved pieces). The overtime click-through asserts the QC caption names the 945 overtime pieces. Full sweep 30 passed.

### D28: 27 Nov 2026: no silent default for sharing; F0288's late fabric stays the exporter's side

**Product owner's decisions:**
1. **Sharing has no silent default.** When a factory joins it must choose whether to share its record with exporters it has not worked with, and it is told the benefit in one line. The demo's simulated factories have chosen to share. This replaces D26's "shared by default".
2. **F0288's late fabric** ("Our fabric from the dyeing unit came late") stays as the AI's suggestion, "our side (exporter)": the exporter supplies the fabric, and it shows that accountability runs both ways.

**What changed:**
- `OrderBook.record_shared` returns `True` / `False` as chosen, or `None` before a choice. `None` is never read as consent: exporters it has not worked with see "record not shared", and its own exporters still see their orders' events.
- `set_record_sharing` logs the first choice as `sharing_chosen` and later ones as `sharing_changed`.
- `OrderBook.SHARE_BENEFIT`: "Sharing lets exporters you have not worked with yet see your verified on-time and QC record, so a good record can win you new orders."
- `record_persona_choices(pf)` records the simulated personas' choice to share once, as a `simulated_persona` event, and never overwrites a later choice. It is called when the sourcing round is drafted and when the factory app opens.
- The factory app has a join step. A factory with no choice sees "Who may see your record?", the benefit line, and two buttons: "Share with new exporters" / "Only exporters I work with". Nothing else shows until it chooses. The toggle afterwards carries the same benefit line.

**Tests:** 207 unit tests (from 206):
- no choice → not shared to new exporters, own orders still visible
- the first choice is the factory's
- personas are recorded as sharing, a factory that has not joined has no choice, and a later choice is never overwritten

The click-throughs are unchanged: F0288 starts as shared and hides its record. Full sweep 30 passed.

### D29: 27 Nov 2026: anonymised delivery orders (DOCS_PROPOSAL.md §a)

**Product owner's order of work:** §a, then §f (whole-style engine), then §b, §c, §d, §g. Style-sheet OCR is skipped: a teammate hand-enters the style-sheet values as the answer key, which also feeds the style-sheet vs delivery-order check in §c.

**What:**
- `bunon/anonymise.py`, local only and never imported by the app: `pdftotext` text → sensitive values found by layout → consistent fakes → privacy scan → `data/demo/docs/S01–S10.txt` and `programme.json` (header and size breakdown, parsed in code).
- Replaced: the issuing company, buyer, factory, address / attn, POs (17), SKUs (31), styles (10), file paths, and the graphic words of the item descriptions (9). The number in front of each image name ("3.<style>.png") is dropped too, because it was the real style code's number.
- Kept: every quantity, rate, waste figure and error.

**The 10 styles:** 600–2,460 pieces (16,800 in all), size ranges 4/6X and 7/16, one or two colours each, 6 pieces per prepack. No ship date, order date or factory address in any of them.

**Tests:** +7 in `tests/test_anonymise.py`, on a made-up sample and on the published files.

### D30: 27 Nov 2026: whole-style engine, step 1 (optimiser, simulation, sensitivity; the demo is not switched yet)

**Why:** the interviewee confirmed that a style is never split across factories, because a smaller quantity is loss-making for the subcontractor.

**Product owner's decisions:**
- The demo programme is the 10 anonymised styles at their real quantities: 16,800 pieces, all subcontracted.
- Success is checked **per style**: every style needs good pieces ≥ (1 − tolerance) × its own quantity by the deadline.
- Nothing is tuned.

**What changed:**
- `OrderConstraints.styles` (`StyleOrder`), `OptimizerParams.styles` / `locked_styles`, `AllocationLine.styles` (style, pieces to cut, in production order), `AllocationPlan.style_min_good`.
- `optimizer._solve_styles`: a binary "style s goes to factory f". The buffer is an over-cut within each style (`cut_qty`). Capacity, minimum batch, max factories, the unproven cap and the district cap work as before. The baselines and the buffer search use it when the order has styles.
- `simulation._styles_ok`: a factory's delivered pieces fill its styles in sequence, so a short factory leaves its last style short. One style's over-cut cannot cover another style.
- `bunon/programme.py` loads the programme; `config.RESCUE_SPLIT_RUNNING_STYLE = False` (not built until the interviewee confirms it ever happens).
- The piece split stays for orders without styles. The demo still runs on it until step 2.

**Numbers (programme, defaults, seed 42):**
- The recommended plan has an over-cut of 20% and uses F0288 (4 styles), F2427 (4) and F2786 (2). Its chance that every style is complete is **32.0%**, against a 90% target.
- The same plan read as one undivided product would show 88%, because extra pieces anywhere would count.
- `SENSITIVITY.md` (`python -m bunon.sensitivity`) varies one input at a time:
  - Short deliveries in the synthetic history are the largest driver: none would mean 73.8%, half as many 49.8%.
  - Next come the over-cut (0% gives 9.5%) and the per-style tolerance (10% gives 41.1%).
  - Lateness, lot rejection and defects move the chance by 0.8 to 6.5 points.
- Research asks 20–23 were added (per-style shortfall accepted, over-cut practice, real defect and lot-rejection rates, how often factories deliver short).

**Tests:** +5 in `tests/test_styles.py`.

### D30 (continued): 28 Nov 2026: steps 2–4, the programme is the demo

**Order loop (step 2):**
- Requests name each factory's styles.
- A factory that accepts keeps exactly the styles it was asked for.
- Offers are not rounded to lots in style mode.
- **Rescue options with whole styles:**
  - move an **unstarted** style (`rescue_move_style`: running styles and other factories' styles stay; the late factory keeps capacity for its projection)
  - overtime
  - accept the shortfall only if every style is still within its tolerance (`projected_by_style`)
  - **renegotiate the date**: the days the late factory needs at the rate seen, and the chance if the buyer agrees. This replaces "tell the buyer now" in both modes.
  - "move part of a running style" is listed but disabled (`config.RESCUE_SPLIT_RUNNING_STYLE = False`).
- `last_style_rescue_day` uses the move's own rule (a new factory's risk-adjusted window must hold the smallest unstarted style whole, from that day). The day-12 warning and the move therefore agree.

**Demo switch (steps 3–4):**
- `config.DEMO_PROGRAMME` is on by default (`BUNON_DEMO_PROGRAMME=0` restores the old demo).
- New fictional buyer email `buyer_email_programme_en.txt`. Its styles are attached in code (`programme.load_styles`, from the anonymised delivery orders; no AI).
- Own capacity is 0.
- Developer-placeholder personas in `personas_programme.json` for F0288, F2427, F2786 and F2829. The brief for the team is at the top of `PERSONAS_GUIDE.md`.
- Request and rescue messages name the styles through a text placeholder (`req.styles`, `res.styles`), because style codes contain digits.
- The app shows a "Styles (in order)" column and the attached-styles table at intake.
- The pre-D30 demo is kept as regression tests on `op.piece_demo_order()` and `personas.PIECE_PERSONAS_PATH`.

**Live LLM finding:**
- One what-if answer came back as two characters of another script, with no fact cited, and passed the digit check.
- `analyst._is_answer` now requires plain English that cites at least one tool fact, otherwise it retries, then falls back to the template.
- The retry produced a proper answer. Test added.

**Numbers (pinned in `tests/test_styles.py::test_published_demo_numbers`; README, VIDEO_NOTES.md):**

| | Before (piece split, 50,000 pcs) | After (programme, 16,800 pcs, whole styles) |
|---|---|---|
| Bunon plan | 5 factories, 25% buffer, 87.5% | 3 factories, 20% over-cut, **32.0%** |
| Naive / naive + buffer | 1.2% / 77.8% | 1.2% / 13.4% |
| Split from offers | 84.1% | 32.0% (F2786 counters on rate) |
| Day-12 update | F1064 9,800 projected, 3,300 short, 81.8% | F2427 6,000 projected, 2,280 short, 0% |
| Last rescue day | 16 | 13 (F2829) |
| Rescue | move the shortfall: 85.6%, +34,813 BDT | move S07 to F2829: 43.1%, +40,563 BDT; renegotiate 6 days: 54.9% if agreed |

**Tests:** 226 unit tests; full sweep 30 passed (28 Nov 2026).

**Finding (sweep, 28 Nov 2026):** with the programme, a cap of 2 factories gives a plan at 41.7%, above the default 32.0% with up to 5 factories. The optimiser finds the cheapest plan at each over-cut and, as no plan reaches the target, recommends the most likely of those. It does not search for the most likely plan overall. Nothing changed; it is an open question for the product owner whether to recommend the most likely plan when the target cannot be met. The sweep now expects "no feasible plan" only with 1 factory (2 and 3 are feasible for 16,800 pcs).

### D31: 28 Nov 2026: interview calibration (success = ship by the date; calibration to an observed base rate)

**Source:** a follow-up interview with the same single source, anonymised (DATA_PROVENANCE.md §6.0). It is applied as one change.

**1. Success rule (whole styles).** The programme succeeds when every factory ships its styles by its date. Lateness causes cancellation, and a catastrophic failure counts as late.
- **Short pieces and QC rejects are a cost, not a failure:** the FOB lost on each good piece short of a style's quantity, less the salvage the rejects fetch (`REJECT_SALVAGE_BDT_PER_PIECE`, PLACEHOLDER 30 BDT).
- **Tolerance is a research ask, not a gate** (asks 11, 20).
- **The optimiser follows the rule, so this is not calibration.** Each factory used costs its chance of being late or failing × the loss on failure, because one late factory cancels everything. Each piece costs its expected shortfall at lost FOB. The over-cut is chosen on cash cost plus expected quality cost.
- **The piece split keeps the D12 rule.**

**2. Calibration to an observed base rate, not tuning.**
- **The anchor.** The interviewee says failures are rare but gave no figure. The anchor is a PLACEHOLDER: the naive plan ships on time about 90% of the time.
- **What it changes.** `python -m bunon.calibrate --target 0.90` moves only the least-evidenced synthetic inputs, in a fixed order:
  1. The short-delivery rate. Under rule 1 it has no effect on success, so it is left unchanged.
  2. The lateness of the synthetic history, scaled by `late_mult`.
  3. The shock frequency, only if lateness alone cannot reach the anchor.
- **What it never touches.** It chooses using only the naive plan. It never touches Bunon's optimiser, simulation, success rule, interview values or the labelled placeholders, and it never looks at Bunon's plan.
- **Result:** `late_mult = 0.183`, shocks unchanged.
- **How it is applied.** The values are written to `data/calibration.json`, which `load_world` applies; `BUNON_CALIBRATION=0` switches it off. Bunon's chance is reported afterwards.
- **Other anchors (`SENSITIVITY.md`):**

| Anchor | Naive | Bunon |
|---|---|---|
| 80% | 80.0% | 86.8% |
| 90% | 90.0% | 92.1% |
| 95% | 95.0% | 94.7% |

At 95% the remaining failures come mostly from correlated shocks, which the optimiser's per-factory risk term does not price; Bunon is 0.3 points below the naive plan there, and this is reported, not fixed by tuning.

**3. QC.**
- Defect rate 3.5%, set in the synthetic-history generator; the DB was regenerated, and only the QC columns changed (checked).
- Whole-lot rejection is rare: PLACEHOLDER 0.5%, salvaged.

**4. Fabric per shirt** comes from the delivery orders: 1 kg per dozen for 4/6X and 1.40 kg per dozen for 7/16, plus 2% waste. Material per style follows its size mix (`programme.material_bdt_per_piece`, 45.7–51.6 BDT, against 76.5 before).

**5. Daily update.**
- `update_v2` reads workers present and planned under the quote rule.
- The warning signal for whole styles is output against the daily target (`OUTPUT_WARN_RATIO`, PLACEHOLDER 90%).
- The demo's delay cause is worker absence and low productivity.

**6. Floor representative** (`Floor representative`): exporter staff who posts a typed count from inside the factory.
- It is not in `EXPORTER_ROLES`, so it cannot approve.
- The forecast uses its count. A difference from the factory's own report above `REPORT_MISMATCH_PCT` (PLACEHOLDER 5%) is flagged, with both shown.

**7. Ranking.** Standbys and the "Show the maths" table rank by capacity, then workers, then capability (in-house printing, knitting, dyeing), then quality (`loop.rank_key`).

**8. Roadmap only:** photo of a handwritten production register, a WhatsApp channel, factories posting free capacity, a site-visit checklist and who vouches for a factory, exporter search across profiles.

**9. New entrant.**
- A factory with no past jobs is a candidate only with a vouch and a site visit at most `NEW_ENTRANT_VISIT_DAYS` (PLACEHOLDER 90) old. It is unproven, so the unproven-factory cap limits it.
- The demo's F0882 (simulated profile) is eligible. The plan shows its priced trial style (S10: 88.8%, +33,840 BDT) without choosing it.
- The factory app shows its profile.

**Before / after (demo programme):**

| | D30 | D31 |
|---|---|---|
| Success rule | every style ≥ 98% good pieces | every factory ships by its date; short pieces a cost |
| Naive plan | 1.2% | 90.0% (the anchor) |
| Bunon plan | 3 factories, 20% over-cut, 32.0% | 2 factories (F0288 6 styles, F1558 4), 0% over-cut, **92.1%**; cost 1,765,173 BDT + expected quality cost 233,571 BDT |
| Day 12 | F2427 2,280 short, 0% | F1558 64% of daily target (42 of 60 workers), 5,400 of 6,720, chance 95.6% (watch) |
| Rescue | move S07: 43.1% | move S03 + S09 to F2829: 91.8%, +29,928 BDT, expected quality cost 191,070 BDT; against shipping short at 541,303 BDT |
| Last rescue day | 13 | 12 (today) |

**Why the over-cut is 0%:** short deliveries also hit the extra pieces. A 2.5% over-cut costs about 43,000 BDT and saves about 20,000 BDT of expected shortfall.

**Piece-split regression:** these tests now run on the frozen pre-D31 database, uncalibrated (`config.PIECE_REGRESSION_DB`), so their old numbers still hold.

**Live LLM:** a second junk analyst answer had a few characters of another script before a good answer. `analyst._is_answer` now requires English letters only. Test added.

### D32: 28 Nov 2026: the programme's fabric is cotton spandex, with no fabric weight

**Why:** the style sheets of the real programme (read on the local machine only) give the fabric of every style as cotton spandex and state no fabric weight. The fictional programme email said "100% cotton single jersey, 160 GSM", copied from the old 50,000-piece demo.

**What:**
- `buyer_email_programme_en.txt` now says "Fabric: cotton spandex".
- The programme demo order has `fabric="cotton spandex"` and `gsm=None`, so the intake leaves GSM empty and the request drafts no longer cite a weight.
- The old piece-split email is unchanged.

**Numbers:** unchanged. The fabric text and GSM enter no calculation, and fabric per piece comes from the delivery orders' kg per dozen (D31).

**Cache:** the intake and the request drafts were re-warmed live; the memos and what-ifs were unaffected.

### D33: 28 Nov 2026: developer persona label, memo and warning name styles and short-piece cost, total cost per rescue, Bangla-safe filter, old replies removed

**Product owner's decisions:** the persona text stays the developer's and is labelled as such. Then, in order: the memo and warning, removing the old scripted replies, and a docs tidy-up.

**What:**
- **Label:** a stand-in persona message now shows as "simulated · written by the developer" (was "simulated · placeholder text"). The text is unchanged, so the cache holds.
- **Memo (whole styles):**
  - New facts: `plan.n_styles`, `line.<F>.styles`, `line.<F>.n_styles`, `plan.short_pcs`, `plan.short_cost`, `base.short_cost`, and `new.short_cost` in a re-plan.
  - The success wording is now "ships by the buyer's date", and the tolerance facts are dropped.
  - The memo must cite the number of styles, the short-piece cost and at least one factory's styles. A memo that leaves them out is retried, then the template is used, which names them too.
- **Warning (whole styles):** it names the styles projected short (e.g. "S09 at F1558 (60 of 1,380)") and the expected cost of shipping short, both required.
- **Rescue table:** an "Expected total cost" column, the cash cost plus the expected short-piece cost (e.g. move: 29,928 + 191,070 = 220,998 BDT; ship short: 541,303 BDT).
- **Analyst junk filter:** it now allows Bangla script (U+0980–U+09FF) as well as Latin; any other script is still rejected (tests in English, Bangla and mixed).
- **"Show the maths":** the four scripted example replies were for the pre-programme factories and are removed (the buttons and their `warm_cache` step). The paste-a-reply reader stays. `factory_replies.json` stays for the parser tests.
- **Docs:** HANDOFF is rewritten to the current state and the agreed order of remaining work; README's test count and release-check note are updated.

**Numbers:** unchanged (no engine change). The memo and warning were re-warmed live; the app walks are clean.

**About an earlier request:** the product owner asked whether four fixes from an earlier message are done: the expected total cost per option, a shortage warning, a Bangla-safe filter and the memo. That message is not in this session's record. The four were read as the total-cost column, the warning naming the short styles and their cost, the Bangla-safe analyst filter and the style-aware memo above.

**D33 fix (same day):** the first full sweep failed 21 of 31 cases. The new memo rule also applied to the re-plan memo, whose facts carry no per-factory styles, so its fallback template could not pass the check.
- **Fix:** a re-plan memo requires only `{{new.short_cost}}`, and the styles rule applies only when style facts exist. The re-plan template cites the short-piece cost.
- **Test:** both fallback memos must pass their own checks.
- **Cache:** the re-plan memo was re-warmed live.

### D34: 29 Nov 2026: costing sheets and challans recorded as research input

**What:** two real costing workbooks and photos of supplier delivery challans and delivery orders are recorded as research input (RESEARCH_ASKS.md "Evidence received", asks 30-31; DATA_PROVENANCE.md §9). No figure from them is in the repo, and no engine or `config.py` value changes.

**Why the fabric price barely matters:** the exporter supplies the fabric, so it costs the same whichever factory sews. It does not change the plan; the over-cut is 0% and a higher price would only make an over-cut less attractive; the short-piece cost uses lost FOB. It moves cash cost totals only.

**Next (HANDOFF §4):** fabric delivery evidence together with §c, then §b, then items 9-10, with the release check in the final week.

### D35: 29 Nov 2026: Step A, the order flow in service.py; the brief "What it means" box; who counted

**Why:** FRONTEND_PLAN.md (approved) needs one order flow that both the Streamlit app and the coming FastAPI layer call. The product owner also asked for a brief "What it means" box and for the floor-count mix-up in the AI warning to be fixed.

**What (no engine change):**
- **New flow functions in `bunon/service.py`:**
  - `forecast_view` (split, forecasts from updates, last rescue day, rescue options), as a `ForecastView`;
  - `split`, `warning`, `brief`, `order_message`;
  - `plan_memo`, `replan_memo`;
  - `read_email`, `read_reply`, `read_update`, `read_news`;
  - `ask`, `suggest_cause`.
- **`app.py`'s helpers** now only call these, so Streamlit stays the backup with the same behaviour.
- **Who counted:** `loop.Forecast.reporter` records who gave the latest count. When it is the exporter's floor representative, `warning_facts` says so and carries the factory's own figure (`warn.factory_count`). Seen live: the cached warning had credited the floor count (1,600) to the factory (1,800).
- **Brief box (`brief_v1`):** in whole-style orders the "What it means" box is one decision line plus at most two bullets.
  - It carries **no numbers and no placeholders** except `{{fac:F0123}}`, because the numbers are already on screen.
  - `agent.validate_brief` checks this: no digits or number words, at most two bullets, word limits.
  - The code decides the facts (until when, mismatch, the cheapest option without the buyer). One retry, then the code template.
  - The piece split keeps `warning_v1`.
- **Re-warmed live:** the default, floor-representative and day-14 paths. Example: "Decide whether to move an unstarted style or renegotiate the date by today."

**Tests:** 243 unit tests (+3: the forecast view, who counted, the brief's rules and fallback).

### D36: 30 Nov 2026: the FastAPI layer; logo sign-off sheet

**Why:** FRONTEND_PLAN.md (approved 29 Nov) puts a React front end over a FastAPI layer, with Streamlit as the backup. Milestone set by the product owner: the new front end working end to end on the demo path by **10 Dec 2026**.

**What (no engine change):**
- **`api/`** (FastAPI): 40 endpoints over `bunon/service.py`: session, meta, health; intake (parse, programme, confirm); plan, memo, new entrants, decisions; sourcing round, offers, split; daily updates, floor report, forecast, brief or warning, rescue options, choice, messages and replies, delay attribution; QC, track record, payments; "Ask Bunon", the maths view, the marketplace (ranked factories, profiles) and the factory side (inbox, reply, update, record, sharing, dispute).
  - **Sessions:** a random 32-hex id in `X-Bunon-Session`, one SQLite store per visitor (`store.session_db_path` validates it); the per-visitor and per-day LLM caps apply (`llm.set_visitor`).
  - **Roles:** `X-Bunon-Role`, checked in `service.py` as in Streamlit (403 otherwise). The story clock moves only in the loop's order (409 otherwise).
  - **Contract:** every response is a Pydantic model (`api/models.py`); `api/openapi.json` is committed (`python -m api.export_openapi`) and a test fails on drift.
  - **Boot precompute:** the demo plan (about 25 s) is computed in a background thread at start; `GET /health` reports `ready`.
- **`bunon/flow.py`:** the order flow step by step for the API. Each function mirrors one Streamlit section (offers, split, updates and floor reports, follow-up, brief or warning, rescue drafts, send, replies, QC pre-fill) and calls the same `service.py` functions in the same order, so both front ends write the same rows. Engine results are cached in the process by plain values (order, settings, offers, updates). Planning settings are the defaults (no settings sidebar in the API yet).
- **Fixes found by walking the path through the API:**
  - **Attribution:** once the floor representative posted a count, the factory's stated delay dropped out of "why is it late?" (`OrderBook.delays` took the latest row, the floor count, which states no delay). Floor counts are now skipped there. This also changes Streamlit, for the better.
  - The plan-decision permission message said "approvee".
  - The rescue replies were never warmed, so both apps showed "read by hand"; `warm_cache` now reads them (1 live call). F2829's reply now reads as "accept".
- **Logo sign-off sheet:** `docs/style/logo-signoff.png` (live `/logo-study.html`): wordmark and favicon on cream and navy. Logo red is 2.7:1 on a navy card, so on dark cards it sits on a cream chip (4.5:1); on the navy page it is 3.1:1. Awaiting the team's sign-off.

**Numbers through the API (unchanged):** plan 92.1% (naive 90.0%), 1,765,173 BDT, short-piece cost 233,571 BDT; day 12: F1558 1,800 pcs, 64% of target, projection 5,400, chance 95.55%, last rescue day 12 (F2829); move S03, S09 to F2829 at 91.8%, 29,928 + 191,070 BDT; after the floor count (1,600, flagged 11% apart) the forecast uses 1,600.

**Tests:** 259 unit tests (+16 in `tests/test_api.py`: the demo path with the published numbers, roles, sessions, the factory side, marketplace, maths, analyst, the OpenAPI contract, no Streamlit import).

### D38: 30 Nov 2026: the full sweep is daily; the default click-through gates merges

**Why:** the full sweep went from about 5 to 42 minutes. Each of the 24 settings cases now computes whole-style plans (about 60-75 s each since D30-D31), and the click-through process keeps every case's plans in Streamlit's caches; on the 15 GB development machine memory ran out (0.8 GB free, CPU 7%) and it swapped. Running it on 16 workers made it worse (each loads its own engine). Not a one-line fix, so the product owner's fallback rule applies.

**What:**
- **Merge rule:** before each merge, `pytest -q` and the default click-through `pytest -m sweep -k "default or factory"` (the default settings case plus the factory-app tests, about 2 min). The full `pytest -m sweep` runs once a day and before release.
- **Mitigation:** the sweep clears Streamlit's caches and collects garbage after each case (`_free_streamlit_caches`).

### D37: 30 Nov 2026: ratings, after QC, both ways, apart from the verified record

**Why:** the product owner's ratings decision (29 Nov): a [new] service table, only after QC, two-way, 1-5 per question plus a comment, with a reply; shown beside the verified record, never mixed in; demo ratings labelled simulated.

**What:**
- **Store:** a `ratings` table (one row per side, factory and order; scores as JSON; one reply by the rated side).
- **Service:** `OrderBook.RATING_QUESTIONS` (the exporter rates the factory on communication, kept dates, quality as promised; the factory rates the exporter on clear orders, inputs on time, paid as agreed), `rate` (after QC for that factory; exporter roles rate factories, factory roles rate the exporter; every question 1-5; once), `reply_to_rating` (the rated side, once), `ratings` (the simulated factories' ratings of the exporter arrive from `data/demo/ratings_script.json`, written by the developer and labelled so, once QC is recorded).
- **API:** `GET/POST /orders/{id}/ratings`, `POST /orders/{id}/ratings/reply`. The track record and payments never read the ratings table.
- No LLM is involved; numbers are typed by people.

### D39: 30 Nov 2026: the new front end on the API; hosting prepared

**What:**
- **`frontend/src/app/`** replaces the prototype's screens: login (one click, no fields), intake, negotiation (plan, memo, trial style, round, offers, split), fabric booking, follow-up (updates, floor report, brief, rescue options, messages, delay cause), gate QC, record with payments and ratings, the factory phone view, marketplace (ranked, profiles), maths, and "Ask Bunon". Navy and cream with IBM Plex Serif / Sans and Hind Siliguri; the flat wordmark (one asset to swap if the team changes the logo), on a cream chip on dark cards.
- **Data:** only the API. Types generated from `api/openapi.json` (`npm run gen:api`); strict TypeScript. The prototype's `demoData.ts`, `logic/` (its own calculations and scripted chat) and old components are deleted. No arithmetic on engine results in the front end (formatting only).
- **Cold start:** the app waits for `/health` with one message and links the Streamlit backup after two minutes.
- **Fixes found on the way:** the track record now lists a rescue's new factory ("took rescue work"); the prototype's asset-copy build step (which shipped its unconfirmed photos) is removed.
- **Tests:** 7 Vitest + Testing Library tests per screen against a mocked API that replays real API responses (`tools/export_api_fixtures.py`); a Python test that the TS types match the committed contract.
- **Hosting prepared, not deployed** (needs the team's accounts): `Dockerfile` (allow-list copy; checked by running the API from exactly those files: intake and memo replay from the cache, plan 92.1%), `tools/build_hf_space.py`, `DEPLOY.md` (Hugging Face Space, Cloudflare Pages, Render fallback).

### D40: 1 Dec 2026: one service on Render; build-time engine snapshot; logo slot; login photo

**Why:** Hugging Face now charges for Docker Spaces on new free accounts. The product owner asked for one host for the API and the built front end, chosen from measured memory and the official free-tier docs.

**Measured** (one visitor, the whole demo path, Windows): about 190 MB peak when the plan is computed from scratch; about 150 MB with the snapshot, ready about 1 s after start (without it, the plan took 22.7 s after "ready", because the boot warmed `op.demo_order()` while the front end confirms the intake order, a different cache key).

**Docs (read 1 Dec 2026):** Render free web service 512 MB, 0.1 CPU, spins down after 15 min idle and takes about a minute to wake, 750 instance hours a month, no card required by the docs; Cloud Run needs a billing account (a card). The peak fits Render with more than 3x headroom, so Render (DEPLOY.md).

**What:**
- `api/serve.py`: one app, the API under `/api` and `frontend/dist` at `/` (no CORS; the front end's default `/api` works as in development).
- `api/snapshot.py` + `Engine.save/load` (`bunon/flow.py`): the image walks the demo path at build time (factory count and floor count, the move rescue) and stores the engine's cache; the boot loads it only if a hash of the engine code, demo fixtures, calibration and database matches. The boot precompute now warms the order exactly as the front end confirms it (`flow.demo_intake_order`). On 0.1 CPU, steps off the demo path are computed live and can take minutes.
- `Dockerfile`: two stages (Node build of the front end, then Python with the allow-list, the built front end and the snapshot); listens on Render's `PORT`. Not built locally (Docker Desktop was not running); Render's first build is the check. `tools/build_hf_space.py` removed.
- **Logo slot:** one file, `frontend/src/brand/logo.svg`, picked up at build time; until then the app shows "বুনন Bunon" as text in its font. The drafts moved to `frontend/design/` (not shipped); the favicon is a neutral placeholder.
- **Login photo:** confirmed AI-generated by a team member in Google AI Studio; resized (124 KB) and shown on the login page; recorded in DATA_PROVENANCE §5. The prototype's other images (including its Latin logo, which every build had been shipping from `public/assets/aistudio/`) were removed.

### D41: 1 Dec 2026: background jobs with progress; no stale numbers; Ask Bunon steps and a time limit; a faster first plan

**Why (seen on Render, 0.1 CPU):** a new "Ask Bunon" question spun for more than five minutes, and after the order's inputs changed the next screen showed the previous numbers and stopped loading.

**Where the time goes (profiled, one plan, 25.8 s locally):** the simulation is 0.8 s (45 runs of 20,000 draws); the optimisation solves are about 25 s: 9 s for the three-plan comparison the plan screen needs, 13 s for the over-cut the naive plan would need to match (the memo only), the rest for the over-cut curve (the maths view). So fewer simulation draws would save under a second and were not used; the split below saves the rest without changing any number.

**What:**
- **First answer, then refine** (`service.compute_plans(quick=True)` + `service.refine`): the plan screen gets the three plans first; the naive match, the over-cut curve and the memo's facts follow in the background. The three plans' numbers are identical in both stages, so nothing on screen changes when the refinement lands. Locally a changed order shows its plans after about 7 s (was 26 s); the full comparison after about 22 s. Plans stay cached per (order, settings) for every visitor.
- **Background jobs** (`flow.Engine._run`): each engine step runs in a thread with a stage and a rough fraction; a request waits up to 3 s (`BUNON_API_WAIT`), then the API answers **202** with that progress (`Computing` in the contract).
- **Front end:** new inputs clear the old numbers at once; a 202 shows "Recalculating: …" with a progress bar and asks again every 2 s; after 6 minutes it shows an error with a **Retry** button. Tests in `frontend/src/test/recalc.test.tsx`.
- **Ask Bunon as a job** (`flow.ask`, `POST /orders/{id}/ask`, `GET /orders/{id}/ask/{job}`): each step (finishing the plans, each AI step, each tool call with its arguments) is shown as it runs; after 60 s (`BUNON_ASK_LIMIT_S`) the visitor is told the question is too slow for this server; the job keeps working (stopped between steps after 10 minutes) and its answer is kept, so asking again later answers at once. The three examples are answered while the image builds and come back instantly.
- **`BUNON_LLM_MODE=live`:** not needed for the demo path or the three examples (cached); needed for new questions (offline, a new question answers "AI unavailable" at once). The live site has it on.


### D42: 1 Dec 2026: the same plan on every platform (style assignment tie-break)

**Why:** on Render (Linux) the example questions were not instant, and the memo was written live, though the snapshot loaded (`/api/health`: "loaded (2 plans, 4 results)"; locally 7). Reproduced on Linux (WSL): the plan's chance and cost were identical, but the styles each factory got were not (Windows: F0288 S02, S04, S05, S07, S08, S10 and F1558 S01, S03, S06, S09; Linux: F0288 S01, S02, S05, S06, S08, S09 and F1558 S03, S04, S07, S10). The style MIP's objective and limits see only each factory's total pieces, so six assignments tie exactly for the demo, and CBC returns a different one on each platform. Every AI prompt that names the styles then missed the cache on Render, and the published day-12 story did not hold there.

**What:** `optimizer.canonical_styles`: after the solve, keep the solver's factories and totals and give the styles out by a fixed rule (factories in ID order, each takes the alphabetically first set of remaining styles it may make, locked styles fixed, whose pieces add up to its total, if the rest can still be placed). Nothing the solver optimised changes; Windows and Linux now give the same plan (checked in WSL).

**Before → after (demo):** chance 92.1%, cash cost 1,765,173 BDT, short-piece cost 233,571 BDT, day 12 (F1558 64% of target, 5,400 projected, 1,320 short, 95.55%), last rescue day 12 via F2829, overtime 385,453 BDT and ship-short 541,303 BDT: all unchanged. Styles: F0288 S01, S02, S04, S05, S08, S10; F1558 S03, S06, S07, S09 (were S02, S04, S05, S07, S08, S10 and S01, S03, S06, S09). The rescue move is now **S07 and S09 to F2829 (+3,300 pcs)**: 91.8%, cash +31,376 BDT, expected short-piece cost 196,816 BDT (was S03 and S09, +2,880 pcs, +29,928 and 191,070 BDT). Numbers re-pinned (tests, README, VIDEO_NOTES, PERSONAS_GUIDE, HANDOFF); cache re-warmed live (13 calls); every AI text on the demo path and the three examples replay from the cache offline.

### D43: 2 Dec 2026: reading a photo of a handwritten register page or a fabric challan

**Why:** factories keep production registers on paper, and fabric arrives with handwritten challans (HANDOFF roadmap: fabric delivery evidence). Reading them from a photo saves typing, as long as a person confirms every value and the code checks every number.

**Estimate and cuts (agreed 1 Dec):** about 15 h for the full scope; built in about 11.5 h with four cuts: upload on the exporter's screens only (not the factory's phone view); one upright page per photo (no rotation, cropping or multi-page handling); answer keys typed by the team as JSON next to each photo (no answer-key screen); the fabric check covers received against booked per style (kg, rolls, late, other factory), with the deeper document cross-checks left to the renewal plan.

**What:**
- **AI (`photos.py`, `photo_v1`, `PROMPTS.md`):** Gemini 3.5 Flash-Lite with the photo before the text (`types.Part.from_bytes`, high media resolution; image input and JSON output checked against the docs and the installed SDK on 1 Dec 2026). Each field comes back as a value, the text as written on the paper, and the AI's own low / medium / high estimate (the API returns no confidence; the app labels it "AI's own estimate").
- **Paid tier only:** on the free tier Google may use submitted images to improve its products and people may review them (Gemini API terms, read 1 Dec 2026), so a photo goes to the AI only when `BUNON_GEMINI_PAID=1` declares a billing-enabled key (`llm.PaidTierRequired` otherwise). It is not set: the server says "photo reading not enabled on this server" and the same form is typed by hand. Cached readings (keyed by the photo's SHA-256; no image is stored) replay without the key.
- **Code checks (every number):** a value must be stated in its own as-written text (the quote rule, with `textnum`; day-first dates incl. two-digit years and Bangla digits); workers present not above planned and below a placeholder limit; pieces not above what the factory was given in the plan; rows that add up to the written total; kg per roll in a placeholder range; styles and colours that exist on the delivery orders; dates inside the order's window. Unsure or flagged fields are highlighted.
- **A person confirms or corrects every field; nothing is saved automatically.** The photo is shown beside the fields.
- **Into the existing flow:** a confirmed register page becomes the factory's daily update (`OrderBook.register_update`: the same rows as the factory's typed form, marked "register photo", never read by the AI again), so the forecast and the floor-count check use it. A confirmed or typed challan becomes fabric received (`fabric_receipts` table, `OrderBook.record_fabric_receipt`), compared per style with the booking (the approved split's cut pieces x the delivery orders' fabric per piece with the waste allowance): not received, short, above the booking (placeholder margin), received after production starts (day 2), or delivered to another factory.
- **Time limit:** a photo is read in the background; after 60 s the visitor is told it is too slow on this server, and can type the values.
- **Privacy:** the app reads only uploaded bytes or files directly in `data/demo/photos/` (the team's hand-written pages with invented names, labelled simulated). `tools/eval_photos.py --real` reads real photos only on a paid key, caches their answers in the gitignored `data/private/photo_eval_cache/` and prints no file names.
- **Evaluation:** `tools/eval_photos.py` compares each photo's reading (after the code's parsing) with the team's typed answer key and prints field accuracy (correct / total) by field. **Not run yet:** there are no demo photos and billing is not enabled. The result goes here when it is.

**Tests:** 10 Python tests (`tests/test_photos.py`: code checks, the quote rule on photos, no photo without a paid key, the cache stores no image, read-confirm-save through the API, roles, the fabric status) and 2 front-end tests (`frontend/src/test/photos.test.tsx`: the not-enabled message and the typed path; the photo beside the fields with the AI's own estimate, checks and highlighting, saved only on confirm), all against a stand-in AI.

### D44: 2 Dec 2026: reading delivery orders at intake, and the code's cross-checks (DOCS_PROPOSAL §b, §c)

**Why:** the styles of an order come on delivery orders, not in the buyer's email. Reading them saves typing ten tables, and the real files carry mistakes a person misses (S01 books the 4/6X range at ".1 KG" a dozen where every other style books 1 KG).

**Scope (about 10 h, agreed 2 Dec):** text-layer PDFs only (no OCR); trims are read and shown with their quotes but not cross-checked; the engine keeps its fixed fabric rate per size range (`FABRIC_KG_PER_PIECE_BY_RANGE`), so rates read from the documents are checked and shown, not used for planning. Not built: the Excel-made delivery-order layout, the style-sheet check (needs the teammate's answer key), the trims-waste check (research ask 31), the accuracy harness (§d).

**What:**
- **§b, AI under the quote rule (`docread.py`, `doc_v1`, PROMPTS.md A2j):** "Or read the delivery orders" on Intake: a demo order (the anonymised `data/demo/docs/S01-S10`), "Read all 10", or an uploaded PDF whose text layer `pypdf` extracts (a PDF without text is refused before any AI). The AI returns the header (style, item, quantity, POs, factory, address / contact, order, ship and cancel dates), the size breakdown, the pack lines, the fabric lines and the trims, every value with the document's own words. Code keeps a value only if its quote is in the document and states it (numbers and dates with `textnum`, text contained in its quote); a failed value is left empty, highlighted, for the person. New `textnum` case: a leading point (".1 KG"); size labels such as 5/6, 10/12, 4/6X are never read as dates.
- **Paid-key gate:** the demo's anonymised orders may go to the free tier (DOCS_PROPOSAL §0). Any other document goes to the AI only with `BUNON_GEMINI_PAID=1`, as photos (D43); without it only a cached reading replays and the screen says reading uploads is not enabled on this server.
- **§c, code cross-checks (`doccheck.py`, no AI):** size lines and pack lines against the header quantity; net fabric against pieces / 12 x rate; booking against net x (1 + waste); ship date, factory or address / contact not stated (one finding per style); each style's fabric rate against the median of at least three OTHER styles in the same size range, flagged when more than 50% away (`DOC_RATE_OUTLIER_PCT`, ASSUMPTION). Each finding shows both values side by side with their quotes; a value the person corrected is shown without a quote ("typed by you"). Findings are not decisions: the person corrects a value or asks the buyer.
- **Into the order:** "Use these N styles for the order" sends the confirmed styles with the order (`ConfirmIn.styles`); code builds each style's ranges, colours and pieces per range from its size lines. With the ten demo orders read unchanged, the styles equal the code-read programme (16,800 pieces) and the plan is the pinned one (92.1%, BDT 1,765,173).

**Results on the ten demo orders (live, 2 Dec, 10 calls, 5-10 s each; now cached):**
- No header value and none of the 93 size lines or 31 pack lines failed the quote check. 34 of 246 table lines have a value left empty: 32 of 91 trims lines and 2 of 31 fabric lines (S04, where the text layer puts the range on another line). In S06 and S08 the text layer shifts the trims names down one line; the AI paired them with the wrong rows and the quote check rejected them (the rule doing its job).
- The checks find **S01's 4/6X rate: ".1 KG" against S02's "1 KG"**, median 1 kg/dzn over five other styles, about 10x too small. No size or pack total is off. All ten orders lack a ship date and the factory address / contact.
- Correcting S01's rate to 1 in the screen removes the rate finding and raises a new one: the document's net of 3 kg against 360 / 12 x 1 = 30 kg.

**Tests:** 7 Python tests (`tests/test_docs.py`: the quote rule on document text, the textnum cases, every demo order replays from the cache with the S01 finding, within-document checks with both values and the typed case, no upload reaches the AI without a paid key, text-layer PDFs only, read-check-confirm through the API) and 1 front-end test (`frontend/src/test/docs.test.tsx`, replaying the API's cached readings).

### D45: 2 Dec 2026: fabric in delay attribution, the accuracy harness, and layout-aware text

**1. A stated fabric cause against the challans (`attribution.fabric_evidence`, `apply_fabric_rule`).** When a factory's stated cause names fabric (in code: "fabric", "kapor", "kapod", "cloth", "কাপড়"), the code sets its words beside this factory's challans and the planned handover. "Our side (exporter)" is suggested only if the last challan was received after the planned handover, and is suggested whenever one was (also with no AI). With no challan recorded, or with challans on time, an AI suggestion of "our side" is cut to unclear. A person still decides. The challan's date as written (from a photo reading) is kept with the receipt (`fabric_receipts.date_as_written`) and shown as its quote.
- **Planned handover:** the demo delivery orders state no handover date ("Order date —", "Ship on —"), so it is the plan's: fabric is needed when production starts (day 2, `loop.REPLY_DAY`). The screen says so. When delivery orders carry a date, that date should replace it.
- **Demo path:** the day-12 delay (F1558, attendance) does not name fabric: unchanged. The day-14 path (F0288, "Our fabric from the dyeing unit came late") now suggests "our side" only after a late challan is recorded.

**2. Accuracy harness (`bunon.doc_eval`, DOCS_PROPOSAL §d).** Reads each document from the cache, matches table lines by their key columns (not by position), and prints fields correct / total per document, document type, field type (quantity, rate, waste, size, date, factory, text) and field, with precision and recall. Runs as soon as the teammate's `data/demo/docs/answer_key.json` exists. Until then `--quote-report` shows what the quote check kept and emptied.

**3. Layout-aware text (`bunon/pdftext.py`).** `pdftotext -layout` had merged some rows one line off: S06 and S08 had each trims name beside the next row's values, and in S04 the fabric range and rate sat on other lines. The new extractor places every piece of text by its own coordinates (pypdf): pieces at the same height form one line, ordered by x. Ligatures are normalised (NFKC), so "ﬁ" matches "fi". The anonymiser now writes this text. It finds the sensitive values on the `pdftotext` text as before, then replaces every known real value in the new text, and the privacy scan runs on both. `programme.json` is still parsed from the `pdftotext` text and came out byte-identical, so the engine's numbers are unchanged. Uploads use the same extractor. The ten demo readings were re-read live (10 calls plus 1 retry after a timeout) and the old cached readings removed.

| Quote check on the ten demo orders | Before (D44) | After |
|---|---|---|
| Values emptied | 82 of 1,418 (5.8%) | **0 of 1,445** |
| Trims lines with a value emptied | 32 of 91 | 0 of 92 |
| Fabric lines with a value emptied (S04) | 2 of 31 | 0 of 31 |
| S01's ".1 KG" flagged against "1 KG" | yes | yes |

This took about 30 minutes of the 3-hour cap. The trims values themselves are what the documents print (several rows say "1 PCS/unit" for a hand tag or polybag). They are not checked (trims-waste check: README roadmap).

**4-5.** The style-sheet check waits for the team's answer key (built only if it arrives by 10 Dec). The trims-waste check and the Excel-made layout are on the README roadmap.

**Tests:** fabric rule (`tests/test_attribution.py`: words, late / on time / no challan, through the API with a person deciding), harness and layout extractor (`tests/test_docs.py`).

### D46: 2 Dec 2026: polish before the pitch (HANDOFF item 4)

- **Projector pass:** no text below 14 px any more. Table headers, source lines, metric labels, step labels, the role picker and badges were 12-13 px; notes go from 14 to 15 px. The light theme's secondary text is darker (#4F5872 → #434B63, contrast on the background 6.1:1 → 7.4:1; the dark theme is already 7.7-9.7:1). Checked at 1280×720.
- **The factory's daily-update form** (`OrderBook.factory_form`, `GET /factory/{id}/update-form`): it starts from the factory's own latest update. Workers planned are filled in, and the last count shows as a hint, with a warning when the new count is lower. The floor representative's count is never used. It says when today's update is already posted (before, a second post was silently ignored), asks for a reason only when the factory says it is late, resets when another factory is picked, and the factory picker has a label.
- **Not done:** the steering what-ifs (cut item 3, "only if time allows").

### D47: 3 Dec 2026: storage that survives a restart, accounts, demo plans, the Marketplace page

**Estimate:** about 19 h (cap 20).

**1. Data lost on refresh: found and fixed.**
- **The browser was not the cause.** It keeps the visitor id in `localStorage` and re-enters with it after a refresh. The role and the view were not kept; now they are.
- **The cause was the server.** Each visitor's orders were a SQLite file on Render's disk, which is wiped whenever the free service sleeps (after 15 minutes idle) or redeploys.
- **The fix:** with `DATABASE_URL` set (Render), every workspace is a Postgres schema (`w_<id>`), and accounts, sign-in sessions, workspaces and the decision log live in `core`. Local runs and the tests keep SQLite. `bunon/db.py` translates the few SQLite-only forms in `store.py` (`?`, `INSERT OR REPLACE` as delete plus insert so unset columns reset as before, `PRAGMA table_info`, `rowid` as `_row`, `AUTOINCREMENT`, `REAL` as double precision), so both backends run the same code. Connections come from a pool, each transaction sets `SET LOCAL search_path`, and prepared statements are off, which works behind Neon's transaction pooler.
- **Host: Neon** (free plan, read 3 Dec 2026). It is permanent, needs no card, gives 100 CU-hours and 1 GB per project, scales to zero after 5 minutes with a cold start of a few hundred milliseconds, and "doesn't pause Free projects for inactivity". It offers AWS Singapore, the same region as the Render service.
- **Not Supabase:** its free projects "are paused after 1 week of inactivity" and must be resumed by hand, which a judge visiting after a quiet week would hit. It has 500 MB, and pages read on 3 Dec 2026 state no card requirement either way.
- Idle one-click visitors' workspaces (7 days) are dropped at start-up; accounts never are. The LLM call counter (`data/runtime/llm_budget.json`) still resets when the service restarts.

**2. Accounts (`bunon/accounts.py`).**
- Sign up and log in with email and password. Passwords are scrypt from Python's standard library (`hashlib.scrypt`, n 2^14, random salt, constant-time check), and a password needs 10 to 200 characters. Sign-in sessions are random tokens in an HttpOnly, SameSite=Lax cookie (Secure on HTTPS, using Render's `X-Forwarded-Proto`). Only the token's SHA-256 is stored, it expires after 14 days, and 8 failed log-ins lock that email for 15 minutes. No Google sign-in.
- **Exporter:** a new organisation workspace, acting in the exporter roles.
- **Floor representative:** joins with the exporter's join code (shown to the exporter) and acts only as the floor representative.
- **Factory owner:** names its factory's Bunon id (checked against the factory list, unverified otherwise) and sees only the requests that organisations' orders sent to that factory (`factory_links`, written when a person approves the requests or the rescue messages). It can open only its own factory's endpoints, the order summary and its own ratings, never the plan, other factories' requests or another factory's inbox. One-click demo visitors' orders are never shown to factory accounts.
- Each account's orders persist (Postgres on the host). The one-click demo buttons stay and still switch between every demo role.
- **Demo accounts** are created at start-up, with password `bunon-demo-2026`: `exporter@demo.bunon.app`, `floor@demo.bunon.app` (same organisation), and `factory@demo.bunon.app` (factory F1558).
- **"Reset demo"** empties a demo organisation or a one-click visitor's workspace (orders, timeline, links, trial). A real account's workspace can never be reset.

**3. Plans (demo only).** Three exporter plans, with prices from `accounts.PLANS` (PLACEHOLDER, proposed): Starter ৳4,900, Growth ৳14,900 and Group ৳39,900 a month. Factories are free. "Start 14-day free trial" records the plan and an end date on the workspace. The page says "Demo, no payment taken". It has no input fields at all, and the API has no payment or card endpoint.

**4. Marketplace** is one full page like the other sections. The ranked table runs the page's full width, with a district filter and a new-entrants filter. A factory's profile opens above the table (with Close) instead of in a narrow side column, and factory ids are compact links.

**Unchanged:** the demo path and its pinned numbers. A plan read through an account shows 92.1% and ৳1,765,173 as before.

**Tests:**
- `tests/test_accounts.py` (7): hashes, cookie flags, persistence across sessions, roles, join code, factory isolation, demo accounts, reset, trial, the one-click path, visitor clean-up.
- `tests/test_postgres.py` (3): the store's behaviour on Postgres matched against SQLite, accounts and reset, and the decision log. These run only with `BUNON_TEST_DATABASE_URL` (Neon's `test` branch), in `bunon_test_*` schemas dropped afterwards. They are refused if that URL has the main database's host.
- `tests/conftest.py`: blanks `DATABASE_URL` for every test.
- **Run on Neon's `test` branch (3 Dec, from the UK).** `tests/test_postgres.py`: 3 passed. A full API walk on Postgres with the demo exporter account also passed:
  - confirm, plan, round, replies, split, day 12, forecast;
  - a second session of the same account saw the same order on day 12, and the factory account saw its request;
  - reset emptied the workspace, and every `bunon_test_*` schema was dropped (0 left).
- **Laptop and live walks (3 Dec, the presenter's 31 clicks as API calls).**
  - `run_local.bat` with a reachable Neon string set as `DATABASE_URL`: it logged `accounts ready (local sqlite)`, wrote to `data/runtime/`, and its visitor never appeared in Neon. The walk took 2.84 s in total; 2.1 s of that was the first request, and every step after it took 0.01 to 0.08 s.
  - Live on Render with Postgres, service awake, measured from here: 8.19 s in total, each step 0.07 to 0.63 s including the network. Same numbers in both (chance 92.12%, cost ৳1,765,173).
  - Render's `DATABASE_URL` held the **test** branch's string: a visitor started on the live site appeared there. The Postgres tests now refuse to run when the test branch holds a live site's `core` schema.
- **Timing from the UK:** a round trip to Singapore is 199 ms. A store transaction took 330 ms, and 274 ms once schemas are created only once per process. The walk took 138 s, almost all of it distance. On Render, in the same AWS Singapore region as the database, a round trip should be a millisecond or two; this is not yet measured.
- `frontend/src/test/accounts.test.tsx` (3).

### D48: 4 Dec 2026: a browser click-through of the new web app

**Why:** the sweep (`tests/test_app_sweep.py`, 31 cases) clicks only the Streamlit backup. The new web app (React front end + FastAPI, one service) had API tests and front-end tests against a mocked API, but nothing clicked its real screens end to end. A manual run on 3 Dec found everything working, and two wording slips ("1 days late", "Use these 1 styles").

**What:** `tests/test_web_sweep.py` (Playwright 1.65.3, headless Chromium). It starts `api.serve` as `run_local.bat` does, but with local SQLite in a temporary folder (never `data/runtime`, never a database), the demo snapshot and the offline AI cache. The front end is rebuilt first if `frontend/src` is newer than the build. Every test fails on a browser console error, an uncaught page error or an HTTP 5xx.
- `test_web_default_demo_path`: the one-click exporter's whole path, checking the pinned numbers on screen:
  - the plan: 92.1% and ৳1,765,173, with the memo naming F0288 and F1558;
  - day 12: 64%, 5,400, 1,320 short, 95.5%, "1 day late";
  - after the floor count: 57%, and the counts differ by 11%;
  - the move: 91.8%, S07 and S09 to F2829 (+3,300), ৳31,376;
  - QC, then the record ("took rescue work") and the timeline;
  - a refresh keeps the visitor, the role and the order.
- `test_web_factory_account_sees_only_its_request`: the demo exporter logs in, resets, confirms and sends the requests, and stays logged in across a refresh. The demo factory owner then logs in and sees only F1558's request, with only the Factory view and only its own role.
- `test_web_documents_marketplace_plans`: all ten delivery orders read, with S01's rate flagged. The Marketplace page and its new-entrants filter. Plans: "Demo, no payment taken", three proposed prices, no input fields.
- `test_web_phone_width_has_no_sideways_scroll`: intake and negotiation fit 375 px.

**Runs:** the two tests named `default` and `factory` are picked up by the pre-merge click-through (`pytest -m sweep -k "default or factory"`); all four run with the full sweep (`pytest -m sweep`), or alone with `-k web`. They take about 11 s and passed three runs in a row. The wording slips are fixed.

**Against the live site (4 Dec):** `BUNON_WEB_SWEEP_URL=https://bunon.onrender.com` points the sweep at a deployed site. The accounts test resets the shared demo accounts there; the product owner agreed. The first run found two server errors (HTTP 500) that SQLite never shows, because it lets only one write run at a time:
- **`duplicate key … messages_pkey`.** My Postgres form of `INSERT OR REPLACE` was a delete and then an insert. Two requests storing the same row at once both inserted. It is now one atomic `INSERT … ON CONFLICT … DO UPDATE` that keeps SQLite's meaning: unset columns go back to their defaults and the row moves to the end.
- **`duplicate key … pg_namespace`.** Concurrent first requests for a new visitor both ran `CREATE SCHEMA IF NOT EXISTS`. Schema, table and migration statements now run once per process under a lock, in a transaction of their own, with a retry if another process did the same. The decision log creates its table once instead of on every write.

Reproduced and checked with a local server on Neon's test branch in `bunon_test_*` schemas. Before the fix, 2 tracebacks; after it, 249 requests, all answered 200. New test: `test_concurrent_first_requests_and_writes_do_not_collide` (6 threads on a new workspace, writing the same row).
- **Live run after the fix (4 Dec, 16:07 UTC):** 4 of 4 passed, with no server errors. One browser console 401 remained: "Log out" ended the session before leaving the screens, so on the slower live site a screen still loading asked once more without the cookie. The app now leaves the screens first.

### D49: 11 Dec 2026: each factory confirms its order before production; the role picker moves between the two sides

**Why (product owner, testing the live site):** after the exporter approved the split, nothing reached the factories, and choosing "Factory owner" still showed the exporter's screens. A factory should confirm its final order, as it would a purchase order, before production starts.

**What:**
- **Orders sent.** Approving the split sends each factory in it its order: its styles, pieces to cut, rate per piece and finish-by date, all from the approved plan. The text is a template, with no AI. It shows in the factory's app as "Order to confirm", where the factory owner (a factory role) chooses **Confirm the order** or **Raise an issue**. An issue needs a note, and the factory can still confirm later.
- **Production waits.** The fabric step lists each factory's status (waiting, confirmed on day N, or the issue). "Next: day 12" stays disabled until every factory has confirmed, and the API refuses the move with "waiting for … to confirm". The timeline records `orders_sent`, `factory_order_confirmed` and `factory_order_issue`.
- **Role picker.** In the one-click demo, choosing a factory role opens the factory's app, and choosing an exporter role (or the floor representative) returns to the exporter's screens. The factory's app opens on the first factory that still has an order to confirm.
- **Which factories.** Factories not in the split (F2314 in the demo) get nothing to confirm. A rescue factory (F2829) already answers its own rescue request.
- **Demo path:** two confirmations added (F0288, F1558). The numbers are unchanged: 92.1% and ৳1,765,173, then day 12 at 64%, the move at 91.8%, and the record. The Streamlit backup keeps the old path.
- **Also fixed:** before the follow-up, the factory's app asked for rescue messages that cannot exist yet, which returned a 409 on every factory view. The browser sweep now also fails on any unexpected 4xx answer, with its address.

**Tests:**
- `tests/test_api.py`: orders sent, day 12 refused, an issue then a confirmation, timeline events. The demo walks (`test_api`, `test_attribution`, the snapshot builder, the fixtures) confirm before day 12.
- `frontend/src/test/confirm.test.tsx` (3).
- The browser sweep's demo path: it waits on the factory confirmations, then switches roles to confirm for F0288 and F1558.

### D50: 11 Dec 2026: the team's persona messages replace the developer's placeholders

**What:** seven hand-written messages from the team, written for the D30 story, replace placeholders in `personas_programme.json` (msg_id, kind and day kept; `placeholder: false`). They were fitted to the D31 story (the engine is unchanged):
- Factories follow the persona, not the D30 factory: `quick_banglish` stays F1558 (not F2427), the standby offer goes to F2314 (`standby_en`) and the rescue reply to F2829 (`rescue_en_rescue`).
- Quantities follow the D31 requests: F0288 10,080 (was 8,424), F1558 6,720 (was 8,280), standby 15,300 (was 15,200), rescue 3,300 (was 2,304, the D30 move of S07 alone).
- F1558's day-12 update: 1,800 sewn (was 2,000), so the published numbers hold. The team's cause replaces the D31 one: a power cut with the factory's generator also down, no attendance in the message (the floor representative still counts 42 of 60). The AI suggests "factory" (rule (b) of `attribution_v2`: the factory's own generator).
- F2786's counter: 55 BDT per piece (the team's 19 was below its planned rate of 49.67, so it would not read as a counter). F2786 is not asked in the D31 plan, so the message is not shown in the demo.
- Ship dates written as 22/01/2027 in three offers: "22 jan" and "22 tarikh" do not state a year, so `python -m bunon.personas` flagged them.
- The standby's "we can stand by" reply stays `accept` with its capacity (the parser has only accept / reject / counter; the placeholder was coded the same way, and the split is unchanged).

**Cache:** `bunon.warm_cache` read all six demo messages live as intended (decision, pieces, delay, cause); one live walk of the web app added the day-12 attribution, and an API walk to day 14 added F0288's (shown as "unclear" with no challan). Two API tests now expect no attendance from the factory's update; the front-end fixtures were re-exported. **Numbers unchanged** (92.1%, day 12 64% of target, the move at 91.8%).

### D51: 15 Dec 2026: a read-only MCP server for the demo order

**Why:** an exporter's own AI assistant (Claude Desktop, for example) can ask Bunon about an order in plain language, over the Model Context Protocol, instead of the user opening the app. The main rule holds: the assistant words the answer, and every number the server returns comes from the engine.

**What it can do** (`bunon_mcp.py`, stdio transport, run on the user's own machine). Four tools, thin wrappers over the same `service.py` and `loop.py` functions as the app:
- `list_styles`: the 10 styles, their quantity and assigned factory.
- `get_plan_summary`: Bunon's plan against the naive plan (on-time chance, cash cost, short-piece cost, and their total).
- `get_factory_status(factory_id, day)`: output against the daily target, projected and short pieces, and the floor representative's count when it differs.
- `get_rescue_options(day)`: each option's chance, cost and short-piece cost, and the last rescue day.

**What it cannot do:**
- **Change anything.** It has no tool that approves, sends, records or edits, and it opens no order store. A person still approves every plan in the app.
- **See a real order.** It answers only for the pinned demo programme, on the committed local demo data. It never reads `data/Documents`.
- **Reach the hosted database.** It sets `BUNON_STORAGE=local` and an empty `DATABASE_URL` before Bunon is imported.
- **Call an LLM.** The simulated factories' answers come from the typed answer key in `personas_programme.json`, not from the LLM's reading of their messages.

**Choices:**
- The main figures use the factories' own counts, as in the published numbers. The projection from the floor representative's count, which the app uses once it is posted, is shown beside them.
- After the latest update's day, the rescue options are scored again for the day asked about, so on day 13 the move is no longer offered (the last rescue day is 12).
- `mcp==1.30.0` is pinned: version 2 of the SDK renamed FastMCP and changed other APIs. It is in `requirements-dev.txt` only, so the hosted apps do not install it.

**Numbers unchanged** (92.1% against 90.0%; F1558 at 64% on day 12; the move of S07 and S09 to F2829 at 91.8%). No website, API or engine file changed.

**Known issue found:** on day 14 the on-time chance shows 100% while F0288 is projected 3,840 pieces short (HANDOFF.md §4, known issue 9). The tools return a note that explains the figure; the engine is not changed.

**Tests:** `tests/test_mcp.py` (9): each tool against the pinned numbers, wrong inputs, no LLM or order store, and a real stdio session. 312 unit tests.

### D52: 22 Dec 2026: fixes from walking the live site as a judge

**Why:** the product owner walked the live site as a judge and listed ten problems. Rules for the fixes: never tune data, seeds or calibration; no engine change without asking; no live AI on the demo path. `loop.py`, `simulation.py`, `optimizer.py`, `reliability.py` and `data/` are unchanged.

**What changed:**
1. **Day 12 leads with taka.** Three cards: do nothing, the cheapest rescue the exporter can decide alone, ask the buyer. Each shows the expected loss (extra cash + short pieces and rejects), the cancellation risk (chance of a late factory x 4,400,000 BDT, an **assumption**, said beside the figure) and their total. Totals within 2% are called about the same. The working is in one fold-out, "How this is worked out" (`bunon/outlook.py`).
2. **The floor count visibly matters.** A before/after card; today's count can be corrected (each count stays on the timeline); an empty box is never read as zero.
3. **A factory's own record comes first,** the model's estimate second. "Why F1558?" explains the near tie with F2184 by the planner's own measure.
4. **"No record yet"** with no percentage for a factory without past jobs. Under 3 jobs (`THIN_HISTORY_JOBS`) the screen says the estimate is mostly the average.
5. **The factory page in Bangla or English** (`factoryText.ts`; every string is in FACTORY_BANGLA.md, not yet checked by the team). Messages keep the language they were written in.
6. **The standby quantity: proposed, not changed** (see below).
7. **A power cut starts as "unclear",** even with a broken generator (`attribution.apply_power_rule`, code after the cached AI answer). A recorded outage in the district still makes it an outside event. The prompt `attribution_v2` is unchanged: its rule (b) still reads a failed generator as the factory's side, and the screen says that the AI did.
8. **S01's fabric rate.** Its delivery order says .1 kg a dozen for 4/6X (149 kg). Bunon has always booked every style at one standard rate per size range (204 kg for S01); the screen now says so and asks for a check with the buyer. The other nine styles match their documents.
9. **"Jump to day 12"** (`flow.jump_to_day12`, `POST /demo/jump`): demo workspaces and exporter roles only, the normal steps with default choices, a timeline entry, a stop before the floor report. A test compares it with the steps by hand: same forecast, same events.
10. **Polish:** place names and compliance as words; no table scrolls sideways at 1024 px; the intake reading survives a visit to another page.

**Also:** the plan page shows expected short pieces and rejects (233,571 against the basic plan's 459,502 BDT) and cash cost (1,765,173 against 1,618,480 BDT). "Naive plan" reads "basic plan" in the web app; the cached decision memo still says "naive".

**No live AI in a demo workspace.** Cached answers or labelled templates only. Two things a visitor starts can still call it: reading an email they changed or a PDF they uploaded, and a free question to Ask Bunon. Real accounts are unchanged.

**Item 6, proposal:** the standby F2314 is asked for 15,300 pieces, its whole risk-adjusted capacity, on a 16,800-piece order. 10,080 is enough: it is F0288's load, the larger of the two, and the most one district may hold (60%). Measured offline: the split is the same at 15,300 and at 10,080 when both planned factories accept (92.1%, 1,765,173 BDT) and when F0288 declines (F2314 takes its six styles: 91.6%, 1,796,147 BDT). At 6,720 a declining F0288 leaves no plan. If F1558 declines, there is no plan at any of the three quantities. The new message and the reading of the reply are not in the cache, so they need one live call each, or a template and hand entry. **Decided 24 Dec 2026:** keep 15,300 for the final; labels explain the standby request and the memo's "naive plan". Both changes wait until after it (HANDOFF.md section 4).

**Numbers unchanged:** 714,469 / 228,192 / 582,686 / 172,914 / 92.1% / 90.0% / 459,502 / 233,571. The MCP server's fields and numbers are unchanged.

**Tests:** API tests for each item; no live AI on any rescue path; the browser sweep adds the whole path with the network off in live mode (every outside connection refused and logged: none was tried; each click timed) and every page at 1024 px.

### D53: 25 Dec 2026: three display changes for the final (branch `demo-display`)

No engine, data or number change.
1. **Ask Bunon shows its steps.** "What the agent did" is open by default and sized for a projector: each engine call with its inputs in words (area, severity, days, limits, factories left out). The panel is wider and a new answer scrolls into view. The "cached" label stays.
2. **"Story so far"** on the day-12 page, only after "Jump to day 12": requests sent, the reply of the factory that sent the update (quoted), the approved split, the daily update. Built from the order's timeline, offers and updates; a step not in the timeline is not shown.
3. **`tools/warm_ask.py`:** `run_local.sh` and `run_local.bat` ask the first example once at start, in a visitor's own workspace. The saved demo results already held the three examples, so this confirms it and covers a missing or old file.

**Tests:** front-end tests for both displays; the network-off browser test asks the first example on every path and times it; `tests/test_warm_ask.py`.
