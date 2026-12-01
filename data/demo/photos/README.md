# Demo photos (D43)

Photos of hand-written pages the Bunon team writes for the demo, **with invented names**. They are simulated and labelled
so in the app. Never put a real document here (real documents stay in the ignored `data/Documents/`).

For each photo `<name>.jpg` (or `.png`, `.webp`; one upright page, at most 8 MB):

- `<name>.json` (shown in the app):
  `{"kind": "register" | "challan", "factory_id": "F1558", "label": "F1558 register, 15 Jan", "simulated": true}`
- `<name>.answer.json` (typed by a person; used only by `tools/eval_photos.py`):
  `{"kind": "register", "fields": {"date": "2027-01-15", "pieces_done": 1800, "workers_present": 42, "workers_planned": 60},
    "rows": [{"line": "L-3", "pieces": 900}]}`

Use the demo order's factories (F0288, F1558, F2829) and styles (S01-S10) so the code's checks have something to check.
After adding photos, with billing on: warm the cache and measure accuracy (HANDOFF.md, "Photo reading").
