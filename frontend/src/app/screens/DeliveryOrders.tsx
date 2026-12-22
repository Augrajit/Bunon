// D44: read delivery orders at intake, as an alternative to the buyer's email for the styles. The AI reads the document's
// text (a demo order's anonymised text, or an uploaded PDF's text layer; no OCR) and every value comes with its quote,
// checked by code; failed values are left empty for the person. The code's cross-checks (totals, fabric net and booking,
// fabric rate against the other styles, missing ship date or factory details) show both values side by side; the person
// decides and confirms the styles. Nothing is computed here: the checks come from the API.
import {useEffect, useRef, useState} from 'react';
import {api, type S} from '../api';
import {Banner, Card, ErrorLine, Loading, useKept, useLoad} from '../ui';

type Job = S['DocJobOut'];
type Line = S['DocLine'];
type Cell = Line['values'][string];
type Col = [string, string, 'text' | 'number'];
const COLS: Record<string, Col[]> = {
  rows: [['po', 'PO', 'text'], ['pack', 'Pack', 'text'], ['range', 'Range', 'text'], ['colour', 'Colour', 'text'],
         ['size', 'Size', 'text'], ['qty', 'Qty', 'number']],
  packs: [['pack', 'Pack', 'text'], ['colour', 'Colour', 'text'], ['units', 'Units', 'number'], ['ratio', 'Ratio', 'text']],
  fabric: [['colour', 'Colour', 'text'], ['range', 'Range', 'text'], ['rate_kg_per_dozen', 'Rate, kg/dzn', 'number'],
           ['waste_pct', 'Waste %', 'number'], ['net_kg', 'Net, kg', 'number'], ['booking_kg', 'Booking, kg', 'number']],
  trims: [['name', 'Item', 'text'], ['basis', 'Basis', 'text'], ['waste_pct', 'Waste %', 'number'], ['net', 'Net', 'number'],
          ['booking', 'Booking', 'number']],
};
const TITLES: Record<string, string> = {rows: 'Size breakdown', packs: 'Packs', fabric: 'Fabric', trims: 'Accessories and sewing (shown, not checked)'};
export const docTiming = {POLL_MS: 1000};

const cell = (v: string, kind: 'text' | 'number'): Cell => (v.trim() === '' ? null : kind === 'number' ? Number(v) : v);
// a value the person typed or corrected loses its quote: the checks then show it as typed, not as the document's words
const edit = (l: Line, k: string, v: Cell): Line => {
  const quotes = {...(l.quotes ?? {})};
  delete quotes[k];
  return {...l, values: {...l.values, [k]: v}, quotes, typed: [...new Set([...(l.typed ?? []), k])]};
};
const shown = (v: Cell | undefined) => (v === null || v === undefined ? '' : String(v));

function Quote({q}: {q?: string | null}) {
  return q ? <span className="quote">“{q}”</span> : <span className="note">not on the document</span>;
}

