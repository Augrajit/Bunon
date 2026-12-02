# Bunon style guide

> **Chosen (29 Nov 2026): study e, navy and cream, with font pairing 1.** IBM Plex Serif for page titles, IBM Plex Sans for body, tables and numbers, and Hind Siliguri for Bangla. Direction d's layout is kept: left sidebar, order tabs and step bar, cards, tables, one primary button.
> - **To confirm before it ships:** the flat logo and favicon (`frontend/public/`).
> - **History:** the sections below record how the choice was made (directions a to d, then study e).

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

## Direction d (proposed 29 Nov 2026, after the team rejected a, b and c)

**Based on** a reference look the team chose (screenshots of another project, kept in the git-ignored `design/reference/`, never committed).

**Light**
- **Background:** a warm off-white page (#F8F7F3) with white cards; thin borders (#E6E3DC) and soft rounding (14 px cards, 10 px controls).
- **Accent:** deep forest green (#1F3A2B), only for the primary button and the selected nav item. Everything else is neutral.

**Dark (toggle)**
- **Background:** a deep green-black page (#111915) with slightly lighter green-black cards (#16211B).
- **Accent:** a soft sage-green primary button (#8DB596, dark text).
- **Form controls** follow the mode (`color-scheme`).

**Layout**
- **Left sidebar:** Exporter, Factory, Marketplace, Deep Math, Ask Bunon, with the role switch and the theme toggle at the bottom.
- **Exporter view:** the order tabs and the 6-step bar sit at its top.
- **Phones:** the sidebar becomes a top bar with a menu button, and the step bar shows only "Step 4 of 6".

**Type**
- **Instrument Serif** (OFL) for page titles only.
- **Inter** (OFL) for body, tables and numbers (tabular figures).
- **Noto Sans Bengali** (OFL) for বুনন and Bangla text.
- All fonts are self-hosted with `@fontsource`.

**Status colours.** Status uses green, amber and a **brick** red (light #9A3412, dark #F0A27A). It is a different hue and lightness from the logo red, which appears only in the logo.

**Measured contrast**

| | Body text | Secondary text | Primary button / selected nav | "Watch" | Status red | Logo red on page |
|---|---|---|---|---|---|---|
| d light | 15.9 | 5.9 (on page) | 12.4 | 5.7 | 7.3 | 4.8 |
| d dark | 13.9 | 7.6 | 7.8 | 8.2 | 8.0 | 4.2 (logo red lifted to #E8333A in dark mode) |

**Logo**
- **App wordmark** (`frontend/public/logo-wordmark.svg`): flat and one colour. The বুনন letters are the real outlines of Noto Sans Bengali Black, shaped with HarfBuzz; the thread tail and needle are simple paths. It is generated by `tools/make_logo.py`, uses `currentColor`, and is set in the logo red. It is readable from 24 px tall.
- **Favicon** (`frontend/public/favicon.svg`): ব with the thread and needle, on a white rounded square.
- **Full embroidered badge** (`design/logo/`): for the login page and pitch material only.
- **Status:** both are proposals. They are not applied to the app until the team approves them.

**Illustrations** appear only on the login page and in empty states, each with its source and licence in DATA_PROVENANCE.md. No emoji in the interface.

**Screenshots** (`docs/style/`):
- `step4-d-light.png`, `step4-d-dark.png` (1440 px);
- `step4-d-light-phone.jpg`, `step4-d-dark-phone.jpg` (375 px);
- `logo-study.png` (the wordmark at 24, 32 and 48 px and the favicon, on light and dark).

**Live preview:** `http://localhost:5173/style-study-d.html?mode=light` (or `dark`) and `/logo-study.html`.

## Study e (29 Nov 2026): navy and cream, two font pairings for Bunon's own identity

**Decision:** the team kept direction d's layout but asked for Bunon's own identity: no fonts or colours from the reference project. Direction d's fonts (Inter, Instrument Serif) are removed.

**Palette**

| | Light | Dark |
|---|---|---|
| Page | cream #F4EDE0 | navy #14213D |
| Cards | lighter cream #FFFCF6 | lighter navy #1C2C4F |
| Text / secondary text | navy #14213D / #434B63 (7.4:1 on the background; projector pass, D46) | cream #F4EDE0 / #C5C9D6 |
| Primary button and selected nav item | navy #14213D, cream text | cream #F4EDE0, navy text |
| Status green / amber / red (brick) | #2F6B4A / #8A5300 / #A8381B | #86D3A6 / #F0C36A / #F59C7E |

**Measured contrast**

| | Text | Secondary | Button | Green | Amber (on its chip) | Red | Logo red on page |
|---|---|---|---|---|---|---|---|
| light | 15.6 | 6.1 (on page) | 13.7 | 6.2 | 5.6 | 6.3 | 4.5 |
| dark | 11.9 | 8.3 | 13.7 | 7.8 | 7.5 | 6.5 | **3.1** |

- **Logo red on navy is 3.1:1,** just above the 3:1 rule, so it sits on the navy without a cream chip. On a washed-out projector it is the weakest element on screen. A cream chip (4.5:1) is the fallback.
- **Logo sign-off sheet (30 Nov):** `docs/style/logo-signoff.png` (live: `/logo-study.html`) shows the wordmark at 24–72 px, in the sidebar, on the login card, the favicon at 16–128 px and in a browser tab, in both modes. Logo red is 4.5:1 on cream, 5.1:1 on a cream card, 3.1:1 on the navy page, but **2.7:1 on a navy card**. Rule: in dark mode the logo sits on the page background (the sidebar is), and on a navy card it sits on a cream chip (4.5:1). Awaiting the team's sign-off.
- **Status red is a brick,** a different hue from the logo red.

**Font pairings** (all SIL Open Font License, self-hosted with `@fontsource`)

1. **IBM Plex Serif** (titles) + **IBM Plex Sans** (body and tables) + **Hind Siliguri** (Bangla). Sober and technical, a "trusted record" feel.
2. **Bricolage Grotesque** (titles) + **Source Sans 3** (body and tables) + **Anek Bangla** (Bangla). Warmer and more contemporary; the narrower body font fits more in a table.

**Number alignment:** both body fonts have equal-width digits by default (checked in the font files), so table numbers line up. The title fonts are not used for tables.

**"What it means" box**
- **Content:** one decision line and at most two short bullets, with no number already shown above.
- **Source:** in this study it is written by code from the engine's results and labelled "not by AI". The AI version needs a new warning prompt (Step A, under the placeholder rule).

**Screenshots** (`docs/style/`, 1440 px): `step4-e-font1-light.png`, `step4-e-font1-dark.png`, `step4-e-font2-light.png`, `step4-e-font2-dark.png`.

**Live preview:** `http://localhost:5173/style-study-e.html?font=1&mode=light` (font 1 or 2, mode light or dark).
