// D43: read a photo of a handwritten production register page or a fabric challan, then a person confirms or corrects
// every field before anything is saved. The photo is shown beside the fields; each field shows what the AI says is
// written on the paper and the AI's own estimate of how sure it is (not a measured confidence); fields the AI is unsure
// of, or that the code's checks flag, are highlighted. Without a paid AI key the server does not read photos: the same
// form is typed by hand. Numbers are never computed here: the checks come from the API.
import {useEffect, useRef, useState} from 'react';
import {api, type S} from '../api';
import {Banner, Card, ErrorLine, Loading, useAction, useLoad} from '../ui';

type Kind = 'register' | 'challan';
type Meta = Pick<S['PhotoField'], 'as_written' | 'ai_estimate' | 'checks' | 'attention'>;
type Row = {style: string; colour: string; rolls: string; kg: string};
const REG_FIELDS: [string, string, 'text' | 'number' | 'date'][] = [
  ['date', 'Date', 'date'], ['line', 'Line', 'text'], ['workers_present', 'Workers present', 'number'],
  ['workers_planned', 'Workers planned', 'number'], ['pieces_done', 'Pieces done so far', 'number'], ['notes', 'Notes', 'text'],
];
const CH_FIELDS: [string, string, 'text' | 'number' | 'date'][] = [['date', 'Date', 'date'], ['challan_no', 'Challan no.', 'text']];
export const photoTiming = {POLL_MS: 1000};

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

