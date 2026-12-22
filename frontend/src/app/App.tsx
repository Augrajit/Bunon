// The app shell: login, the engine's wake-up, the sidebar (views, role, theme), order tabs and the six-step bar.
// Every number on screen comes from the API (./api.ts); this file only routes.
import {useCallback, useEffect, useState} from 'react';
import {BarChart3, Briefcase, Factory, Menu, Moon, Store, Sun, Tag, X} from 'lucide-react';
import {api, ComputingError, currentSession, forgetSession, newSession, setRole as setApiRole, setWorkspace, STREAMLIT_BACKUP, type S} from './api';
import {Banner, Ctx, ErrorLine, forgetKept, Loading, Logo, timing, useKept, useLoad, type AppState} from './ui';
import {Login} from './screens/Login';
import {Intake} from './screens/Intake';
import {Negotiation} from './screens/Negotiation';
import {Fabric} from './screens/Fabric';
import {FollowUp} from './screens/FollowUp';
import {Qc} from './screens/Qc';
import {Record} from './screens/Record';
import {FactoryView} from './screens/FactoryView';
import {Marketplace} from './screens/Marketplace';
import {Maths} from './screens/Maths';
import {Pricing} from './screens/Pricing';
import {Chat} from './screens/Chat';

export const STEPS: {key: S['OrderOut']['step']; label: string}[] = [
  {key: 'intake', label: 'Intake'}, {key: 'negotiation', label: 'Negotiation'},
  {key: 'fabric_handover', label: 'Fabric & handover'}, {key: 'follow_up', label: 'Follow-up & rescue'},
  {key: 'gate_qc', label: 'Gate QC'}, {key: 'track_record', label: 'Track record'},
];
type View = 'exporter' | 'factory' | 'marketplace' | 'maths' | 'pricing';
const NAV: {key: View; label: string; icon: typeof Briefcase}[] = [
  {key: 'exporter', label: 'Exporter', icon: Briefcase}, {key: 'factory', label: 'Factory', icon: Factory},
  {key: 'marketplace', label: 'Marketplace', icon: Store}, {key: 'maths', label: 'Show the maths', icon: BarChart3},
  {key: 'pricing', label: 'Plans', icon: Tag},
];
const VIEWS: View[] = NAV.map((n) => n.key);

// Kept across a refresh (D47): the role and the view (the visitor id and the sign-in cookie already are).
function remembered(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function remember(key: string, v: string | null) {
  try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); } catch { /* storage blocked */ }
}

function useMode(): ['light' | 'dark', () => void] {
  const initial = (() => {
    try {
      const m = localStorage.getItem('bunon.mode');
      if (m === 'light' || m === 'dark') return m;
    } catch { /* storage blocked */ }
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  })();
  const [mode, setMode] = useState<'light' | 'dark'>(initial);
  useEffect(() => {
    document.documentElement.dataset.mode = mode;
    try { localStorage.setItem('bunon.mode', mode); } catch { /* ignore */ }
  }, [mode]);
  return [mode, () => setMode((m) => (m === 'light' ? 'dark' : 'light'))];
}

// The API may be asleep (free host): wait for /health, show one plain message, link the backup if it stays down.
function useEngine() {
  const [state, setState] = useState<'waking' | 'ready' | 'down'>('waking');
  useEffect(() => {
    let live = true;
    const t0 = Date.now();
    const poll = async () => {
      try {
        await api.health();
        if (live) setState('ready');
        return;
      } catch {
        if (Date.now() - t0 > 120_000) { if (live) setState('down'); return; }
      }
      if (live) setTimeout(poll, 3000);
    };
    poll();
    return () => { live = false; };
  }, []);
  return state;
}

