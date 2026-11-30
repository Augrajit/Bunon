// Shared pieces: number formatting (format only, never arithmetic on engine results), the data hook, and small
// components (cards, banners, source badges).
import {createContext, useCallback, useContext, useEffect, useState, type ReactNode} from 'react';
// The logo slot (DEPLOY.md): the approved logo is ONE file, src/brand/logo.svg. Until it exists, the brand is the text
// "বুনন Bunon" in the app's font. Vite resolves this at build time, so a missing file is not an error.
const BRAND = import.meta.glob('../brand/logo.svg', {query: '?raw', import: 'default', eager: true}) as Record<string, string>;
const LOGO_SVG: string | null = Object.values(BRAND)[0] ?? null;
import {ApiError} from './api';

// --- formatting ----------------------------------------------------------------------------------------------------
export const n = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Math.round(v).toLocaleString('en-US'));
export const pct = (v: number | null | undefined, d = 0) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(d)}%`);
export const bdt = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `৳ ${n(v)}`);
export const dayDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {weekday: 'short', day: 'numeric', month: 'short'});
export const fullDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});

// The API's text marks factory IDs as **F0123** (Markdown bold): show them bold, never as raw asterisks.
export const bold = (t: string) => t.split(/\*\*(.+?)\*\*/g).map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x));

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
}
export const Ctx = createContext<AppState | null>(null);
export function useApp(): AppState {
  const c = useContext(Ctx);
  if (!c) throw new Error('no app context');
  return c;
}

// --- data hook: loads on mount and whenever the app refreshes after an action ----------------------------------------
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const {version} = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    setLoading(true);
    fn().then(
      (d) => { if (live) { setData(d); setError(null); setLoading(false); } },
      (e) => { if (live) { setError(e instanceof ApiError ? e : new ApiError(0, String(e))); setLoading(false); } },
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return {data, error, loading};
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
      setError(e instanceof Error ? e.message : String(e));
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

// Loading / error / data in one place. `waitNote` explains a long first computation.
export function Loaded<T>({q, what, children}: {q: {data: T | null; error: ApiError | null; loading: boolean}; what: string; children: (d: T) => ReactNode}) {
  if (q.data !== null) return <>{children(q.data)}</>;
  if (q.error) return <Banner kind={q.error.status === 409 ? 'info' : 'bad'}>{q.error.message}</Banner>;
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
