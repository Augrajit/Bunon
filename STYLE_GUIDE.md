# Bunon style guide (draft for choosing a direction, 29 Nov 2026)

The prototype's look (olive and terracotta, watercolour backgrounds, serif headings, heavy shadows, many badges) reads as AI-generated. Bunon should look like a work tool a merchandiser keeps open all day, and it must stay readable on a projector. The layout and components stay; the visual design is replaced. Three directions are built on one screen (Step 4, follow-up & rescue), so the team can pick one.

## Rules for every direction

**Type**
- **One family in two scripts:** Noto Sans for Latin and Noto Sans Bengali for Bangla. They are designed to match, are self-hosted (`@fontsource`, OFL licence) and need no font CDN.
- **Logo:** the wordmark is **বুনন** set in Noto Sans Bengali, semibold, with "Bunon" small beside it.
- **Sizes:** body 16 px, never below 14 px; table numbers 16 px; the screen's headline 28 px; section titles 18 px. On a projector, a 1080p screen at the back of a room needs these sizes.
- **Numbers:** tabular figures (`font-variant-numeric: tabular-nums`), right-aligned in tables, with thousands separators (16,800) and units in the column header, not in every cell.

**Colour**
- **Grey for everything except status and the main action.** One accent colour, used for the primary button, links and the current step. Nothing else is coloured.
- **Status colours** are used only for status: green (on track), amber (watch), red (below target or blocked). They always come with a word ("Watch"), never colour alone.
- **Contrast:** body text at least 7:1 against its background and secondary text at least 4.5:1 (WCAG AA/AAA), which also survives a washed-out projector.

**Surfaces**
- **Borders, not shadows:** flat backgrounds, 1 px borders and 6 px corner radius.
- **No background photos** except on the login page. No gradients, no watercolour, no glow.
- **Few badges:** at most one status badge per block. "Simulated" and the AI source are plain small text, not pills.

**Content**
- **One main message and one primary action per screen.** Everything else is secondary (outline buttons) or in a table.
- **Tables for numbers;** sentences for the AI's text. Short labels. No emoji.
- **AI text always shows its source** ("AI, cached", "AI, live" or "Template"). The synthetic-data notice is one line at the bottom of every screen.
- **Motion:** only a 150 ms fade or slide when a panel opens, and none under `prefers-reduced-motion`.

**Layout**
- **Width:** content at most 1,200 px wide, with a 24 px gutter (16 px on phones).
- **The factory view** works at 360 px wide: one column, buttons at least 44 px tall.

## The three directions (same layout, same rules)

| | a. Light, teal | b. Light, indigo | c. Restrained dark |
|---|---|---|---|
| Page background | #F6F7F8 (light grey) | #F7F7FA (cool light grey) | #15181C |
| Surface (panels, tables) | #FFFFFF | #FFFFFF | #1D2126 |
| Border | #DADDE1 | #DCDDE6 | #2E333A |
| Text / secondary text | #16191D / #4A525C | #16171F / #4B4E5E | #E8EAED / #A9B0B9 |
| Accent (primary action, current step) | #0F5C5C dark teal | #2E2F7F dark indigo | #5FB3B3 muted teal |
| Status: green / amber / red | #1F7A3D / #8A5A00 / #B3261E | same | #6CC08A / #E0B050 / #F08A80 |
| Feels like | a calm operations tool | a finance or planning tool | a control-room screen; good in a dark room, weaker on some projectors |

**Measured contrast** (WCAG ratio; 4.5 is the minimum for normal text, 7 the stricter level):

| | Body text | Secondary text | Button text on accent | "Watch" status | Red status |
|---|---|---|---|---|---|
| a. teal | 17.6 | 7.9 | 7.8 | 5.4 | 6.5 |
| b. indigo | 17.9 | 8.2 | 11.5 | 5.4 | 6.5 |
| c. dark | 13.4 | 7.4 | 7.6 | 7.5 | 6.7 |

**Screenshots** are in `docs/style/` (`step4-a-teal.png`, `step4-b-indigo.png`, `step4-c-dark.png` at 1440 px, and `step4-a-teal-phone.jpg` at 375 px; the phone layout drops the less important columns).
- **The data is real:** an engine snapshot of day 12 on the demo path, from `tools/export_step4_fixture.py`, with the warning text from the LLM cache.
- **To view it live:** run `npm --prefix frontend run dev`, then open `http://localhost:5173/style-study.html?theme=a` (or `b`, `c`). Once the team picks one, it is applied to every screen and this guide is trimmed to the chosen direction.