export default function App() {
  const engine = useEngine();
  const [mode, toggleMode] = useMode();
  const [roles, setRoles] = useState<S['Roles'] | null>(null);
  const [role, setRoleState] = useState<string>(() => remembered('bunon.role') ?? 'Merchandiser');
  const [version, setVersion] = useState(0);
  const [view, setViewState] = useState<View>(() => {
    const v = remembered('bunon.view') as View | null;
    return v && VIEWS.includes(v) ? v : 'exporter';
  });
  const [menu, setMenu] = useState(false);
  const [run, setRun] = useState(0);
  const [me, setMe] = useState<S['MeOut'] | null>(null);
  const [checked, setChecked] = useState(false);
  const [entered, setEntered] = useState<boolean>(() => currentSession() !== null);
  const account = me?.account ?? null;

  const setRole = useCallback((r: string) => { setApiRole(r); setRoleState(r); remember('bunon.role', r); }, []);
  // D49: the role picker also moves between the two sides: a factory role opens the factory's app, an exporter role
  // (or the floor representative) the exporter's screens; Marketplace, maths and plans stay where they are.
  const pickRole = (r: string) => {
    setRole(r);
    const factorySide = (roles?.factory ?? ['Factory owner', 'Floor supervisor']).includes(r);
    if (factorySide && view === 'exporter') setView('factory');
    if (!factorySide && view === 'factory') setView('exporter');
  };
  const setView = useCallback((v: View) => { setViewState(v); remember('bunon.view', v); }, []);
  useEffect(() => { setApiRole(role); }, [role]);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const reloadMe = useCallback(() => { api.me().then(setMe).catch(() => {}); }, []);

  // Signed in already (the HttpOnly cookie), or a one-click visitor coming back after a refresh?
  useEffect(() => {
    if (engine !== 'ready' || checked) return;
    api.me().then((m) => {
      setMe(m);
      if (m.account) { adoptAccount(m.account); setEntered(true); }
    }).catch(() => {}).finally(() => setChecked(true));
  }, [engine, checked]); // eslint-disable-line react-hooks/exhaustive-deps

  const adoptAccount = (a: S['Account']) => {
    forgetSession();
    if (!a.roles.includes(role)) setRole(a.kind === 'exporter' ? a.roles[1] ?? a.roles[0] : a.roles[0]);
    if (a.kind === 'factory_owner') setView('factory');
  };

  // An account acts only in its own roles; a one-click visitor may switch between every demo role.
  const allExporter = roles?.exporter ?? ['Owner / director', 'Merchandiser', 'Production manager', 'Quality inspector'];
  const exporterRoles = account ? (account.kind === 'exporter' ? account.roles : []) : allExporter;
  const factoryRoles = account ? (account.kind === 'factory_owner' ? account.roles : []) : roles?.factory ?? ['Factory owner', 'Floor supervisor'];
  const floorRole = roles?.floor_representative ?? 'Floor representative';
  const ctx: AppState = {role, setRole, version, refresh, exporterRoles, factoryRoles, floorRole, account,
                         workspace: me?.workspace ?? null, reloadMe};
  const nav = NAV.filter((n) => !account || (account.kind === 'factory_owner' ? n.key === 'factory'
    : account.kind === 'floor_rep' ? n.key !== 'pricing' : true));

  if (engine !== 'ready') {
    return (
      <div className="login"><div className="card"><div className="body stack">
        <Logo />
        {engine === 'waking'
          ? <Loading what="Waking the engine. The free server sleeps when idle; this takes about a minute." />
          : <Banner kind="bad">The engine is not answering. Try again later, or use the backup app: <a href={STREAMLIT_BACKUP}>{STREAMLIT_BACKUP}</a></Banner>}
      </div></div></div>
    );
  }

  if (!checked) return <div className="login"><div className="card"><div className="body"><Loading what="Opening Bunon…" /></div></div></div>;

  if (!entered) {
    return (
      <Ctx.Provider value={ctx}>
        <Login onEnter={async (side) => {
          const s = await newSession();
          setRoles(s.roles);
          setRole(side === 'factory' ? s.roles.factory[0] : s.roles.exporter[1]);
          setView(side === 'factory' ? 'factory' : 'exporter');
          setMe(await api.me().catch(() => null));
          setEntered(true);
        }} onAccount={(m) => {
          setMe(m);
          if (m.account) adoptAccount(m.account);
          setEntered(true);
          refresh();
        }} />
      </Ctx.Provider>
    );
  }

  // Leave the screens first, then end the session: a screen still loading would otherwise ask once more after the
  // cookie is gone and get a 401 (seen on the live site, D48).
  const leave = async () => {
    const signedIn = !!account;
    setEntered(false);
    setMe(null);
    forgetSession();
    setWorkspace(null);
    forgetKept();
    if (signedIn) await api.logOut().catch(() => {});
  };
  // the exporter's screens start afresh: nothing typed or read for the old order stays
  const restart = () => { forgetKept(); setRun((x) => x + 1); refresh(); };
  const resetDemo = async () => {
    if (!window.confirm('Reset the demo? Its orders and timeline go back to the start.')) return;
    await api.resetDemo();
    restart();
    reloadMe();
  };
  const shown: View = nav.some((n) => n.key === view) ? view : nav[0].key;
  const canReset = account ? !!me?.workspace?.is_demo && account.kind !== 'factory_owner' : true;

  const side = (
    <aside className={`side ${menu ? 'open' : ''}`} aria-label="Main navigation">
      <div className="row" style={{justifyContent: 'space-between'}}>
        <Logo />
        {menu && <button className="secondary" type="button" aria-label="Close menu" onClick={() => setMenu(false)}><X aria-hidden /></button>}
      </div>
      <nav className="nav">
        {nav.map(({key, label, icon: Icon}) => (
          <button key={key} type="button" aria-current={shown === key ? 'page' : undefined}
                  onClick={() => { setView(key); setMenu(false); }}><Icon aria-hidden />{label}</button>
        ))}
      </nav>
      <div className="side-foot">
        {account && <div className="note"><b>{account.email}</b><br />{account.kind === 'factory_owner'
          ? `Factory owner, ${account.factory_id}` : account.kind === 'floor_rep' ? 'Floor representative' : me?.workspace?.name ?? 'Exporter'}
          {account.is_demo && ' · demo account'}</div>}
        <label>{account ? 'Acting as' : 'Acting as (demo role)'}
          <select value={role} onChange={(e) => pickRole(e.target.value)} aria-label="Demo role">
            {account ? account.roles.map((r) => <option key={r}>{r}</option>) : (
              <>
                <optgroup label="Exporter">{exporterRoles.map((r) => <option key={r}>{r}</option>)}
                  <option>{floorRole}</option></optgroup>
                <optgroup label="Factory">{factoryRoles.map((r) => <option key={r}>{r}</option>)}</optgroup>
              </>
            )}
          </select>
        </label>
        <button className="toggle" type="button" onClick={toggleMode}>
          {mode === 'light' ? <Moon aria-hidden /> : <Sun aria-hidden />}{mode === 'light' ? 'Dark mode' : 'Light mode'}
        </button>
        {canReset && exporterRoles.includes(role) && <JumpToDay12 onDone={() => { restart(); setView('exporter'); setMenu(false); }} />}
        {canReset && <button className="toggle" type="button" onClick={resetDemo}>Reset demo</button>}
        <button className="toggle" type="button" onClick={leave}>{account ? 'Log out' : 'Start over'}</button>
      </div>
    </aside>
  );

  return (
    <Ctx.Provider value={ctx}>
      <div className="app">
        {side}
        <div className="main">
          <div className="topbar"><Logo /><button type="button" aria-label="Open menu" onClick={() => setMenu(true)}><Menu aria-hidden /></button></div>
          {shown === 'exporter' && <Exporter key={run} />}
          {shown === 'factory' && <FactoryView />}
          {shown === 'marketplace' && <Marketplace />}
          {shown === 'maths' && <Maths />}
          {shown === 'pricing' && <Pricing />}
          <Notice />
        </div>
      </div>
    </Ctx.Provider>
  );
}