function FieldMeta({m}: {m?: Meta}) {
  if (!m) return null;
  return (
    <div className="note">
      {m.as_written && <>As written: <span className="quote">“{m.as_written}”</span> · </>}
      {m.ai_estimate && <span className={m.ai_estimate === 'low' ? 'flag' : m.ai_estimate === 'medium' ? 'warnt' : ''}>AI's own estimate: {m.ai_estimate}</span>}
      {m.checks.map((c) => <div key={c} className="warnt">Check: {c}</div>)}
    </div>
  );
}

export function PhotoReader({orderId, kind, factories, defaultFactory, readingEnabled}: {
  orderId: string; kind: Kind; factories: string[]; defaultFactory?: string; readingEnabled: boolean;
}) {
  const demos = useLoad(() => api.demoPhotos());
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [job, setJob] = useState<S['PhotoJobOut'] | null>(null);
  const [typing, setTyping] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [factory, setFactory] = useState(defaultFactory ?? factories[0] ?? '');
  const [vals, setVals] = useState<Record<string, string>>({});
  const [rows, setRows] = useState<Row[]>([]);
  const [meta, setMeta] = useState<Record<string, Meta>>({});
  const save = useAction();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fields = kind === 'register' ? REG_FIELDS : CH_FIELDS;

  // fill the form from a finished reading (values parsed by the API's code; the person can change every one)
  const fill = (j: S['PhotoJobOut']) => {
    const v: Record<string, string> = {};
    const m: Record<string, Meta> = {};
    for (const f of j.fields) { v[f.name] = str(f.value); m[f.name] = f; }
    setVals(v);
    setRows(j.rows.map((r, i) => {
      const g = Object.fromEntries(r.map((f) => [f.name, f]));
      for (const f of r) m[`row${i}.${f.name}`] = f;
      return {style: str(g.style?.value), colour: str(g.colour?.value), rolls: str(g.rolls?.value), kg: str(g.kg?.value)};
    }));
    setMeta(m);
  };

  useEffect(() => {
    if (!job || job.status !== 'running') return;
    timer.current = setTimeout(async () => {
      try {
        const j = await api.photoStatus(orderId, job.job_id);
        setJob(j);
        if (j.status === 'done') fill(j);
      } catch (e) { setReadError(e instanceof Error ? e.message : String(e)); }
    }, photoTiming.POLL_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [job, orderId]);

  const start = async (b: S['PhotoIn'], url: string) => {
    setReadError(null); setTyping(false); setPhotoUrl(url); setVals({}); setRows([]); setMeta({});
    try {
      const j = await api.readPhoto(orderId, b);
      setJob(j);
      if (j.status === 'done') fill(j);
    } catch (e) { setReadError(e instanceof Error ? e.message : String(e)); }
  };

  const upload = (file: File) => {
    const r = new FileReader();
    r.onload = () => {
      const data = String(r.result);
      start({kind, factory_id: factory || null, image_base64: data.slice(data.indexOf(',') + 1), mime: file.type},
            URL.createObjectURL(file));
    };
    r.readAsDataURL(file);
  };

  const typeIt = () => {
    setTyping(true); setJob(null); setPhotoUrl(null); setMeta({}); setVals({});
    setRows(kind === 'challan' ? [{style: '', colour: '', rolls: '', kg: ''}] : []);
  };

  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  const submit = () => save.run(async () => {
    const sha = job?.status === 'done' ? job.sha256 : null;
    if (kind === 'register') {
      await api.registerUpdate(orderId, {factory_id: factory, date: vals.date, pieces_done: Number(vals.pieces_done),
        workers_present: num(vals.workers_present ?? ''), workers_planned: num(vals.workers_planned ?? ''),
        line: vals.line ?? '', notes: vals.notes ?? '', photo_sha256: sha});
    } else {
      await api.fabricReceipt(orderId, {factory_id: factory, date: vals.date, challan_no: vals.challan_no ?? '', photo_sha256: sha,
        date_as_written: sha ? meta.date?.as_written ?? null : null,
        rows: rows.filter((r) => r.style.trim() && r.kg.trim()).map((r) => ({style: r.style.trim(), colour: r.colour,
          rolls: num(r.rolls) as number | null, kg: Number(r.kg)}))});
    }
    setJob(null); setTyping(false); setPhotoUrl(null); setVals({}); setRows([]); setMeta({});
  });

  const editing = typing || job?.status === 'done' || job?.status === 'disabled' || job?.status === 'unavailable' || job?.status === 'timeout';
  const kindDemos = (demos.data ?? []).filter((d) => d.kind === kind);
  const what = kind === 'register' ? 'a production register page' : 'a fabric challan';
  const attention = Object.values(meta).filter((m) => m.attention).length;

  return (
    <div className="stack">
      {!readingEnabled && <Banner kind="info">Photo reading not enabled on this server. Demo photos read earlier replay;
        otherwise type the values from the paper.</Banner>}
      <div className="row">
        {kindDemos.length > 0 && (
          <select aria-label="Demo photo" defaultValue="" onChange={(e) => {
            const d = kindDemos.find((x) => x.name === e.target.value);
            if (d) { if (d.factory_id) setFactory(d.factory_id); start({kind, demo: d.name, factory_id: d.factory_id}, api.demoPhotoUrl(d.name)); }
          }}>
            <option value="" disabled>Read a demo photo…</option>
            {kindDemos.map((d) => <option key={d.name} value={d.name}>{d.label}{d.simulated ? ' (simulated)' : ''}</option>)}
          </select>
        )}
        <label className="secondary" style={{display: 'inline-flex', alignItems: 'center', opacity: readingEnabled ? 1 : 0.5}}>
          Upload a photo of {what}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/heic" hidden disabled={!readingEnabled}
                 onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
        </label>
        <button className="secondary" type="button" onClick={typeIt}>Type it instead</button>
      </div>
      <ErrorLine error={readError} />
      {job?.status === 'running' && <Loading what={`Reading the photo… ${Math.round(job.elapsed_s)} s (at most ${job.limit_s} s)`} />}
      {job?.message && <Banner kind={job.status === 'error' ? 'bad' : 'warn'}>{job.message}</Banner>}

      {editing && (
        <div className={photoUrl ? 'grid2' : ''}>
          {photoUrl && <div className="card"><img src={photoUrl} alt={`Photo of ${what}`} style={{width: '100%', display: 'block'}} /></div>}
          <Card title={job?.status === 'done' ? 'Check every field against the photo' : `Type ${what}`}>
            <div className="body stack">
              {job?.status === 'done' && <div className="note">Read by the AI ({job.source === 'cache' ? 'stored reading' : 'live'}).
                {attention > 0 ? ` ${attention} field(s) highlighted: the AI was unsure or a check found something.` : ''} Nothing is saved until you confirm.</div>}
              <label className="note">Factory
                <select value={factory} onChange={(e) => setFactory(e.target.value)}>{factories.map((f) => <option key={f}>{f}</option>)}</select>
              </label>
              {kind === 'register' && meta.factory_name?.as_written && <div className="note">Factory as written: <span className="quote">“{meta.factory_name.as_written}”</span> (the app uses the factory chosen above)</div>}
              {fields.map(([name, label, type]) => (
                <div key={name} className={meta[name]?.attention ? 'msg attention' : 'msg'}>
                  <label className="note">{label}
                    <input type={type} value={vals[name] ?? ''} aria-label={label}
                           onChange={(e) => setVals({...vals, [name]: e.target.value})} /></label>
                  <FieldMeta m={meta[name]} />
                </div>
              ))}
              {kind === 'challan' && (
                <div className="stack">
                  <b>Fabric lines</b>
                  {rows.map((r, i) => (
                    <div key={i} className="msg">
                      <div className="form">
                        {(['style', 'colour', 'rolls', 'kg'] as const).map((k) => (
                          <label key={k} className={`note ${meta[`row${i}.${k}`]?.attention ? 'attention' : ''}`}>{k[0].toUpperCase() + k.slice(1)}
                            <input value={r[k]} aria-label={`Line ${i + 1} ${k}`} type={k === 'rolls' || k === 'kg' ? 'number' : 'text'} step="any"
                                   onChange={(e) => setRows(rows.map((x, j) => (j === i ? {...x, [k]: e.target.value} : x)))} />
                            <FieldMeta m={meta[`row${i}.${k}`]} />
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                  <button className="secondary" type="button" onClick={() => setRows([...rows, {style: '', colour: '', rolls: '', kg: ''}])}>Add a line</button>
                  {(['total_rolls', 'total_kg'] as const).map((t) => meta[t] && (
                    <div key={t} className={meta[t].attention ? 'msg attention' : 'msg'}><span className="note">{t === 'total_kg' ? 'Total kg' : 'Total rolls'} on the challan: {vals[t] || '—'}</span><FieldMeta m={meta[t]} /></div>
                  ))}
                </div>
              )}
            </div>
            <div className="actions">
              <button className="primary" type="button" disabled={save.busy || !factory || !vals.date || (kind === 'register' ? !vals.pieces_done : !rows.some((r) => r.style && r.kg))}
                      onClick={submit}>Confirm and save</button>
              <span className="note">You confirm every value; the code checks it again when it is saved.</span>
              <ErrorLine error={save.error} />
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
