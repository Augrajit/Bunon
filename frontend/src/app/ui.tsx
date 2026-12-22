// Shared pieces: number formatting (format only, never arithmetic on engine results), the data hook, and small
// components (cards, banners, source badges).
import {createContext, useCallback, useContext, useEffect, useState, type ReactNode} from 'react';
// The logo slot (DEPLOY.md): the approved logo is ONE file, src/brand/logo.svg. Until it exists, the brand is the text
// "বুনন Bunon" in the app's font. Vite resolves this at build time, so a missing file is not an error.
const BRAND = import.meta.glob('../brand/logo.svg', {query: '?raw', import: 'default', eager: true}) as Record<string, string>;
const LOGO_SVG: string | null = Object.values(BRAND)[0] ?? null;
import {ApiError, ComputingError, type S} from './api';

// --- formatting ----------------------------------------------------------------------------------------------------
export const n = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString('en-US'));
export const pct = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(d)}%`);
export const bdt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `৳\u00a0${n(v)}`);
// D52: a factory's own record first, the model's estimate second, worded the same on every page
export const recordText = (r: S['OnTime']) => (r.jobs === null ? 'Record not shared' : r.jobs === 0 ? 'No record yet' : `${r.on_time} of ${r.jobs} on time`);
export function RecordCell({r}: {r: S['OnTime']}) {
  return <><div>{recordText(r)}{!!r.jobs && <> <span className="badge">synthetic</span></>}</div>
    {r.estimate !== null && <div className="note">Model estimate: {pct(r.estimate)}{r.thin && ' (few jobs: mostly the average of all factories)'}</div>}</>;
}
// District codes as people write them; the same in the API's sentences (an AI memo may carry a code)
const PLACES: Record<string, string> = {ashulia_savar: 'Ashulia/Savar', dhaka_city: 'Dhaka city', unknown: 'Not listed'};
export const place = (d: string) => PLACES[d] ?? d.charAt(0).toUpperCase() + d.slice(1).replace(/_/g, ' ');
export const tidy = (t: string) => t.replace(/\b(ashulia_savar|dhaka_city)\b/g, (d) => PLACES[d])
  .replace(/\((gazipur|narayanganj|chattogram|mymensingh|narsingdi|cumilla|manikganj|unknown)\)/g, (_, d: string) => `(${place(d)})`);
export const dayDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'});
export const fullDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});

// The API's text marks factory IDs as **F0123** (Markdown bold): show them bold, never as raw asterisks.
export const bold = (t: string) => tidy(t).split(/\*\*(.+?)\*\*/g).map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x));

// A small Markdown subset for memos and analyst answers (headings, bullets, bold); text only, no HTML injection.
export function Markdown({text}: {text: string}) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length}>{list.map((l, i) => <li key={i}>{bold(l)}</li>)}</ul>);
    list = [];
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (/^[-*] /.test(line)) { list.push(line.slice(2)); continue; }
    flush();
    if (!line) continue;
    const h = line.match(/^#{1,4} (.*)$/);
    blocks.push(h ? <h3 key={blocks.length}>{bold(h[1])}</h3> : <p key={blocks.length}>{bold(line)}</p>);
  }
  flush();
  return <div className="memo">{blocks}</div>;
}

// --- app context: role, refresh -------------------------------------------------------------------------------------
export interface AppState {
  role: string;
  setRole: (r: string) => void;
  version: number;
  refresh: () => void;
  exporterRoles: string[];
  factoryRoles: string[];
  floorRole: string;
  account?: S['Account'] | null;        // D47: the signed-in account (none for a one-click demo visitor)
  workspace?: S['WorkspaceOut'] | null; // its organisation (plan, join code), or the visitor's demo workspace
  reloadMe?: () => void;
}
export const Ctx = createContext<AppState | null>(null);
export function useApp(): AppState {
  const c = useContext(Ctx);
  if (!c) throw new Error('no app context');
  return c;
}

// --- data hook (D41) ------------------------------------------------------------------------------------------------
// Loads on mount, when its inputs (deps) change, and when the app refreshes after an action.
// - New inputs never show the previous inputs' numbers: the data is cleared at once.
// - While the engine computes in the background (HTTP 202) it shows "recalculating" with the progress and asks again.
// - After LOAD_TIMEOUT_MS it gives up with an error and a Retry button.
export const timing = {LOAD_TIMEOUT_MS: 6 * 60_000, POLL_MS: 2_000};

export interface Load<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  computing: S['Computing'] | null;
  retry: () => void;
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []): Load<T> {
  const {version} = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const [computing, setComputing] = useState<S['Computing'] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const inputs = JSON.stringify(deps);
  const [shownFor, setShownFor] = useState(inputs);
  if (shownFor !== inputs) {  // new inputs: drop the old numbers before this render shows them
    setShownFor(inputs);
    setData(null);
    setComputing(null);
    setError(null);
  }
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const t0 = Date.now();
    setLoading(true);
    setError(null);
    const once = () => {
      fn().then(
        (d) => { if (live) { setData(d); setComputing(null); setLoading(false); } },
        (e) => {
          if (!live) return;
          if (e instanceof ComputingError) {
            if (Date.now() - t0 > timing.LOAD_TIMEOUT_MS) {
              setComputing(null); setData(null); setLoading(false);
              setError(new ApiError(504, `Still not ready after ${Math.round(timing.LOAD_TIMEOUT_MS / 1000)} s (${e.progress.what}). ` +
                'The server may be busy or asleep.'));
              return;
            }
            setComputing(e.progress); setData(null);
            timer = setTimeout(once, timing.POLL_MS);
            return;
          }
          setComputing(null); setData(null); setLoading(false);
          setError(e instanceof ApiError ? e : new ApiError(0, String(e)));
        },
      );
    };
    once();
    return () => { live = false; if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, attempt, inputs]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return {data, error, loading, computing, retry};
}

// State that survives a visit to another page (D52), until the order is confirmed, the demo reset or the visitor leaves.
// Updates go to the store first, so an answer that arrives while the page is closed is kept too.
const kept = new Map<string, unknown>();
export const forgetKept = () => kept.clear();
export function useKept<T>(key: string, init: T): [T, (x: T | ((old: T) => T)) => void] {
  const [v, setV] = useState<T>(() => (kept.has(key) ? kept.get(key) as T : init));
  const set = useCallback((x: T | ((old: T) => T)) => {
    const old = kept.has(key) ? kept.get(key) as T : init;
    const next = typeof x === 'function' ? (x as (old: T) => T)(old) : x;
    kept.set(key, next);
    setV(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [v, set];
}

// An action button: runs the call, shows its error, refreshes every view on success.
export function useAction() {
  const {refresh} = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      refresh();
      return true;
    } catch (e) {
      setError(e instanceof ComputingError ? `Still computing (${e.progress.stage}); try again in a moment.`
        : e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [refresh]);
  return {busy, error, run};
}

// --- components -----------------------------------------------------------------------------------------------------
export function Logo({className = 'logo'}: {className?: string}) {
  if (LOGO_SVG) return <span className={className} role="img" aria-label="বুনন Bunon" dangerouslySetInnerHTML={{__html: LOGO_SVG}} />;
  return <span className={`${className} logo-text`} aria-label="বুনন Bunon"><span lang="bn" className="bn">বুনন</span> Bunon</span>;
}

export function Card({title, children, className = '', id}: {title?: ReactNode; children: ReactNode; className?: string; id?: string}) {
  return (
    <section className={`card ${className}`} aria-label={typeof title === 'string' ? title : undefined} id={id}>
      {title && <h2>{title}</h2>}
      {children}
    </section>
  );
}

export function Banner({kind = 'info', children}: {kind?: 'info' | 'warn' | 'bad' | 'ok'; children: ReactNode}) {
  return <div className={`banner ${kind}`} role={kind === 'bad' ? 'alert' : 'status'}>{children}</div>;
}

export function Loading({what}: {what: string}) {
  return <div className="note" role="status"><span className="spinner" aria-hidden />{what}</div>;
}

export function Recalculating({p}: {p: S['Computing']}) {
  return (
    <div className="stack" role="status" aria-live="polite">
      <div><span className="spinner" aria-hidden /><b>Recalculating:</b> {p.what.toLowerCase()}</div>
      <div className="progress" aria-hidden><span style={{width: `${Math.round(Math.max(0.03, p.fraction) * 100)}%`}} /></div>
      <div className="note">{p.stage} · {Math.round(p.elapsed_s)} s so far. The numbers appear when they are ready.</div>
    </div>
  );
}

// Loading / recalculating / error (with Retry) / data in one place. Never shows the previous inputs' data.
export function Loaded<T>({q, what, children}: {q: Load<T>; what: string; children: (d: T) => ReactNode}) {
  if (q.data !== null) return <>{children(q.data)}</>;
  if (q.computing) return <Recalculating p={q.computing} />;
  if (q.error) {
    if (q.error.status === 409) return <Banner kind="info">{q.error.message}</Banner>;
    return (
      <Banner kind="bad">
        <div className="row"><span>{q.error.message}</span>
          <button className="secondary" type="button" onClick={q.retry}>Retry</button></div>
      </Banner>
    );
  }
  return <Loading what={what} />;
}

export function Metric({k, v, s}: {k: string; v: ReactNode; s?: ReactNode}) {
  return <div className="card metric"><div className="k">{k}</div><div className="v num">{v}</div>{s && <div className="s">{s}</div>}</div>;
}

// Where an AI text came from (every AI text carries one).
export function Source({source, noNumbers = false}: {source: string | null | undefined; noNumbers?: boolean}) {
  const t = source === 'template' ? "Written by code from the engine's results, not by AI"
    : source === 'cache' ? 'AI, cached answer, checked by code'
    : source === 'live' ? 'AI, live answer, checked by code'
    : source === 'factory' ? 'Typed by the factory in its app (no AI)'
    : 'AI unavailable: read by a person';
  return <div className="src">{t}{noNumbers && source !== 'template' ? ' · no numbers; they come from the engine' : ''}</div>;
}

export function Simulated({tag}: {tag: string | null | undefined}) {
  return tag ? <span className="badge">{tag}</span> : null;
}

export function ErrorLine({error}: {error: string | null}) {
  return error ? <span className="flag" role="alert">{error}</span> : null;
}