function DocTable({doc, name, lines, onChange}: {doc: string; name: string; lines: Line[]; onChange?: (l: Line[]) => void}) {
  const cols = COLS[name];
  return (
    <details open={name !== 'trims'}>
      <summary><b>{TITLES[name]}</b> <span className="note">({lines.length} lines)</span></summary>
      <div className="scroll-x">
        <table>
          <thead><tr>{cols.map(([k, label, kind]) => <th key={k} className={kind === 'number' ? 'r' : ''}>{label}</th>)}
            <th className="hide-sm">Quote from the document</th></tr></thead>
          <tbody>{lines.map((l, i) => (
            <tr key={i} className={l.status === 'rejected' ? 'attention' : ''}>
              {cols.map(([k, label, kind]) => (
                <td key={k} className={kind === 'number' ? 'r' : ''}>
                  {onChange
                    ? <input aria-label={`${doc} ${TITLES[name]} line ${i + 1} ${label}`} value={shown(l.values[k])} type={kind}
                             step="any" className={l.rejected.includes(k) ? 'flag' : ''} style={{width: kind === 'number' ? '6em' : '7em'}}
                             onChange={(e) => onChange(lines.map((x, j) => (j === i ? edit(x, k, cell(e.target.value, kind)) : x)))} />
                    : shown(l.values[k]) || '—'}
                </td>
              ))}
              <td className="hide-sm note"><Quote q={l.quote} />
                {Object.entries(l.quotes ?? {}).map(([k, q]) => <div key={k}>{k === 'rate_kg_per_dozen' ? 'rate' : k}: <Quote q={q} /></div>)}
                {l.rejected.length > 0 && <div className="flag">Check failed: {l.rejected.join(', ')}; fill in by hand</div>}
                {(l.typed ?? []).length > 0 && <div>Typed by you: {(l.typed ?? []).join(', ')}</div>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  );
}

function Finding({f}: {f: S['DocFinding']}) {
  const side = (s: S['Side']) => (
    <div><div className="note">{s.label}</div><b>{s.value}</b>{s.quote && <div className="note"><Quote q={s.quote} /></div>}</div>
  );
  return (
    <div className="msg attention">
      <div><b>{f.style}</b>: {f.title}</div>
      <div className="finding-sides">{side(f.left)}{f.right && side(f.right)}</div>
      {f.note && <div className="note">{f.note}</div>}
    </div>
  );
}

export function DeliveryOrders({readingEnabled, canConfirm, onStyles}: {
  readingEnabled: boolean; canConfirm: boolean; onStyles: (s: S['StyleIn'][] | null) => void;
}) {
  const demos = useLoad(() => api.demoDocs());
  const [jobs, setJobs] = useKept<Record<string, Job>>('docs.jobs', {});
  const [vals, setVals] = useKept<Record<string, Job>>('docs.values', {});
  const [error, setError] = useState<string | null>(null);
  const [findings, setFindings] = useState<S['DocFinding'][] | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [used, setUsed] = useKept<string[] | null>('docs.used', null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const got = (key: string, j: Job) => {
    setJobs((m) => ({...m, [key]: j}));
    if (j.status === 'done') setVals((m) => ({...m, [key]: j}));
  };

  // poll every running reading
  useEffect(() => {
    const running = Object.entries(jobs).filter(([, j]) => j.status === 'running');
    if (!running.length) return;
    timer.current = setTimeout(async () => {
      for (const [key, j] of running) {
        try { got(key, await api.docStatus(j.job_id)); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
      }
    }, docTiming.POLL_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [jobs]);

  // the code's cross-checks, whenever the confirmed values change (no AI)
  const done = Object.entries(vals);
  useEffect(() => {
    if (!done.length) { setFindings(null); return; }
    let live = true;
    const t = setTimeout(() => {
      api.checkDocs({docs: done.map(([key, d]) => ({name: key, fields: d.fields, tables: d.tables}))})
        .then((f) => { if (live) { setFindings(f); setCheckError(null); } })
        .catch((e) => { if (live) setCheckError(e instanceof Error ? e.message : String(e)); });
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [vals]); // eslint-disable-line react-hooks/exhaustive-deps

  const read = async (key: string, b: S['DocIn']) => {
    setError(null); setUsed(null); onStyles(null);
    try { got(key, await api.readDoc(b)); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };
  const readAll = async () => { for (const d of demos.data ?? []) if (!vals[d.name]) await read(d.name, {demo: d.name}); };
  const upload = (file: File) => {
    const r = new FileReader();
    r.onload = () => { const s = String(r.result); read(`${file.name} (upload)`, {pdf_base64: s.slice(s.indexOf(',') + 1)}); };
    r.readAsDataURL(file);
  };

  const setField = (key: string, name: string, v: string) => setVals((m) => ({...m, [key]: {...m[key],
    fields: m[key].fields.map((f) => (f.name === name ? {...f, value: cell(v, f.kind === 'number' ? 'number' : 'text'), quote: null, status: 'ok' as const, note: 'typed by you'} : f))}}));
  const setTable = (key: string, t: string, lines: Line[]) => setVals((m) => ({...m, [key]: {...m[key], tables: {...m[key].tables, [t]: lines}}}));
  const fv = (d: Job, name: string) => d.fields.find((f) => f.name === name)?.value;

  const styles: S['StyleIn'][] = done.filter(([, d]) => fv(d, 'style') && Number(fv(d, 'qty')) > 0).map(([, d]) => ({
    style_id: String(fv(d, 'style')), item: String(fv(d, 'item') ?? ''), qty: Number(fv(d, 'qty')),
    rows: (d.tables.rows ?? []).filter((r) => r.values.range && r.values.colour && r.values.qty !== null)
      .map((r) => ({range: String(r.values.range), colour: String(r.values.colour), qty: Number(r.values.qty)})),
  }));
  const dupes = new Set(styles.map((s) => s.style_id)).size !== styles.length;

  return (
    <Card title="Or read the delivery orders">
      <div className="body stack">
        <p className="note">The AI reads each delivery order's text; every value must be quoted from the document and is
          checked by code. Then the code cross-checks the numbers. Text-layer PDFs only (no scans).</p>
        {!readingEnabled && <Banner kind="info">Reading uploaded documents is not enabled on this server (it needs a paid
          AI key). The demo's anonymised delivery orders still read.</Banner>}
        <div className="row">
          {(demos.data ?? []).length > 0 && (
            <select aria-label="Demo delivery order" value="" onChange={(e) => e.target.value && read(e.target.value, {demo: e.target.value})}>
              <option value="">Read a demo delivery order…</option>
              {(demos.data ?? []).map((d) => <option key={d.name} value={d.name}>{d.label}</option>)}
            </select>
          )}
          {(demos.data ?? []).length > 0 && <button className="secondary" type="button" onClick={readAll}>Read all {demos.data!.length} demo delivery orders</button>}
          <label className="secondary" style={{display: 'inline-flex', alignItems: 'center', opacity: readingEnabled ? 1 : 0.5}}>
            Upload a delivery order (PDF)
            <input type="file" accept="application/pdf" hidden disabled={!readingEnabled}
                   onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
          </label>
        </div>
        <ErrorLine error={error} />
        {Object.entries(jobs).filter(([, j]) => j.status !== 'done').map(([key, j]) => (
          j.status === 'running'
            ? <Loading key={key} what={`Reading ${key}… ${Math.round(j.elapsed_s)} s (at most ${j.limit_s} s)`} />
            : <Banner key={key} kind={j.status === 'error' ? 'bad' : 'warn'}>{key}: {j.message}</Banner>
        ))}

        {done.map(([key, d]) => (
          <details key={key} className="msg">
            <summary><b>{String(fv(d, 'style') ?? key)}</b> · {String(fv(d, 'item') ?? '')} · {shown(fv(d, 'qty')) || '?'} pieces
              <span className="note"> ({d.source === 'cache' ? 'stored reading' : 'read live'}{d.issues.length ? `, ${d.issues.length} issue(s)` : ''})</span></summary>
            <div className="stack">
              {d.issues.map((i) => <Banner key={i} kind="warn">{i}</Banner>)}
              <table>
                <thead><tr><th>Field</th><th>Value</th><th className="hide-sm">Quote from the document</th></tr></thead>
                <tbody>{d.fields.map((f) => (
                  <tr key={f.name} className={f.status === 'rejected' ? 'attention' : ''}>
                    <td>{f.label}</td>
                    <td><input aria-label={`${String(fv(d, 'style') ?? key)} ${f.label}`} value={shown(f.value)} type={f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : 'text'}
                               onChange={(e) => setField(key, f.name, e.target.value)} /></td>
                    <td className="hide-sm note">{f.note === 'typed by you' ? 'Typed by you' : f.status === 'ok' ? <Quote q={f.quote} /> : f.status === 'missing' ? 'Not stated'
                      : <span className="flag">Check failed: {f.note}</span>}</td>
                  </tr>
                ))}</tbody>
              </table>
              {(['rows', 'packs', 'fabric', 'trims'] as const).map((t) => (
                <DocTable key={t} doc={String(fv(d, 'style') ?? key)} name={t} lines={d.tables[t] ?? []} onChange={t === 'trims' ? undefined : (l) => setTable(key, t, l)} />
              ))}
            </div>
          </details>
        ))}

        {findings && (
          <div className="stack">
            <b>Code checks: {findings.length === 0 ? 'nothing found' : `${findings.length} to look at`}</b>
            {done.length < 4 && <p className="note">Fabric rates are compared across styles once at least four delivery
              orders are read.</p>}
            {findings.map((f, i) => <Finding key={i} f={f} />)}
            {findings.length > 0 && <p className="note">These are findings, not decisions: correct a value above, or ask the
              buyer or merchandiser, then confirm.</p>}
          </div>
        )}
        <ErrorLine error={checkError} />
      </div>
      {done.length > 0 && (
        <div className="actions">
          <button className="primary" type="button" disabled={!canConfirm || !styles.length || dupes}
                  onClick={() => { onStyles(styles); setUsed(styles.map((s) => s.style_id)); }}>
            {styles.length === 1 ? 'Use this style for the order' : `Use these ${styles.length} styles for the order`}</button>
          {dupes && <span className="flag">A style appears twice; remove or correct one.</span>}
          {used && <span className="okt">Using {used.join(', ')}. Confirm the order below.</span>}
          {!canConfirm && <span className="note">Switch to an exporter role to use them.</span>}
        </div>
      )}
    </Card>
  );
}
