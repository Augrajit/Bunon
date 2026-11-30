// Style study e (navy and cream, two font pairings): Step 4 (follow-up & rescue) in the app shell (left sidebar, order tabs, 6-step bar),
// rendered from the engine snapshot in src/fixtures/step4.json. Formats numbers only; computes none.
import {useState} from 'react';
import {BarChart3, Briefcase, Factory, Menu, MessageSquare, Moon, Store, Sun} from 'lucide-react';
import data from '../fixtures/step4.json';
import logo from '../../design/logo-wordmark.svg?raw';

const n = (v: number) => Math.round(v).toLocaleString('en-US');
const pct = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;
const bdt = (v: number | null) => (v === null ? '—' : n(v));
const day = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'});

// The API's text marks factory IDs as **F0123** (Markdown bold): show them bold, never as raw asterisks.
const bold = (t: string) => t.split(/\*\*(.+?)\*\*/g).map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x));

const STEPS = ['Intake', 'Negotiation', 'Fabric & handover', 'Follow-up & rescue', 'Gate QC', 'Track record'];
const NAV = [
  {label: 'Exporter', icon: Briefcase}, {label: 'Factory', icon: Factory}, {label: 'Marketplace', icon: Store},
  {label: 'Deep Math', icon: BarChart3}, {label: 'Ask Bunon', icon: MessageSquare},
];

function Logo() {
  return <span className="logo" aria-label="বুনন Bunon" dangerouslySetInnerHTML={{__html: logo}} />;
}

export function Step4E({mode}: {mode: 'light' | 'dark'}) {
  const f = data.factory;
  const [chosen, setChosen] = useState<string>(data.options.find((o) => o.allowed)?.kind ?? '');
  const lastIsToday = data.last_rescue.day === data.order.day;

  return (
    <div className="app">
      <aside className="side" aria-label="Main navigation">
        <Logo />
        <nav className="nav">
          {NAV.map(({label, icon: Icon}) => (
            <a key={label} href="#" aria-current={label === 'Exporter' ? 'page' : undefined}><Icon aria-hidden />{label}</a>
          ))}
        </nav>
        <div className="side-foot">
          <label>Acting as
            <select defaultValue="Merchandiser"><option>Merchandiser</option><option>Production manager</option>
              <option>Floor representative</option><option>Factory owner</option></select>
          </label>
          <button className="toggle" type="button">{mode === 'light' ? <Moon aria-hidden /> : <Sun aria-hidden />}
            {mode === 'light' ? 'Dark mode' : 'Light mode'}</button>
        </div>
      </aside>

      <div className="main">
        <div className="topbar"><Logo /><button type="button" aria-label="Open menu"><Menu aria-hidden /></button></div>
        <div className="tabs" role="tablist" aria-label="Orders">
          <button className="tab" role="tab" aria-selected="true">Programme {data.order.code}</button>
          <button className="tab" role="tab" aria-selected="false">+ New order</button>
        </div>
        <nav className="steps num" aria-label="Order steps">
          {STEPS.map((s, i) => (
            <div key={s} className={`step ${i < 3 ? 'done' : i === 3 ? 'now' : ''}`} aria-current={i === 3 ? 'step' : undefined}>
              <b>Step {i + 1}</b>{s}
            </div>
          ))}
        </nav>

        <main className="content">
          <section>
            <h1 className="head">{f.id} is at {pct(f.output_ratio)} of its daily target<span className="status watch">Watch</span></h1>
            <p className="lead num">
              Day {data.order.day}, {day(data.order.date)}. {n(f.pieces_done)} of {n(f.planned)} pieces done,
              {' '}{f.workers_present} of {f.workers_planned} workers present. At this rate it makes {n(f.projected)} by
              its ship-by date, {n(f.shortfall)} short. Last day to rescue: {lastIsToday ? 'today' : `day ${data.last_rescue.day}`}.
            </p>
          </section>

          <div className="grid2">
            <section className="card" aria-labelledby="reports">
              <h2 id="reports">Today's reports from {f.id}</h2>
              <table>
                <thead><tr><th>Reported by</th><th className="r">Pieces done</th><th className="r hide-xs">Workers present</th><th className="hide-sm">Note</th></tr></thead>
                <tbody className="num">
                  {data.reports.map((r) => (
                    <tr key={r.by}><td>{r.by}</td><td className="r">{n(r.pieces)}</td><td className="r hide-xs">{r.workers}</td>
                      <td className="hide-sm note">{r.text}</td></tr>
                  ))}
                </tbody>
              </table>
              {data.mismatch.flagged && (
                <div className="body note"><span className="flag">Counts differ by {pct(data.mismatch.diff_pct)}</span>
                  {' '}(flagged above {pct(data.mismatch.threshold)}). The forecast uses the floor representative's count.</div>
              )}
            </section>
            <section className="card brief" aria-labelledby="ai">
              <h2 id="ai">What it means</h2>
              <div className="body">
                <p className="decision">{bold(data.brief.decision)}</p>
                <ul>{data.brief.bullets.map((b) => <li key={b}>{bold(b)}</li>)}</ul>
                <div className="src">{data.brief.source === 'template' ? "Written by code from the engine's results, not by AI"
                  : `AI, ${data.brief.source === 'cache' ? 'cached answer' : 'live'} · no numbers; they are above, from the engine`}</div>
              </div>
            </section>
          </div>

          <section className="card" aria-labelledby="opts">
            <h2 id="opts">Rescue options</h2>
            <table>
              <thead><tr>
                <th aria-label="Choose" /><th>Option</th><th className="r">Chance it ships on time</th>
                <th className="r hide-xs">Extra cost, BDT</th><th className="r hide-sm">Short pieces, BDT</th>
                <th className="r">Total, BDT</th><th className="hide-sm">Details</th>
              </tr></thead>
              <tbody className="num">
                {data.options.map((o) => (
                  <tr key={o.kind} className={!o.allowed ? 'disabled' : chosen === o.kind ? 'sel' : ''}>
                    <td><input type="radio" name="rescue" aria-label={o.title} disabled={!o.allowed}
                               checked={chosen === o.kind} onChange={() => setChosen(o.kind)} /></td>
                    <td>{o.title}</td>
                    <td className="r">{o.chance === null ? '—' : pct(o.chance, 1)}</td>
                    <td className="r hide-xs">{o.allowed ? bdt(o.cash_cost) : '—'}</td>
                    <td className="r hide-sm">{bdt(o.short_cost)}</td>
                    <td className="r">{bdt(o.total_cost)}</td>
                    <td className="hide-sm note">{o.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="actions">
              <button className="primary" type="button">Choose this rescue</button>
              <span className="note">Nothing is sent until you approve the messages.</span>
            </div>
          </section>
        </main>
        <footer>Factories are real but shown as pseudonymous IDs. Capacity, price and history are synthetic; factory
          messages are simulated and written by the developer. Chance and costs come from the engine.</footer>
      </div>
    </div>
  );
}