// D52: the presenter's shortcut, in demo workspaces only: the normal steps with their default choices, up to day 12
function JumpToDay12({onDone}: {onDone: () => void}) {
  const orders = useLoad(() => api.orders());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = orders.data?.[orders.data.length - 1];
  if (orders.data === null || (last && last.day >= 12)) return null;
  const jump = async () => {
    setBusy(true);
    setError(null);
    const t0 = Date.now();
    for (;;) {
      try {
        await api.jumpToDay12();
        onDone();
        break;
      } catch (e) {
        if (e instanceof ComputingError && Date.now() - t0 < timing.LOAD_TIMEOUT_MS) {   // a cold server: ask again
          await new Promise((r) => setTimeout(r, timing.POLL_MS));
          continue;
        }
        setError(e instanceof Error ? e.message : String(e));
        break;
      }
    }
    setBusy(false);
  };
  return (
    <div className="shortcut">
      <div>Demo shortcut</div>
      <button className="toggle" type="button" disabled={busy} onClick={jump}
              title="Takes every step up to day 12 with its default choice, and stops before the floor report">{busy ? 'Jumping…' : 'Jump to day 12'}</button>
      <ErrorLine error={error} />
    </div>
  );
}

function Notice() {
  const meta = useLoad(() => api.meta());
  return <footer>{meta.data?.notice ?? 'Prototype: factories are pseudonymous; capacity, price and history are synthetic.'}</footer>;
}

