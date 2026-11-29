// Style study: Step 4 (follow-up & rescue) rendered from an engine snapshot (src/fixtures/step4.json, written by
// tools/export_step4_fixture.py). This file only formats numbers; it computes none (FRONTEND_PLAN.md §1).
import {useState} from 'react';
import data from '../fixtures/step4.json';

const n = (v: number) => Math.round(v).toLocaleString('en-US');
const pct = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;
const bdt = (v: number | null) => (v === null ? '—' : `${n(v)}`);
const day = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'});

const STEPS = ['Intake', 'Negotiation', 'Fabric & handover', 'Follow-up & rescue', 'Gate QC', 'Track record'];
const SOURCE: Record<string, string> = {cache: 'AI, cached answer', live: 'AI, live', template: 'Template (no AI)'};

export function Step4() {
  const f = data.factory;
  const choosable = data.options.filter((o) => o.allowed);
  const [chosen, setChosen] = useState<string>(choosable[0]?.kind ?? '');
  const lastIsToday = data.last_rescue.day === data.order.day;

  return (
    <>
      <header className="top">
        <div className="top-in">
          <div className="logo"><span className="bn">বুনন</span><small>Bunon</small></div>
          <div className="order-line num">
            Programme {data.order.code} · {data.order.styles} styles · {n(data.order.pieces)} pcs · due {day(data.order.deadline)}
          </div>
          <div className="role">Day {data.order.day}, {day(data.order.date)} · Merchandiser</div>
        </div>
      </header>

      <nav className="steps" aria-label="Order steps">
        {STEPS.map((s, i) => (
          <div key={s} className={`step ${i < 3 ? 'done' : i === 3 ? 'now' : ''}`} aria-current={i === 3 ? 'step' : undefined}>
            <b>Step {i + 1}</b>{s}
          </div>
        ))}
      </nav>

      <main>
        <section className="head">
          <div>
            <h1>
              {f.id} is at {pct(f.output_ratio)} of its daily target
              <span className="status watch">Watch</span>
            </h1>
            <p className="lead num">
              {n(f.pieces_done)} of {n(f.planned)} pieces done, {f.workers_present} of {f.workers_planned} workers present.
              At this rate it makes {n(f.projected)} by its ship-by date, {n(f.shortfall)} short.
              Last day to rescue: {lastIsToday ? 'today' : `day ${data.last_rescue.day}`} ({day(data.last_rescue.date!)}).
            </p>
          </div>
        </section>

        <div className="grid2">
          <section className="panel" aria-labelledby="reports">
            <h2 id="reports">Day {data.order.day} reports from {f.id}</h2>
            <table>
              <thead>
                <tr><th>Reported by</th><th className="r">Pieces done</th><th className="r hide-xs">Workers present</th><th className="hide-sm">Note</th></tr>
              </thead>
              <tbody className="num">
                {data.reports.map((r) => (
                  <tr key={r.by}>
                    <td>{r.by}</td><td className="r">{n(r.pieces)}</td><td className="r hide-xs">{r.workers}</td>
                    <td className="hide-sm note">{r.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.mismatch.flagged && (
              <div className="body note">
                <span className="flag">Counts differ by {pct(data.mismatch.diff_pct)}</span> (flagged above {pct(data.mismatch.threshold)}).
                The forecast uses the floor representative's count.
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby="ai">
            <h2 id="ai">What it means</h2>
            <div className="body ai">
              <p><strong>{data.warning.headline}</strong></p>
              <p>{data.warning.text}</p>
              <div className="src">{SOURCE[data.warning.source] ?? data.warning.source} · every number from the engine · level set by code</div>
            </div>
          </section>
        </div>

        <section className="panel" aria-labelledby="opts">
          <h2 id="opts">Rescue options</h2>
          <table>
            <thead>
              <tr>
                <th aria-label="Choose" />
                <th>Option</th>
                <th className="r">Chance it ships on time</th>
                <th className="r hide-xs">Extra cost, BDT</th>
                <th className="r hide-sm">Short pieces, BDT</th>
                <th className="r">Total, BDT</th>
                <th className="hide-sm">Details</th>
              </tr>
            </thead>
            <tbody className="num">
              {data.options.map((o) => (
                <tr key={o.kind} className={!o.allowed ? 'disabled' : chosen === o.kind ? 'sel' : ''}>
                  <td>
                    <input type="radio" name="rescue" aria-label={o.title} disabled={!o.allowed}
                           checked={chosen === o.kind} onChange={() => setChosen(o.kind)} />
                  </td>
                  <td>{o.title}</td>
                  <td className="r">{o.chance === null ? '—' : pct(o.chance, 1)}</td>
                  <td className="r hide-xs">{o.allowed ? bdt(o.cash_cost) : "—"}</td>
                  <td className="r hide-sm">{bdt(o.short_cost)}</td>
                  <td className="r">{bdt(o.total_cost)}</td>
                  <td className="hide-sm note">{o.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="actions">
            <button className="primary" type="button">Choose this rescue</button>
            <span className="note">Nothing is sent until you approve the messages on the next screen.</span>
          </div>
        </section>
      </main>

      <footer>
        Factories are real but shown as pseudonymous IDs. Capacity, price and history are synthetic; factory messages are
        simulated and written by the developer. Chance and costs come from the engine (seeded simulation).
      </footer>
    </>
  );
}
