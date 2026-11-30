# Front-end plan: React UI over a FastAPI layer (29 Nov 2026, approved)

**Status (30 Nov):** Step A done (D35); the FastAPI layer is built (`api/`, SPEC D36: 40 endpoints, OpenAPI contract, 16 API tests). **Update (30 Nov):** the front end is wired to the API end to end on the demo path (SPEC D39), with ratings (D37), tests and hosting prepared (DEPLOY.md). Left: deploy on Render (D40, DEPLOY.md), the team's logo file.

Nothing here is built yet. The design and information architecture come from the teammate's AI Studio prototype
(https://github.com/TanimTries/Buunon, commit 9d12d16), read on 29 Nov 2026. The engine does not change. Every
number on screen comes from the API, and the Streamlit app stays as the backup.

## 0. What the prototype is

- **Stack:** React 19 + TypeScript + Vite 8, Tailwind v4, Lucide, Motion. About 13,500 lines, all client-side.
- **Invented content:** `src/data/demoData.ts` (2,031 lines) holds every number, name and text.
- **Its own calculations:** four modules in `src/logic/` (`orderMath.ts`, `deepMath.ts`, `marketplace.ts`, `chatbot.ts`) compute figures, plus a scripted "AI" chat.
- **Tests:** the only tests are four logic test files (`src/logic/*.test.ts`). There are **no UI tests**, and no test runner is configured in `package.json`. "Keep UI tests" therefore means adding them (§5).
- **Unused dependencies:** `package.json` pulls in `@google/genai`, `express` and `dotenv`, left over from AI Studio's server template. They are removed; the browser never holds an API key.
- **`public/` assets:**
  - **Logo** (`image_38cee2cf.png`): a Latin-script logo, replaced by বুনন (§4).
  - **Watercolour background:** removed (plain backgrounds).
  - **Four other AI Studio images:** removed unless used.
  - **A PDF of the plan:** it carries a team member's full name, so it is **not** shipped in the public front end.
  - **Login and factory-floor photos:** the login photo is kept, with its source and licence recorded in DATA_PROVENANCE.md before it ships (AI-generated in AI Studio, by its file name; to confirm with the teammate).
- **Factory names:** none of the prototype's 9 factory names matches the Open Supply Hub list; I checked locally. The buyer companies and people (with `.de`, `.es`, `.co.uk` emails) could be real firms, so all of them are replaced (§4).

## 1. Architecture

```
React (static host)  --HTTPS/JSON-->  FastAPI (api/)  -->  bunon/service.py  -->  engine (unchanged)
                                                     \->  analyst.py / agent.py (same cache, placeholder and quote rules)
Streamlit app.py (backup)  ------------------------->  bunon/service.py (same functions)
```

**Step A: move the order flow out of `app.py`.** A few steps of the order flow live only in `app.py`:
- `_forecast` (split, forecast from updates, last rescue day, rescue options);
- `_split`, `_warning_text` and `_write_msg`;
- the memo, re-plan memo and intake helpers;
- the reply reading and the attribution suggestion.

They move into `bunon/service.py` as `OrderBook` methods or module functions. Both the API and Streamlit then call the same code. This is a refactor, not an engine change; the unit tests and the full sweep prove the Streamlit app is unchanged.

**Visitor sessions.** The API keeps one SQLite store per visitor, exactly as now (`store.session_db_path`):
- the browser holds a random 32-hex session id (`X-Bunon-Session` header, kept in `localStorage`);
- the API rejects anything else, as `session_db_path` already does;
- the LLM limits stay: 40 calls per session and 400 per day.

**Response models.** Every response is a Pydantic model, so the OpenAPI schema is the contract. The TypeScript types are generated from it (`openapi-typescript`), and contract tests check both sides (§5).

**Number formatting.** All numbers are computed by the API. The front end only formats them: thousands separators, ৳/BDT, %, dates. No arithmetic in TypeScript.

## 2. Screen-by-screen mapping to API calls

`OB.` is `OrderBook` in `bunon/service.py`. Calls marked **[move]** come out of `app.py` in Step A. Calls marked **[new]** are a small service addition, with no engine change.

### Login (`LoginPage`)
- **Shows:** exporter / factory tabs, one-click demo, the login photo.
- **API:** `POST /session`: creates the visitor store and returns the session id and the demo roles (`store.ROLES`).
- **Removed:** the email and phone fields; the "verified mobile number" copy.

### Top bar, side menu (`TopBar`, `SideMenuDrawer`)
- **Shows:** view switcher (Exporter / Factory / Marketplace / Deep Math), role switcher, synthetic-data notice, logo বুনন.
- **API:** `GET /meta`: the synthetic-data notice text, the data snapshot date and the calibration anchor (`calibrate.load()`).
- **Cut entirely** from the side menu: Synergy, History, Theme. Profile shows only `GET /exporter/record`.

### Exporter dashboard: order tabs + 6-step bar (`StageTimeline`)
- **Order tabs:**
  - `GET /orders`: the visitor's orders (`store.orders`). There are no invented extra orders; a new order comes from intake.
  - `GET /orders/{id}`: the story day, the step and `OB.timeline`.
- **The 6 steps.** Each step is derived from the story clock and recorded events, never set by the front end:
  1. intake;
  2. negotiation (sourcing round + offers + split);
  3. fabric & handover;
  4. follow-up & rescue;
  5. gate QC;
  6. track record.

### Step 1: Intake (`Stage1Intake`)
| On screen | API |
|---|---|
| Buyer email | `GET /demo/email` (`C.DEMO_EMAIL_PATH`, the fictional programme email) |
| Parsed fields with quotes | `POST /intake/parse` → `agent.parse_order` (quote rule; cached) **[move]** |
| Attached styles (10 styles, 16,800 pcs) | `GET /programme` → `programme.load_styles` (+ material per piece) |
| Confirm order | `POST /orders` → `order_from_intake` + `OB.confirm_order` (exporter roles only) |

### Step 2: Negotiation (`Stage2Negotiation`)
| On screen | API |
|---|---|
| Plan: factories, styles, pieces, chance, cost, short-piece cost | `GET /orders/{id}/plan` → `compute_plans` (`PlanBundle`: rec, comparison, frontier) |
| Decision memo (AI, with source badge) | `GET /orders/{id}/memo` → `agent.write_memo` **[move]** |
| New entrant and trial style | `GET /orders/{id}/new-entrants` → `new_entrants`, `trial_style` |
| Approve plan | `POST /orders/{id}/decisions` → `OB.propose` / `OB.decide` |
| Request drafts (AI-written, checked) and send | `GET/POST /orders/{id}/round` → `OB.draft_round`, `OB.approve_round` |
| Factory replies and offers table | `POST /orders/{id}/advance` (day 2) → `OB.receive`, `OB.record_offer`; `GET /orders/{id}/offers` → `OB.offer_terms` |
| Split from offers | `GET /orders/{id}/split` → `loop.split_from_offers` **[move]**; approve as above |
| Counter-offer reply text | read by `agent.parse_reply` (quote rule). The prototype's `hardcodedCounterReply` is deleted |

### Step 3: Fabric & handover (`Stage3FabricHandover`)
- **What the engine has today:**
  - fabric per style (kg per dozen by size range, waste) and material per piece: `GET /programme`;
  - the exporter supplies the fabric (interview).
- **Planned:** the "inputs delivered" record and fabric checks are HANDOFF item 1 (fabric delivery evidence with §c), after the renewal.
  - Until then this step shows the booking per style from the API and a single line saying delivery tracking is coming.
  - Nothing is invented.
- **Removed:** samples, machines on loan, tech-pack checklist, colourway allocation figures. None of them exist in the engine.

### Step 4: Follow-up & rescue (`Stage3FollowUp`)
| On screen | API |
|---|---|
| Daily updates (factory report, floor representative's count, attendance) | `GET /orders/{id}/updates` → `OB.updates`, `OB.report_mismatches`; `POST /orders/{id}/floor-report` → `OB.floor_report` |
| Forecast per factory, output vs daily target, chance, last rescue day | `GET /orders/{id}/forecast` → `loop.forecast_from_updates`, `loop.last_style_rescue_day` **[move]** |
| Warning text (AI, with source badge and level set by code) | `GET /orders/{id}/warning` → `agent.write_warning` **[move]** |
| Rescue options: chance, cash cost, expected short-piece cost, total | `GET /orders/{id}/rescue` → `loop.rescue_options` **[move]**; `POST .../rescue/choice` → `OB.choose_rescue` |
| Rescue / overtime drafts and send | `GET/POST /orders/{id}/rescue/messages` → `agent.write_message`, `OB.send_message` **[move]** |
| Delay cause (AI suggests, person decides, factory disputes) | `GET/POST /orders/{id}/attribution` → `OB.delays`, `agent.suggest_attribution`, `OB.decide_attribution` |

### Step 5: Gate QC (`Stage4QualityControl`)
- **API:** `POST /orders/{id}/qc` → `OB.record_qc`. `GET` pre-fills from `OB.expected_pieces`.
- **Removed:** the defect breakdown by type. The engine records received and rejected pieces only. The prototype's tolerance verdict (`evaluateQcTolerance`) is removed: since D31, tolerance is not a gate, and short pieces show as a cost.

### Step 6: Track record (`Stage5TrackRecord`)
- **Both sides' records:** `GET /orders/{id}/record` → `OB.track_record`, `OB.exporter_record`, `OB.amounts_due`; `POST /payments` → `OB.record_payment`.
- **Ratings:** stars are not in Bunon. A record is verified events. The rating is shown as the factory's on-time rate, QC pass rate and answered requests (`OB.factory_platform_record`). If the team wants stars, that is a **[new]** service table plus a product decision (§6).

### Factory dashboard (`FactoryMobileView`)
| Section | API |
|---|---|
| Incoming requests: accept / counter / decline | `GET /factory/{fid}/inbox` → `store.messages`; `POST /factory/{fid}/reply` → `OB.factory_reply` (factory roles) |
| Daily update (pieces, days late, workers present / planned) | `POST /factory/{fid}/update` → `OB.factory_update` |
| Own record and rating | `GET /factory/{fid}/record` → `OB.factory_platform_record`, `factory_record` (synthetic history, labelled) |
| Sharing choice | `POST /factory/{fid}/sharing` → `OB.set_record_sharing` |
| Dispute a delay cause | `POST /factory/{fid}/dispute` → `OB.dispute_attribution` |
| "Math & Margins" | Cut: the factory's own economics are not in the engine |
| "Request exporters / verified exporters to pitch" | Cut: exporter search is roadmap |

### Marketplace (`MarketplaceView`)
| On screen | API |
|---|---|
| Factory profiles: district, capacity, workers, capability, QC, on-time, record shared or not | `GET /factories?rank=interview` → candidates ranked by `loop.rank_key`, `OB.record_for_exporter` |
| Vouches, site visits, trial path | `GET /factories/{fid}/profile` → `profiles.load`, `eligible_new_entrant`; trial price from `trial_style` |
| Spare capacity | the candidate's risk-adjusted window capacity (synthetic, labelled) |
| "Cheapest CM / Highest Rated / Most Paid Exporters / Promising" tabs, exporter list | Cut. "Most paid" and exporter cards need data Bunon does not have; ratings are not stars; "Promising" maps to the new-entrant flag |
| Unsold lots | Cut: not in the engine (roadmap: factories posting free capacity) |

### Deep Math (`DeepMathAnalysis`): separate view
- **API:** `GET /orders/{id}/maths`. It returns:
  - the funnel (`data_gen` report);
  - reliability forecasts per candidate;
  - the plan comparison (naive / naive + over-cut / Bunon);
  - the over-cut frontier;
  - the cost breakdown: production, material, transport, fixed, buffer, expected short-piece cost;
  - the calibration and sensitivity summary.
- **Charts:** plain bars or lines, no new design.
- **Removed:** the prototype's labour, rent and utilities waterfall, the factory floor economics simulator and its sliders (`computeExporterDeepMath`, `computeFactoryDeepMath`). None of those figures exist in the engine.
- **What-ifs:** if sliders stay, they become steering. `POST /orders/{id}/steer` → `agent.steer` + `compute_plans` re-runs the engine.

### AI chat button (`AiChatbotWidget`)
- **API:** `POST /orders/{id}/ask` → `analyst.answer`: the real tool loop, a maximum of 6 calls, the same cache, placeholder and junk rules. The response returns the answer plus the logged tool calls and the source (live / cache / template).
- **Quick prompts:** the three fixed example questions, labelled "examples", not AI output.
- **Deleted:** `chatbot.ts` and every scripted reply.
- **When nothing is cached:** offline or over budget, the chat says "AI unavailable", plus the template answer if one exists, labelled as a template.

### Synthetic-data notice
- **Shown:** on every screen, from `GET /meta`.
- **Says:** factories are real but pseudonymous; capacity, price and history are synthetic; personas are written by the developer.

## 3. Every place the prototype shows invented data, and what replaces it

| Where (prototype) | Invented data | Replacement |
|---|---|---|
| `data/demoData.ts` `ORDER_META`, `BUYER_EMAIL_FULL`, `BUYER_EMAIL_TLDR`, `PARSED_ORDER_FIELDS` | 150K order, a named German buyer and person, an email address, parsed fields | `GET /demo/email`, `POST /intake/parse`, `GET /programme` |
| `createInitialCandidates()` | 5 named factories, distances, capacity, prices, on-time and QC %, notes, scripted negotiation threads, `hardcodedCounterReply` | `GET /orders/{id}/plan`, `/round`, `/offers`, `/split`; replies from the persona fixture, read by `parse_reply` |
| `createInitialDailyUpdates()`, `SUPERVISOR_QUICK_CHIPS` | Day-by-day floor updates, Banglish chips | `GET /orders/{id}/updates`. Chips are removed or become plain form presets with no numbers |
| `RISK_BRIEFING_FULL/TLDR`, `RESCUE_DECISION`, `INITIAL_RESCUE_DRAFT` | A scripted "AI" risk briefing (power outage), a rescue decision and draft naming people | `GET /warning`, `/rescue`, `/rescue/messages` (AI under the placeholder rule, or template, labelled) |
| `INITIAL_QC_SUBMISSION` | Delivered, accepted and rejected pieces, defect breakdown | `GET/POST /orders/{id}/qc` |
| `FAULT_ATTRIBUTION_FULL/TLDR` | A scripted cause analysis | `GET /orders/{id}/attribution` |
| `createInitialSubcontractorRecord()`, `createInitialExporterRecord()` | 95% on-time payment, 8-day average, ratings, trade licence, **phone +880 1711-842910** | `GET /orders/{id}/record`, `/exporter/record`, `/factory/{fid}/record`. Phone and licence deleted |
| `FACTORY_INCOMING_FULL/TLDR`, `FACTORY_SUGGESTED_DECISION`, `FACTORY_HISTORY_ROWS` | A scripted request summary and "AI" suggestion, history rows | `GET /factory/{fid}/inbox`; history from `factory_record` (synthetic, labelled) |
| `createInitialUnsoldLots()` | Unsold lots with prices and QC grades | Cut (roadmap) |
| `createInitialMarketplacePartners()` | Partner names, ratings, CM rates, payout totals, "promising" | `GET /factories`, `/factories/{fid}/profile` |
| `createInitialOrderProjects()` (3 orders) | Three invented orders with buyers, POs and stages | `GET /orders` (the visitor's real orders) |
| `createInitialFactoryRequests()`, `createInitialExtraFactoryOrders()` | Outgoing requests to exporters, extra factory orders | Cut (exporter search is roadmap) / `GET /factory/{fid}/inbox` |
| `BUNON_FAQS` | FAQ text | Kept only after review: short, with no numbers that are not in the engine |
| `HISTORICAL_ORDERS`, `SYNERGY_CONNECTIONS` | History rows, "Synergy %" | Cut |
| `logic/orderMath.ts` | Subcontract gap, offer economics, QC tolerance verdict, score updates, counter validation, fabric allocation checks | Deleted; the API's numbers (`compute_plans`, `split_from_offers`, `record_qc`, `track_record`). Counter validation is the code's `settle_decision` |
| `logic/deepMath.ts` | Exporter and factory cost waterfalls, `computeSynergyScore` | Deleted; `GET /orders/{id}/maths` |
| `logic/marketplace.ts` | Average rating updates, partner and lot filtering | Deleted; filtering and sorting are done by the API (`rank_key`) |
| `logic/chatbot.ts` | Scripted context-aware chat | Deleted; `POST /ask` → `analyst.answer` |
| `logic/*.test.ts` | Tests of the deleted modules | Deleted with them |
| `App.tsx` (state, e.g. `verifiedOnTimePaymentPct: 96`, rating recalculation) | Numbers set in front-end state | Removed; state is the API response, refetched after each action |
| `DeepMathAnalysis.tsx` ("14% Credit Line", "Verified 8-Day Pay") | Invented finance metrics | Deleted |
| `LoginPage.tsx`, `SideMenuDrawer.tsx` (email, phone, "Verified Account") | A named person's email and phone, verification claims | Deleted; one-click demo roles |
| `RatingCard.tsx` | Star ratings and a "verified order" claim | Record metrics from the API (§2, Step 6) |
| `TldrToggleCard`, `SuggestedDecisionPanel` | Scripted "AI" text | AI text from the API, always with a source badge (live / cached / template). Never scripted text presented as AI |

**Names:**
- **Factories:** factories show as their pseudonymous ID, plus an **imaginary display name** made from a fixed word list (e.g. "Kashful Knit (F0288)").
  - The names are generated locally and checked against the Open Supply Hub list (`data/raw/factories.csv`, local only).
  - They are committed as an ID → name map (`data/demo/display_names.json`), with a test that no name matches a real one.
  - A real factory name never appears.
- **Buyers and people:** the buyer is the existing fictional "Halvardine Kids", with no person's name, email or phone.

## 4. Design rules applied

- **Logo:** বুনন in Bangla script (a text wordmark in a Bangla font, e.g. Hind Siliguri or Noto Sans Bengali), replacing the Latin image logo.
- **Backgrounds:** plain everywhere except the login photo.
- **One main message and one primary action per screen**, with short text. For example, the Step 4 headline is "F1558 is at 64% of its daily target", and the primary action is "Choose a rescue".
- **Kept:** the existing components, layout and fonts. Motion transitions stay subtle and are off under `prefers-reduced-motion`.
- **The synthetic-data notice** is always visible. AI text always carries its source badge.

## 5. Tests

- **Python (API):**
  - `tests/test_api.py` with FastAPI's `TestClient`: every endpoint, roles enforced (only exporter roles approve, only factory roles answer, only the floor representative posts a floor report), session ids validated, offline mode with no network.
  - **Pinned numbers:** a contract test replays the demo path through the API and checks the pinned numbers (`test_published_demo_numbers`).
- **Contract:**
  - `openapi.json` is generated and committed. A test fails if it changes without the committed copy being regenerated.
  - The front end's types are generated from it, and `tsc --noEmit` fails on drift.
- **Front end:**
  - Vitest + Testing Library smoke tests per screen with a mocked API (one per view, plus the 6 steps).
  - A test that no component imports a calculation module, and that `demoData.ts` is gone.
- **The Streamlit sweep** stays as is (backup app).

## 6. Hosting (free)

- **Superseded 1 Dec 2026 (SPEC D40):** one service on Render (free web service) serves the API and the built front end; see DEPLOY.md. The original plan was:
- **Front end:** a static build on **Cloudflare Pages** (or GitHub Pages / Netlify). Free, no sleep.
- **API: Hugging Face Spaces (Docker, free CPU).**
  - Enough memory for NumPy, PuLP and CBC.
  - It sleeps after long inactivity.
  - The `GEMINI_API_KEY` is a Space secret.
  - The LLM cache and the calibration file ship in the image.
  - Alternative: **Render free web service**, which sleeps after 15 minutes idle and takes about 30–60 s to wake.
- **Cold start:**
  - The front end calls `GET /health` on load and shows one plain message ("Waking the engine, about a minute") with progress, then continues.
  - At boot the API precomputes the default demo plan (`compute_plans` takes about 25 s) and keeps it in memory, so the first click is fast. Plans for other settings are cached by settings.
  - If the API is down, the page links to the Streamlit backup (https://buunon.streamlit.app/).
- **Limits:** the per-day LLM budget file lives on ephemeral disk, so it resets on a restart. That is acceptable for a demo; noted.
- **CORS:** only the static host's origin is allowed.

## 7. Estimate (hours)

| Work | Hours |
|---|---|
| Step A: move the order flow from `app.py` to `service.py`; Streamlit switched to it; unit tests + sweep | 8–10 |
| FastAPI layer: about 30 endpoints, Pydantic response models, sessions, roles, boot precompute | 8–10 |
| API contract tests + OpenAPI → TypeScript types | 4–5 |
| Front end: delete `demoData.ts` and `logic/`, API client with loading and error states, wire login, exporter 6 steps, factory, marketplace, Deep Math, chat | 18–24 |
| Design fixes: বুনন logo, plain backgrounds, one primary action per screen, short text, display names | 4–6 |
| Front-end tests (Vitest, mocked API) | 4–5 |
| Hosting, cold-start handling, deploy scripts, provenance of images | 4–6 |
| **Total** | **50–66** |

## 8. What to cut if short (in this order)

1. The side menu (Profile, History, Synergy, Theme, FAQ). Keep only the role switcher.
2. Marketplace extras: the tabs, the exporter cards and unsold lots. Keep the factory list with profiles and the trial path.
3. Deep Math sliders. Keep the read-only maths view.
4. Factory "own record and rating" beyond the platform record.
5. Front-end smoke tests beyond the 6 steps and the factory view (the API contract tests stay).
6. Static hosting polish. Serve the built front end from the API host as a fallback.

**Never cut:**
- the order loop through the API (intake → plan → round → split → update → rescue → QC → record);
- the factory's requests and daily update;
- the source badges on AI text;
- the synthetic-data notice;
- the rule that every number comes from the API.

## 9. Decisions needed before building

1. **Stars or no stars.** Bunon's record is verified events; star ratings would be a new, subjective input. My recommendation: no stars.
2. **Where the front end lives:** copy it into this repo as `frontend/` (one repo, one CI), or keep the teammate's repo and point it at the API. My recommendation: copy it in.
3. **API host:** Hugging Face Spaces or Render.
4. **The login photo:** confirm its source (AI-generated in AI Studio?) so DATA_PROVENANCE.md can record it.
5. **Timing:** the FastAPI layer and Step A would come before the renewal order in HANDOFF (fabric delivery evidence with §c, then §b), so that new features are built once, behind the API.