// Exporter view: order tabs, the step bar (derived by the API), and the screen of the step being viewed.
function Exporter() {
  const orders = useLoad(() => api.orders());
  const [selected, setSelected] = useKept<string | 'new' | null>('exporter.selected', null);
  const [viewing, setViewing] = useState<S['OrderOut']['step'] | null>(null);
  const list = orders.data ?? [];
  const current = selected === 'new' ? null : list.find((o) => o.order_id === selected) ?? list[list.length - 1] ?? null;
  const showIntake = selected === 'new' || (orders.data !== null && !current);
  const step = showIntake ? 'intake' : viewing ?? current?.step ?? 'intake';
  const nowIdx = STEPS.findIndex((s) => s.key === (showIntake ? 'intake' : current?.step));

  return (
    <>
      <div className="tabline">
      <div className="tabs" role="tablist" aria-label="Orders">
        {list.map((o, i) => (
          <button key={o.order_id} className="tab" role="tab" aria-selected={!showIntake && current?.order_id === o.order_id}
                  onClick={() => { setSelected(o.order_id); setViewing(null); }}>
            Programme {i + 1} · {o.subcontract_qty.toLocaleString('en-US')} pcs</button>
        ))}
        <button className="tab" role="tab" aria-selected={showIntake} onClick={() => { setSelected('new'); setViewing(null); }}>+ New order</button>
      </div>
      {!showIntake && current && <Chat orderId={current.order_id} />}
      </div>
      <nav className="steps num" aria-label="Order steps">
        {STEPS.map((s, i) => {
          const cls = i < nowIdx ? 'done' : i === nowIdx ? 'now' : '';
          return (
            <button key={s.key} type="button" className={`step ${cls} ${s.key === step ? 'viewing' : ''}`}
                    aria-current={i === nowIdx ? 'step' : undefined} disabled={i > nowIdx || showIntake}
                    onClick={() => setViewing(i === nowIdx ? null : s.key)}>
              <b>Step {i + 1}</b>{s.label}
            </button>
          );
        })}
      </nav>
      <main className="content">
        {orders.data === null && !orders.error && <Loading what="Loading your orders…" />}
        {showIntake && <Intake onConfirmed={(o) => { setSelected(o.order_id); setViewing(null); }} />}
        {!showIntake && current && (
          <>
            {step === 'negotiation' && <Negotiation order={current} />}
            {step === 'fabric_handover' && <Fabric order={current} />}
            {step === 'follow_up' && <FollowUp order={current} />}
            {step === 'gate_qc' && <Qc order={current} />}
            {step === 'track_record' && <Record order={current} />}
          </>
        )}
      </main>
    </>
  );
}
