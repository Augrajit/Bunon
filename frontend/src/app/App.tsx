// The app shell: login, the engine's wake-up, the sidebar (views, role, theme), order tabs and the six-step bar.
// Every number on screen comes from the API (./api.ts); this file only routes.
import {useCallback, useEffect, useState} from 'react';
import {BarChart3, Briefcase, Factory, Menu, Moon, Store, Sun, X} from 'lucide-react';
import {api, currentSession, forgetSession, newSession, setRole as setApiRole, STREAMLIT_BACKUP, type S} from './api';
import {Banner, Ctx, Loading, Logo, useLoad, type AppState} from './ui';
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
import {Chat} from './screens/Chat';

export const STEPS: {key: S['OrderOut']['step']; label: string}[] = [
  {key: 'intake', label: 'Intake'}, {key: 'negotiation', label: 'Negotiation'},
  {key: 'fabric_handover', label: 'Fabric & handover'}, {key: 'follow_up', label: 'Follow-up & rescue'},
  {key: 'gate_qc', label: 'Gate QC'}, {key: 'track_record', label: 'Track record'},
];
type View = 'exporter' | 'factory' | 'marketplace' | 'maths';
const NAV: {key: View; label: string; icon: typeof Briefcase}[] = [
  {key: 'exporter', label: 'Exporter', icon: Briefcase}, {key: 'factory', label: 'Factory', icon: Factory},
  {key: 'marketplace', label: 'Marketplace', icon: Store}, {key: 'maths', label: 'Show the maths', icon: BarChart3},
];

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
  const [role, setRoleState] = useState<string>('Merchandiser');
  const [version, setVersion] = useState(0);
  const [view, setView] = useState<View>('exporter');
  const [menu, setMenu] = useState(false);
  const [entered, setEntered] = useState<boolean>(() => currentSession() !== null);

  const setRole = useCallback((r: string) => { setApiRole(r); setRoleState(r); }, []);
  useEffect(() => { setApiRole(role); }, [role]);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  // Default roles if the session already existed (the API lists them on POST /session).
  const exporterRoles = roles?.exporter ?? ['Owner / director', 'Merchandiser', 'Production manager', 'Quality inspector'];
  const factoryRoles = roles?.factory ?? ['Factory owner', 'Floor supervisor'];
  const floorRole = roles?.floor_representative ?? 'Floor representative';
  const ctx: AppState = {role, setRole, version, refresh, exporterRoles, factoryRoles, floorRole};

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

  if (!entered) {
    return (
      <Ctx.Provider value={ctx}>
        <Login onEnter={async (side) => {
          const s = await newSession();
          setRoles(s.roles);
          setRole(side === 'factory' ? s.roles.factory[0] : s.roles.exporter[1]);
          setView(side === 'factory' ? 'factory' : 'exporter');
          setEntered(true);
        }} />
      </Ctx.Provider>
    );
  }

  const side = (
    <aside className={`side ${menu ? 'open' : ''}`} aria-label="Main navigation">
      <div className="row" style={{justifyContent: 'space-between'}}>
        <Logo />
        {menu && <button className="secondary" type="button" aria-label="Close menu" onClick={() => setMenu(false)}><X aria-hidden /></button>}
      </div>
      <nav className="nav">
        {NAV.map(({key, label, icon: Icon}) => (
          <button key={key} type="button" aria-current={view === key ? 'page' : undefined}
                  onClick={() => { setView(key); setMenu(false); }}><Icon aria-hidden />{label}</button>
        ))}
      </nav>
      <div className="side-foot">
        <label>Acting as (demo role)
          <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Demo role">
            <optgroup label="Exporter">{exporterRoles.map((r) => <option key={r}>{r}</option>)}
              <option>{floorRole}</option></optgroup>
            <optgroup label="Factory">{factoryRoles.map((r) => <option key={r}>{r}</option>)}</optgroup>
          </select>
        </label>
        <button className="toggle" type="button" onClick={toggleMode}>
          {mode === 'light' ? <Moon aria-hidden /> : <Sun aria-hidden />}{mode === 'light' ? 'Dark mode' : 'Light mode'}
        </button>
        <button className="toggle" type="button" onClick={() => { forgetSession(); setEntered(false); }}>Start over</button>
      </div>
    </aside>
  );

  return (
    <Ctx.Provider value={ctx}>
      <div className="app">
        {side}
        <div className="main">
          <div className="topbar"><Logo /><button type="button" aria-label="Open menu" onClick={() => setMenu(true)}><Menu aria-hidden /></button></div>
          {view === 'exporter' && <Exporter />}
          {view === 'factory' && <FactoryView />}
          {view === 'marketplace' && <Marketplace />}
          {view === 'maths' && <Maths />}
          <Notice />
        </div>
      </div>
    </Ctx.Provider>
  );
}

function Notice() {
  const meta = useLoad(() => api.meta());
  return <footer>{meta.data?.notice ?? 'Prototype: factories are pseudonymous; capacity, price and history are synthetic.'}</footer>;
}

// Exporter view: order tabs, the step bar (derived by the API), and the screen of the step being viewed.
function Exporter() {
  const orders = useLoad(() => api.orders());
  const [selected, setSelected] = useState<string | 'new' | null>(null);
  const [viewing, setViewing] = useState<S['OrderOut']['step'] | null>(null);
  const list = orders.data ?? [];
  const current = selected === 'new' ? null : list.find((o) => o.order_id === selected) ?? list[list.length - 1] ?? null;
  const showIntake = selected === 'new' || (orders.data !== null && !current);
  const step = showIntake ? 'intake' : viewing ?? current?.step ?? 'intake';
  const nowIdx = STEPS.findIndex((s) => s.key === (showIntake ? 'intake' : current?.step));

  return (
    <>
      <div className="tabs" role="tablist" aria-label="Orders">
        {list.map((o, i) => (
          <button key={o.order_id} className="tab" role="tab" aria-selected={!showIntake && current?.order_id === o.order_id}
                  onClick={() => { setSelected(o.order_id); setViewing(null); }}>
            Programme {i + 1} · {o.subcontract_qty.toLocaleString('en-US')} pcs</button>
        ))}
        <button className="tab" role="tab" aria-selected={showIntake} onClick={() => { setSelected('new'); setViewing(null); }}>+ New order</button>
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
            <Chat orderId={current.order_id} />
          </>
        )}
      </main>
    </>
  );
}
