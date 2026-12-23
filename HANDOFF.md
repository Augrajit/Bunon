# HANDOFF: how to continue Bunon without the original assistant

Written 26 Nov 2026 on branch `v2`, brought up to date on 30 Nov 2026 (after D36). Read this together with `CLAUDE.md` (rules and commands), `PLAN_V2.md` (the approved plan; its decisions block wins) and `SPEC.md` (dated decision log, D1–D36).

**State in one paragraph.**
- **Where it lives.** `main` (the live app, https://buunon.streamlit.app/) and `v2` are the same. Every task is merged under the standing rule: `pytest -q` and the default click-through `pytest -m sweep -k "default or factory"` pass (the full sweep, 40+ min, runs once a day and before release; changed 30 Nov), the old `main` is tagged `pre-<task>`, then `main` fast-forwards.
- **The demo** is a fictional buyer's kids' T-shirt programme: 10 whole styles, 16,800 pieces, all subcontracted. The styles are modelled on 10 anonymised real delivery orders (D29–D30).
- **The success rule** comes from the interview: the programme ships by the buyer's date, and short pieces and rejects are a cost (D31). Synthetic lateness is calibrated so that the naive plan succeeds 90% of the time (a placeholder anchor).
- **The story:**
  - **Plan:** F0288 six styles, F1558 four, 92.1%, plus a new entrant F0882 with a priced trial style.
  - **Day 12:** F1558 at 64% of its daily target after a power cut, and the floor representative's count (42 of 60 workers) flagged.
  - **Rescue:** move S07 and S09 to F2829. The screen leads with the expected loss in taka (D52).
  - **Then:** QC, the track record and the timeline.
- **Cache:** everything replays offline from the LLM cache.
- **Persona text:** written by the developer and labelled so in the app (D33).
- **New front end (D39, working end to end locally; not deployed yet, DEPLOY.md):** a FastAPI layer (`api/`, D36) over the same service layer serves the React front end (`frontend/`, navy and cream, IBM Plex; STYLE_GUIDE.md). Milestone: end to end on the demo path by **10 Dec 2026**. Streamlit stays the backup and the live app until then.

---

## 1. The rules (never break these)

1. **The LLM never produces a number.** Enforced in code:
   - *Reading text* (`agent.parse_order`, `parse_reply`, `parse_update`, `parse_news`, `steer`): every value comes with `source_span`, a verbatim quote. `textnum.contains(text, span)` must find the quote, and `textnum.states_number(span, value)` / `states_date(span, value)` must confirm the quote states that value. Otherwise the value becomes `None` with status `rejected` or `missing`, and a human enters it.
   - *Writing text* (`agent.write_memo`, `analyst.answer`): the LLM may write no digits and no number words. It may use only `{{key}}` placeholders from a `FactSheet` (numbers computed by the engine) and `{{fac:F0123}}` for factories. `agent.check_text` rejects violations; then one retry; then a deterministic template.
   - *Decisions* the LLM suggests (accept/reject/counter, status) are settled by code (`validate_reply`: a "yes" with a lower verified quantity or a delay becomes "counter"; zero pieces becomes "reject").
   - News severity is a label only; its effect is the fixed `SEVERITY_TABLE` in `config.py`.
2. **Approvals.** Nothing is ever sent to a factory automatically. Every plan, split, rescue and outgoing message needs a click by an exporter role (`service._require_exporter`). "Sent" means "shown in the factory's in-app inbox". Only the Quality inspector records QC. Roles are recorded, never names.
3. **Offline demo.** `BUNON_LLM_MODE=offline` (default) reads only `data/llm_cache/`; a miss raises `CacheMiss` and the caller falls back to a template or hand entry, never an error. The cache key covers the provider, model, task, prompt version and the **exact prompt text**. So changing any of these invalidates cached answers: a prompt string, a `*_VERSION`, a demo input, persona text, or **anything that changes engine numbers** (they appear in memo and analyst prompts). After such a change:
   ```
   set BUNON_LLM_MODE=live   (needs GEMINI_API_KEY in .env; never print or commit it)
   .venv/Scripts/python.exe -m bunon.warm_cache
   ```
   Then walk the whole app once in live mode (the loop's offer/update/rescue parses are also warmed by `warm_cache`). Then switch back to offline and run `pytest -m sweep`: it fails if the intake answer is not cached. Live calls are capped: 40 per visitor session and 400 per day.
4. **Pseudonymisation (public repo).** Factories appear only as `F0001`–`F3196`, with coordinates rounded to 2 decimals and workers rounded to 50. Never commit or send to the LLM factory names, `os_id`, addresses, `data/raw/` (raw CSV) or `data/private/` (the ID mapping); both directories are gitignored. `agent.assert_pseudonymous` checks every prompt; `tests/test_data_gen.py` scans every DB cell.
5. **Synthetic is labelled.** All capacity, price and history data is synthetic (seed 42) and labelled "synthetic" in the UI. Personas are **hand-written by the team**, labelled simulated, and never generated by the LLM. Values marked `ASSUMPTION` / `PLACEHOLDER` in `config.py` wait for research (`RESEARCH_ASKS.md`); never tune them to improve results.
6. **Working method.** Work on `v2`. Commit after every working step with tests green and push to `v2`. Record each design change in `SPEC.md` with its reason and before/after numbers. Update `PROMPTS.md` when a prompt changes. Run `pytest -q` and `pytest -m sweep -k "default or factory"` before merging a UI change; the full `pytest -m sweep` once a day and before release. At each milestone, an independent reviewer (a person, or a fresh AI session) checks it against SPEC.md, rule 1, rule 2 and rule 3 before work continues.

---

## 2. Running it locally (Windows, Python 3.11)

```
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements-dev.txt
.venv/Scripts/python.exe -m streamlit run app.py            # http://localhost:8501
.venv/Scripts/python.exe -m pytest -q                        # ~260 unit tests, ~5 min; 5 skips on a clean clone are normal
.venv/Scripts/python.exe -m pytest tests/test_loop.py -q     # one file
.venv/Scripts/python.exe -m pytest -m sweep -q               # full click-through, 24 settings, 40+ min (daily and before release)
.venv/Scripts/python.exe -m pytest -m sweep -k "default or factory" -q   # pre-merge click-through, ~2 min
.venv/Scripts/python.exe -m bunon.personas                   # validate data/demo/personas.json
.venv/Scripts/python.exe -m uvicorn api.main:app --port 8000  # the API (docs at http://localhost:8000/docs)
.venv/Scripts/python.exe -m api.export_openapi              # after any API change: regenerate api/openapi.json
npm --prefix frontend run dev                                # the front end at http://localhost:5173
```

The login page has a "Continue as demo exporter" button; nothing typed there is checked or stored. In the sidebar, pick a role. To walk the loop: confirm the order → approve the plan → approve and send the sourcing round → "Go to day 2" → approve the split → "Go to day 12" → choose a rescue → approve, send → "Go to day 26" → switch the role to Quality inspector → Record QC → the track record appears.

---

## 3. What is built, file by file

### Engine (no LLM)
| File | What it does |
|---|---|
| `bunon/config.py` | Every constant and assumption: dates (`AS_OF` = 3 Jan 2027 = story day 0, `DATA_AS_OF` = 20 Nov 2026), tolerance 2%, QC days, CM 60 BDT and material 76.5 BDT (placeholders derived in DATA_PROVENANCE §6.1), defect and lot-rejection placeholders, `SEVERITY_TABLE`, LLM caps. |
| `bunon/schemas.py` | Pydantic contracts: `OrderConstraints`, `OptimizerParams`, `Candidate`, `AllocationPlan`, `BufferPoint`, `PlanResult`, `ReplanResult`, `ReliabilityForecast`, `ShockEvent`, etc. |
| `bunon/data_gen.py` | Builds `data/processed/bunon.db` from the private raw CSV: pseudonymous factories plus seeded synthetic job history (with QC columns). Needs `data/raw/factories.csv` (local only). |
| `bunon/reliability.py` | Empirical-Bayes forecast per factory (`eb-3`): on-time probability, delay distribution, capacity factor, defect rate and lot rejection. `fit(history, ids)`. |
| `bunon/simulation.py` | Monte Carlo `simulate(plan, forecasts, slack, ...)` → P(good pieces after QC by the deadline ≥ (1 − tol) × Q), seeded. |
| `bunon/optimizer.py` | `load_world`, `demo_order`, `build_candidates`, `solve_mip` (PuLP/CBC), `solve_baseline` (naive), `search_buffer`, `compare_three`, `baseline_to_match`, re-plans (`replan_exclude`, `replan_locked`, `replan_from_reply`), news events (`event_from_severity`, `adjust_for_events`, `search_with_events`, `assess_news`). |
| `bunon/programme.py` | The demo programme (D30): `load_styles` from `data/demo/docs/programme.json`, `as_programme`, fabric and material per style from the delivery orders' rates (D31). |
| `bunon/calibrate.py` | Calibration to the base rate (D31): `python -m bunon.calibrate --target 0.90` scales only the synthetic lateness (then shocks) until the naive plan hits the anchor; writes `data/calibration.json`, applied in `load_world` (`BUNON_CALIBRATION=0` turns it off). |
| `bunon/profiles.py` | New-entrant profiles (D31): `data/demo/factory_profiles.json`, `eligible_new_entrant` (a vouch and a site visit at most `NEW_ENTRANT_VISIT_DAYS` old). |
| `bunon/sensitivity.py` | Writes `SENSITIVITY.md`: one input at a time, and the calibration at anchors 0.80 / 0.90 / 0.95. |
| `bunon/anonymise.py` | Local only, never imported by the app (D29): real delivery orders in the ignored `data/Documents/` → `data/demo/docs/S01–S10.txt` + `programme.json`; mapping in `data/private/doc_mapping.json`. |
| `bunon/attribution.py` | Delay attribution rules (D23): `CATEGORIES`, `NewsEvent`, `Delay`, `matching_events` (district or national, during production). No LLM. |
| `bunon/loop.py` | The order loop's engine steps: `sourcing_list`, `draft_request` / `draft_rescue_request` (templates), `OfferTerms`, `split_from_offers`, `Forecast`, `forecast_after_update`, `last_rescue_day`, `RescueOption`, `rescue_move`, `rescue_options`. Constants `REPLY_DAY=2`, `UPDATE_DAY=12`, `QC_DAY=26`. |

### LLM layer
| File | What it does |
|---|---|
| `bunon/llm.py` | The only file that imports `google-genai` (model `gemini-3.5-flash-lite`). `LLMClient.complete_json(task, version, prompt, schema)` with the disk cache, modes, `CacheMiss`, `BudgetExceeded`; a tool session for the analyst. |
| `bunon/textnum.py` | Number and date checks for quotes: lakh grouping, `150k`, crore, Bangla digits, Banglish number words, day-first dates. `contains`, `numbers_in`, `states_number`, `dates_in`, `states_date`, `literal_numbers`. |
| `bunon/agent.py` | Intake (`parse_order`, `intake_v*`), decision memo (`FactSheet`, `factsheet_for_plan`, `write_memo`, `check_text`, `template_memo`), factory replies (`parse_reply`, `reply_v2`: decision, pieces, delay, rate, ship date), daily updates (`parse_update`, `update_v1`), news (`parse_news`), steering (`steer`), `assert_pseudonymous`. |
| `bunon/analyst.py` | "Ask Bunon" what-if loop: the LLM calls `run_simulation`, `solve_plan`, `compare_plans` (max 6 calls, logged), then answers with placeholders only. |
| `bunon/warm_cache.py` | Fills the cache for every scripted step (needs live mode and the key). |

### State and service
| File | What it does |
|---|---|
| `bunon/store.py` | SQLite per visitor session (`data/runtime/sessions/<32-hex>.db`). Tables in `SCHEMA` (orders, sourcing_rounds, messages, offers, allocations, progress_updates, forecasts, rescue_options, qc_records, payments, events, attributions, share_settings). `events` is append-only: the timeline on the story clock. Column-checked `insert`, `rows`, `update_messages`. `cleanup_sessions(24h)`. |
| `bunon/service.py` | No Streamlit import. `PlanSettings`, `compute_plans` → `PlanBundle`, what-if helpers, `factory_record` (synthetic history), and `OrderBook`: `confirm_order`, `advance_to`, `propose`, `decide`, `draft_round`, `approve_round`, `receive`, `record_offer`, `offer_terms`, `record_update`, `record_forecast`, `choose_rescue`, `send_message`, `record_qc`, `track_record`. Role checks live here. |
| `bunon/flow.py` | (D36) The order flow step by step for the API: offers, split, updates and floor reports, follow-up, brief or warning, rescue drafts, send and replies, QC pre-fill, story-clock moves (`advance`, in the loop's order only), the step of the order. Mirrors the Streamlit sections and calls the same `service.py` functions. `Engine` holds the world and caches plan bundles and forecasts in the process. |
| `api/main.py`, `api/models.py`, `api/openapi.json` | (D36) FastAPI, 40 endpoints. Headers `X-Bunon-Session` (32-hex, one store per visitor) and `X-Bunon-Role` (checked in `service.py`; 403 on a wrong role, 409 on an out-of-order step). Pydantic responses; the committed `openapi.json` is the front end's contract (`tests/test_api.py` fails on drift). Background precompute of the demo plan at start (`/health` → `ready`); `BUNON_API_WARM=0` skips it. CORS from `BUNON_API_ORIGINS`. |
| `bunon/decisions.py` | Legacy approval log (`BUNON_DECISIONS_DB`) and the draft purchase-order text. |
| `data/demo/personas_programme.json`, `floor_reports.json`, `factory_profiles.json` | The programme demo's simulated factories (F0288, F1558, F2314 standby, F2829 rescue), the floor representative's day-12 count and F0882's profile. All written by the developer (labelled in the app). `personas.json` below is the pre-D30 fixture, kept for the piece-split regression tests. |
| `bunon/personas.py` + `data/demo/personas.json` | Persona fixture: six simulated factories (F1856, F1064, F2184, F0824, F0288, F2829) and the scripted QC shares. Every message is currently `placeholder: true` (developer's stand-in). How to swap in the team's text: `data/demo/PERSONAS_GUIDE.md`. |
| `bunon/checkpoint.py` | Regenerates `CHECKPOINT_DAY2.md` (old milestone report). |

### UI
`app.py` renders only. Login gate → welcome → role switcher → three views: **Order timeline** (`view_timeline`: intake, plan + memo + approval, then `section_sourcing`, `section_offers`, `section_split`, `section_update`, `section_rescue`, `section_qc`, `section_record`, then "Ask Bunon" and the event timeline), **Show the maths** (`view_maths`), **Factory app** (`view_factory`, phone frame). LLM steps are memoised per session with `llm_once`. Look and feel: `.streamlit/config.toml` plus the single `THEME_CSS` block. **Hosting quirk:** Streamlit Cloud keeps imported modules, so `app.py` hashes `bunon/*.py` and reloads a fixed list of modules; any new `bunon` module **must be added to that list** (a test in `tests/test_service.py` checks this).

### Tests (`tests/`)
`test_engine.py` (optimizer, re-plans), `test_quality.py` (QC model), `test_agent.py` (quote rules, placeholder rule), `test_analyst.py`, `test_budget.py`, `test_data_gen.py` (privacy scan), `test_personas.py`, `test_service.py` (store, roles, cleanup, reload list), `test_loop.py` (the loop, payments, factory side, several updates), `test_attribution.py` (delay causes), `test_app_sweep.py` (`-m sweep`, Streamlit AppTest click-through at 24 settings), `test_factory_app.py` (`-m sweep`, the factory forms), `test_api.py` (D36: the demo path through the API with the published numbers, roles, sessions, OpenAPI contract).

---

## 4. Known issues, open items and the order of remaining work

**Known issues (current):**
1. `last_rescue_day` (piece split) may name a factory that was never asked. The whole-style version (`last_style_rescue_day`) uses the move's own rule.
2. The planner's capacity windows start on day 0, slightly optimistic against production starting on day 2 (item 10 below).
3. At a 95% calibration anchor Bunon is 0.3 points below the naive plan: correlated shocks are not in the optimiser's per-factory risk term (SPEC D31). This is reported, not tuned.
4. A rescue that moves styles to a new factory can lower the chance slightly, because the new factory adds lateness risk, while cutting the short-piece cost. The rescue table shows the chance, the cash cost, the expected short-piece cost and their total, so a person can weigh them.
5. QC and the track record work per factory, not per style (item 9 below).
6. One exporter per visitor store: "an exporter it has not worked with" is simulated (D26).
7. Attribution evidence is entered by hand. The automatic news check is roadmap only.
8. Same-day forecast rows: `record_forecast` writes once per day and factory (D22). The drop rule reads only earlier days, so it is unaffected.
9. **Backlog, not fixed (found 15 Dec 2026, D51):** after a factory falls behind, the engine treats its projected pieces as certain (`loop._certain`), so it can no longer be late in the simulation. The on-time chance can then show 100% while a factory is still thousands of pieces short. Example: on day 14, with both factories updated, the chance is 100% and F0288 is projected 3,840 of 10,080 pieces short. The short pieces appear only in the short-piece cost. Since D52 the day-12 screen leads with that cost and says the percentage counts dates only; the engine is unchanged. Whoever picks this up should decide how uncertain a projection is (a research question, not a tuning one), then re-pin the published numbers and re-warm the cache.
10. **After the final (decided 24 Dec 2026, not before; both need live AI calls):**
    - **The standby quantity (D52 item 6).** F2314 stays asked for 15,300 pieces, its full spare capacity, and the screen says why. Proposal: ask for 10,080 (F0288's whole load) and name the styles in the message. It changes `loop.sourcing_list` (engine) and needs the cached message and the reading of the reply refreshed. Measurements in SPEC D52.
    - **The decision memo's wording.** The cached memo says "naive plan" where the cards say "Basic plan"; a line under it explains the term. Changing it means one regeneration.
11. **Open:** a check of FACTORY_BANGLA.md by a Bangla speaker.

**Privacy (real documents):**
- **Where they live:** the real PDFs, the style-sheet OCR archive and the interview notes are only in the ignored `data/Documents/` on the developer's machine.
- **Never** commit them, upload them (or their OCR) to online notebooks, cloud drives or AI tools, or send them to Gemini.
- **Anonymiser:** `python -m bunon.anonymise data/Documents` (local) rewrites the anonymised `data/demo/docs/`. Keep `data/private/doc_mapping.json`, or the fakes change.
- **To check:** the style sheet was OCR'd in an online notebook before this rule was written down; its owner was asked to make it private or delete it.

**Waiting on others:**
- **The team:** a native-speaker review of the developer's persona text (optional since D33). If they reword a message: run `python -m bunon.personas`, re-warm, then run both test suites.
- **Research asks 24–29**, the failure base rate first. When it arrives:
  1. run `python -m bunon.calibrate --target <figure>` and `python -m bunon.sensitivity`;
  2. re-pin `tests/test_styles.py::test_published_demo_numbers`;
  3. update README, VIDEO_NOTES and SPEC;
  4. re-warm the cache.
- **Older asks 11–23:** placeholders such as overtime, payment terms, salvage, mismatch threshold and output threshold. Never tune them.
- **The interviewee:** whether "move part of a running style" ever happens. It stays disabled until then (`config.RESCUE_SPLIT_RUNNING_STYLE`).

**The order of remaining work (agreed 28 Nov 2026, updated 29 Nov):**
1. **Now, done (D33):**
   - persona label "written by the developer";
   - the memo and the warning name the styles and the short-piece cost;
   - an expected total cost per rescue option;
   - a Bangla-safe junk filter for the analyst;
   - the old scripted factory replies removed from "Show the maths";
   - this docs tidy-up.
   - **D37-D39 (30 Nov), the new front end works end to end locally on the demo path** (`frontend/src/app/`, ratings D37, the sweep rule D38). Done: the prototype's invented data and calculations deleted; types from the contract; navy and cream with IBM Plex; every screen in demo order; ratings; Vitest tests; phone width checked (no horizontal scroll at 375 px); hosting prepared (`Dockerfile`, `api/serve.py`, `api/snapshot.py`, `DEPLOY.md`; Render, D40). **Left, in this order:**
     1. **Deploy on Render** (one free web service, D40; needs the team's Render account and the Gemini key as a secret): DEPLOY.md. Then walk the demo path on the deployed site once, and time the wake-up.
     2. **The logo:** the team drops its approved logo into `frontend/src/brand/logo.svg` (one file; until then the app shows "বুনন Bunon" as text). The login photo is confirmed and shipped (DATA_PROVENANCE §5).
     **Resolved 1 Dec 2026 (D42):** the examples were slow on Render because the optimiser broke a six-way tie between equally good style assignments differently on Linux, so the plan (and every AI prompt naming styles) differed from Windows. A fixed tie-break now gives the same plan everywhere; on Render the snapshot loads all 7 results, the memo comes from the cache and the three examples answer in 0.1 s. Render timings for a changed order (D41): first plans 149 s, full comparison 289 s.
     3. **Off the demo path on Render (D41):** a changed order and new questions run as background jobs with progress; the timings on Render are in SPEC D41.
     4. **Polish before the pitch:** done 2 Dec (D46): nothing below 14 px, darker secondary text, and the factory form starts from its own last update. Still to do: one pass on the real projector, and the steering what-ifs (cut item 3) only if time allows.
     5. Then the renewal order below.
   - **D36 (30 Nov), the FastAPI layer done** (`api/`, `bunon/flow.py`), plus the logo sign-off sheet.
   - **D35 (29 Nov), Step A done:** the order flow is in `bunon/service.py` and Streamlit calls it. The floor-count label is fixed and the brief box (`brief_v1`) is in. Then the FastAPI layer (D36, done), the front end (above), then the renewal order below.
   - **D34 (29 Nov):** the costing sheets and challans are recorded as research input (RESEARCH_ASKS.md "Evidence received", asks 30-31; DATA_PROVENANCE.md §9). No engine change and no real values in the repo.
   - **D49 (11 Dec):** each factory in the approved split confirms its order in the factory's app before production (day 12 waits). Choosing a factory role opens the factory's app. The demo path gains two confirmations (README step 3); the Streamlit backup is unchanged.
   - **D48 (4 Dec):** a browser click-through of the new web app (`tests/test_web_sweep.py`, Playwright, headless Chromium): the demo path with its pinned numbers, the accounts and factory isolation, the delivery orders, the Marketplace and Plans pages, and phone width. Two of its tests run in the pre-merge click-through and all four in the full sweep. One-time set-up on a new machine: `python -m playwright install chromium`.
   - **D47 (3 Dec):** storage on Postgres when `DATABASE_URL` is set (Neon; one schema per workspace; SQLite stays local). Accounts: exporter, floor representative (join code), and factory owner (own requests only). Passwords are scrypt hashes and sign-in uses HttpOnly cookies. Demo accounts and "Reset demo"; demo plans (proposed prices, no payment); the Marketplace as a full page. **To finish on the host:** the product owner adds Neon's `main` string to Render as `DATABASE_URL` and the `test` string to `.env` as `BUNON_TEST_DATABASE_URL`; then run `pytest tests/test_postgres.py` once and check the restart test in DEPLOY.md step 5.
   - **D45 (2 Dec):** a stated fabric cause is checked against the challans (exporter's side suggested only when a challan shows the fabric late; planned handover = production start, since the demo delivery orders have no date); `python -m bunon.doc_eval` (accuracy once `data/demo/docs/answer_key.json` exists, `--quote-report` meanwhile); layout-aware text (`bunon/pdftext.py`), so the ten demo orders now read with 0 of 1,445 values emptied (was 82). **Style-sheet check: only if the team's answer key arrives by 10 Dec.** Trims-waste check and the Excel layout: README roadmap.
   - **D44 (2 Dec), §b and §c built:** "Or read the delivery orders" on Intake reads the ten anonymised demo orders (cached; `bunon.warm_cache` re-reads them) or an uploaded text-layer PDF (paid key only, like photos), every value quoted and checked; the code's cross-checks show both values side by side (S01's ".1 KG" against "1 KG"); "Use these N styles" sends the confirmed styles with the order. Left from the renewal item 2.1-2.2 below: the Excel-made delivery-order layout, the style-sheet check, the trims-waste check, the challan date in delay attribution, and the §d accuracy harness.
   - **D43 (2 Dec), photo reading built, against a stand-in AI:** a photo of a register page or a fabric challan is read into fields a person confirms (follow-up: "A page of the factory's register"; fabric & handover: "Record fabric received"). **Photo reading is OFF** until billing is on: `BUNON_GEMINI_PAID` is unset, so the server says "photo reading not enabled on this server" and the forms are typed. **When billing is on** (the product owner confirms, expected within about a week):
     1. In Google AI Studio / Cloud, confirm the key's project has billing enabled (paid tier). Only then set `BUNON_GEMINI_PAID=1` in `.env` (local) and, if uploads should be read live on the site, in the Render service's environment.
     2. The team adds its hand-written demo photos with invented names to `data/demo/photos/` with their side files and typed answer keys (format in that folder's README).
     3. Warm the photo cache and measure accuracy in one step: `BUNON_LLM_MODE=live` and `BUNON_GEMINI_PAID=1`, then `.venv/Scripts/python.exe tools/eval_photos.py`. It reads each demo photo once (cached in `data/llm_cache/` by the photo's SHA-256) and prints field accuracy; put the result in SPEC D43.
     4. Commit the photos, side files, answer keys and the new cache files; run the pre-merge checks; merge. The demo then replays the readings offline (no key needed on Render to replay).
     5. Never put real photos in `data/demo/photos/`; real ones only with `tools/eval_photos.py --real` (local, paid key, private cache).
2. **After the renewal, in this order (set 29 Nov 2026):**
   1. **Fabric delivery evidence, built together with §c cross-document checks.** Use hand-typed, anonymised values from the challans (a person types them into a private file; the existing anonymiser mapping gives the same companies the same fakes).
      - **A typed "inputs delivered" record per factory:** date, kg, rolls, style and colour.
      - **Fabric received against the delivery order's booking,** so fabric short or late shows before production.
      - **In delay attribution:** a factory's "fabric came late" is checked against the challan date by code.
      - **§c checks:** totals within a delivery order; net + waste = booking (including handwritten totals); fabric rate per dozen against similar styles (S01's 0.1 kg/dzn); the style sheet against the delivery order (from the teammate's hand-made answer key, not the online OCR); trims waste 2% vs 3% (research ask 31).
   2. **§b document intake** (DOCS_PROPOSAL.md): the AI reads an anonymised delivery order into a structured order, every value quoted, with new `textnum` cases for sizes such as "10/12" and ".1 KG". It must handle both delivery-order layouts (the generator's and the Excel-made one).
   3. **Items 9-10:** QC and the track record per style; capacity windows start on day 2 (known issue 2). Item 10 changes the pinned numbers: re-pin and re-warm.
3. **The final week:** the release check (HANDOFF 5.5): a clean clone, `pytest -q`, `pytest -m sweep`, a privacy scan of every published file (database, cache, `data/demo/docs/`, fixtures), live timing on Streamlit Cloud, then tag. Also record the video (`VIDEO_NOTES.md`, under 181 s).
4. **Optional, if time is left:** §d accuracy evaluation, §g learn-from-past-orders library, the real-user test (5.3).

Open questions for the product owner:
- The final submission deadline (assumed about 24 Dec; live final 26 Dec).
- The Gemini tier of the current key (AI Studio); a paid tier is needed for any real-user test with real messages.

---

## 5. Remaining milestones as task lists

Conventions for every task: engine code stays free of LLM calls and Streamlit; `OrderBook` methods check roles, write an event with the acting role, and are idempotent (re-running a Streamlit rerun must not duplicate rows); row ids are scoped as `f"{order_id}:..."`; any new `bunon` module goes into `app.py`'s reload list. After each task: `pytest -q`, commit, push to `v2`. At the end of a milestone: `pytest -m sweep`, update SPEC.md, README numbers if changed, reviewer.

### Milestone 1: thin loop (D14, done) — leftovers
1.1 **Exporter payment record** (PLAN_V2 cut b). **Done (SPEC.md D15):** `amounts_due`, `record_payment(order_id, factory_id, role)` (pays on today's story day; the amount is computed), `exporter_record`, `section_payments`. What was planned:
   - `service.OrderBook.record_payment(order_id, factory_id, amount_bdt, due_day, paid_day, role)`: exporter roles only; `paid_day ≥ 0`; idempotent per factory; event `payment_recorded`.
   - `OrderBook.exporter_record(order_id) -> dict`: `{"payments": n, "on_time": k, "on_time_rate": k/n or None, "avg_days_late": float or None}`, computed only from the `payments` table.
   - Amount due per factory = approved allocation qty × the line's unit price (code, `due_day` = QC day + a payment term in `config.py`, marked PLACEHOLDER).
   - UI: `section_payments(oid)` after QC; table + "Record payment" per factory.
   - Tests: only exporter roles; on-time rate recomputes exactly; idempotent.
1.2 **Repeated causes, counted by code** (PLAN_V2 §0 item 2). **Done (SPEC.md D16)**; field names `delays_reported`, `delays_without_cause`, `cause_repeats`. What was planned: `track_record` gains `updates_without_cause` (count of updates whose cause did not pass the quote check) and `cause_repeats` (same cause text more than once). UI wording: "no specific cause given", never "excuse". Test: two updates with the same cause → repeats = 1.

### Milestone 2: factory side (PLAN_V2 schedule 5–9 Dec)
2.1 **Factory answers a request in the phone view.** **Done (SPEC.md D17).** What was planned: `view_factory`: for each sent request without an inbound reply, buttons Accept / Decline and a form "pieces I can make" + "days late" + free text. `OrderBook.factory_reply(order_id, factory_id, decision, qty, delay_days, text, role)`: factory roles only (`FACTORY_ROLES`), writes an inbound message (`kind="offer_reply"`, `is_simulated=0`, source `platform`) **and** an offer row directly (numbers typed by the factory are the factory's own statement, so no LLM is involved). Test: exporter role refused; offer row matches the form.
2.2 **Factory daily update form.** **Done (SPEC.md D17)**; the exporter still sees updates only from day 12. What was planned: Same view: "pieces finished so far", "days late (0 if on time)", "reason" (free text). `OrderBook.factory_update(order_id, factory_id, pieces_done, delay_days, cause_text, role)` → `progress_updates` row and event `progress_update_received`; the exporter's `section_update` uses the latest update per factory (not only the scripted one). Test: exporter role refused; forecast uses the new update.
2.3 **Offer parser with price and ship date** (`reply_v2`). **Done (SPEC.md D20)**; known issue 1 fixed. Planned:
   - `agent.ReplyLLM` gains `price_bdt_per_piece: FloatField`, `ship_date: DateField`; `REPLY_VERSION = "reply_v2"`; prompt adds both with the same "copy the exact words" rule.
   - `validate_reply(reply, out, planned_qty, asked_price=None)`: price must be quoted and stated (`states_number`); ship date via `states_date`; a price far outside `config.PRICE_RANGE_BDT` (new, PLACEHOLDER) is flagged in notes, not dropped. **Decision rule fix:** a stated price ≤ `asked_price` with no lower quantity and no delay is *accept*, not counter; a price above it is *counter*.
   - `service.record_offer` stores `price_bdt_per_piece`, `ship_date`; `loop.OfferTerms` gains `price`; `split_from_offers` uses the offered price instead of the candidate's synthetic price when present.
   - Tests in English, Banglish and Bangla for each field (persona `expected` answer keys); F2829's reply → accept; F2184 → counter on price.
   - Then re-warm the cache (rule 3) and update PROMPTS.md (A2 reply_v2).
2.4 **Done (SPEC.md D21)** as `agent.write_message(kind, facts, language, template)` (`message_v1`). Planned: input a `FactSheet` with `{{qty}}`, `{{finish_by}}`, `{{gsm}}`, the factory as `{{fac:F…}}` and the language; output text with placeholders only; `check_text` → one retry → `loop.draft_request` template. Test: a draft with a digit is rejected and falls back; rendered drafts contain exactly the plan's numbers.
2.5 **Persona swap.** When the team delivers text: replace messages in `data/demo/personas.json`, set `placeholder: false`, run `python -m bunon.personas` (checks every expected number is written in the text), re-warm, adjust `loop.UPDATE_DAY` only if their update is on another day, record in SPEC.md.
Check it works: open the Factory app view at phone width (`resize_window` mobile, or a narrow browser), answer a request as Factory owner, see it in the exporter's offers table.

### Milestone 3: follow-up, warning, rescue (10–16 Dec)
3.1 **Done (SPEC.md D22)** as `loop.forecast_from_updates(world, b, point, cands, updates: list[loop.Update])` and `OrderBook.updates`. Planned: **Several updates per factory.** `loop.forecast_after_update` already takes one `(factory_id, pieces_done, delay_days, day)`; add `loop.forecast_from_updates(world, b, point, cands, updates: list[dict], day) -> list[Forecast]` that applies the latest update per factory, all taken as certain together (extend `_certain` to a set of ids). Test: two late factories → shortfall is the sum; on-plan updates leave P unchanged.
3.2 **Done (SPEC.md D21, D22):** the drop between two updates is `loop.chance_dropped` with `config.WARN_DROP_PP` (PLACEHOLDER, ask 19). Earlier: `agent.write_warning` (`warning_v1`) and `loop.warning_level` (on track / watch / below target, from the target, no new threshold). Still open: a warning on a drop between two updates. Planned: **Warning module** (`loop.warning(fc, prev_p, target) -> Warning(severity, facts)`), severity from fixed thresholds in `config.py` (`WARN_DROP_PP`, PLACEHOLDER). Explanation text: `agent.write_warning` under the placeholder rule, template fallback. Test: no warning without a forecast drop; text has no digits outside placeholders.
3.3 **Done (SPEC.md D19)**, including the overtime request draft; the QC pre-fill with the surge is done too (D27, `OrderBook.expected_pieces`), and the LLM-written draft (3.4, D21). **Surge option** in `loop.rescue_options`: same factory adds overtime capacity `config.SURGE_SHARE` (PLACEHOLDER) at `config.SURGE_PRICE_FACTOR`; only if its projection plus surge covers the shortfall. Test: surge never exceeds capacity × (1 + share).
3.4 **Done (SPEC.md D21):** rescue and overtime requests through `agent.write_message`.
3.5 Fix known issue 5: start capacity windows on `loop.REPLY_DAY` in `split_from_offers` (pass a start day into `build_candidates` or shrink `window_days`). Record before/after numbers in SPEC.md.

### Milestone 4: track record (10–16 Dec)
4.1 **Record across orders.** **Done (SPEC.md D18)** as `OrderBook.factory_platform_record(factory_id) -> dict`, within one visitor store (a shared store across exporters is not built). Planned: over all orders in the store: acceptance rate, on-time rate, QC pass rate, average reported delay, from `source='platform'` events/rows only; synthetic history shown separately (`service.factory_record`). Test: metrics recompute exactly from rows; simulated persona events are labelled.
4.2 **Done (SPEC.md D23)** as `bunon/attribution.py` (rules), `agent.suggest_attribution` (`attribution_v1`), `OrderBook.record_news / delays / decide_attribution / dispute_attribution`. Planned: **Delay attribution** (cut a, `agent.suggest_attribution`, task `attribution_v1`): input the update texts and recorded news events in the same district and days; output a category with a quote. **Code rule:** `outside_event` only if a matching recorded event id exists, else at most `unclear`. Human decides (exporter role); the factory can dispute (factory role) → `attributions` row. Tests for both branches.
4.3 **Done (SPEC.md D26)** as one switch per factory (`OrderBook.set_record_sharing`, `record_for_exporter`). Planned: **Factory controls sharing** (`share_settings`): factory role sets per-field visibility; the exporter view hides private fields. Test.

### Milestone 5: polish and release (17–24 Dec)
5.1 **Done; the published numbers are now pinned in `tests/test_styles.py::test_published_demo_numbers` (D31). The text below describes the pre-D30 piece-split pins, kept in `tests/test_loop.py::test_piece_split_demo_numbers`.** Originally: `tests/test_loop.py::test_published_demo_numbers`. Demo fixture frozen: a test asserts the README/SPEC demo numbers (split 84.1%, projected 9,800, shortfall 3,300, P 81.8%, last rescue day 16, move 85.6% / +34,813 BDT since D20) so script, README and video stay consistent. Update them whenever the engine or fixture changes.
5.2 **Done (SPEC.md D25)**, plus a second update day (`loop.UPDATE_DAY2 = 14`, F0288 placeholder update). Planned: Story-clock jump buttons for the 3-minute pitch (PLAN_V2 §7): "Day 2 replies", "Day 12 update", "Day 26 QC" each replays to that checkpoint.
5.3 Real-user test (one merchandiser, paid tier if real text, consent), notes in SPEC.md.
5.4 Docs pass (README, SPEC, PROMPTS, DATA_PROVENANCE): done 28 Nov 2026 (D33). Video under 181 s: still to record, from `VIDEO_NOTES.md`.
5.5 Release check: clean clone, `pytest -q`, `pytest -m sweep`, privacy scan, live timing; merge `v2` → `main` only with approval; tag.
Cut order if behind (PLAN_V2 §9): 0a phone frame → narrow page, 0b analyst/steering off the UI, then attribution, payments, Bangla, polish. Never cut: order → sourcing → follow-up → warning → rescue → record.

---

## 6. Where to look when something breaks

- **Sweep says "timeline missing" or pydantic `model_type` errors:** a module is missing from `app.py`'s reload list.
- **Sweep fails at intake / memo shows the template:** cache miss; something in the prompt changed (rule 3).
- **Different numbers between runs:** look for unordered sets/dicts feeding the optimizer or a prompt; sort by `(-qty, id)` as the re-plan diff does.
- **A visitor sees another's data:** stores are per visitor session; check `store.session_db_path` and `BUNON_STORE_DIR`.
