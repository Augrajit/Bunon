// The factory's side, in a phone frame: its inbox, answering a request, the daily update (typed by the factory, so no
// AI reads it), its own record (platform rows, plus the synthetic history labelled so), the sharing choice, ratings and
// disputing a delay cause.
import {useEffect, useState} from 'react';
import {api, setWorkspace, type S} from '../api';
import {Banner, Card, ErrorLine, Loaded, Loading, n, pct, recordText, useAction, useApp, useLoad} from '../ui';
import {Ratings} from './Record';

export function FactoryView() {
  const {account} = useApp();
  if (account?.kind === 'factory_owner' && account.factory_id) return <OwnerView fid={account.factory_id} />;
  return <DemoFactoryView />;
}

// D47: a factory-owner account sees the requests exporters sent to its own factory (and nothing else of theirs).
function OwnerView({fid}: {fid: string}) {
  const reqs = useLoad(() => api.factoryRequests());
  const [pick, setPick] = useState(0);
  const r = reqs.data?.[pick] ?? null;
  setWorkspace(r?.workspace_id ?? null);   // the exporter workspace this request came from (checked by the API)
  const order = useLoad(() => (r ? api.order(r.order_id) : Promise.resolve(null)), [r?.workspace_id, r?.order_id]);
  return (
    <main className="content">
      <section>
        <h1 className="head">{fid}: requests from exporters</h1>
        <p className="lead">Every request an exporter sent your factory through Bunon. Answer it, post your daily update,
          and see your record. You see only your own requests, never the exporter's plan or other factories.</p>
      </section>
      <Loaded q={reqs} what="Loading your requests…">
        {(l) => l.length === 0 ? <Banner>No exporter has sent your factory a request yet.</Banner> : (
          <>
            {l.length > 1 && <label className="note">Request <select aria-label="Request" value={pick} onChange={(e) => setPick(Number(e.target.value))}>
              {l.map((x, i) => <option key={x.workspace_id + x.order_id} value={i}>{x.exporter ?? 'Exporter'} · {x.order_id}</option>)}</select></label>}
            {order.data ? <Phone key={r!.workspace_id + r!.order_id} order={order.data} fixedFid={fid} /> : <Loading what="Loading the request…" />}
          </>
        )}
      </Loaded>
    </main>
  );
}

function DemoFactoryView() {
  const orders = useLoad(() => api.orders());
  const order = orders.data?.[orders.data.length - 1] ?? null;
  return (
    <main className="content">
      <section>
        <h1 className="head">The factory's app</h1>
        <p className="lead">What a subcontract factory sees on its phone. Pick a factory; switch the demo role to a factory
          role to answer.</p>
      </section>
      {orders.data === null ? <Loading what="Loading…" /> : !order
        ? <Banner>No order yet. Enter as the exporter and confirm the demo order first.</Banner>
        : <Phone order={order} />}
    </main>
  );
}

function Phone({order, fixedFid}: {order: S['OrderOut']; fixedFid?: string}) {
  const id = order.order_id;
  // a factory account knows its own id; the one-click demo picks among the factories this order asked
  const round = useLoad(() => (fixedFid ? Promise.resolve(null) : api.round(id).catch(() => null)), [id, fixedFid]);
  // rescue messages exist only from the follow-up on (asking earlier is a 409)
  const rescueTime = ['follow_up', 'gate_qc', 'track_record'].includes(order.step);
  const extra = useLoad(() => (fixedFid || !rescueTime ? Promise.resolve(null) : api.rescueMessages(id).catch(() => null)),
                        [id, fixedFid, rescueTime]);
  const ids = fixedFid ? [fixedFid] : [...new Set([...(round.data?.drafts.map((d) => d.factory_id) ?? []),
                          ...(extra.data?.messages.filter((m) => m.sent).map((m) => m.factory_id) ?? [])])];
  // D49: the demo opens on the first factory that still has an order to confirm
  const conf = useLoad(() => (fixedFid ? Promise.resolve(null) : api.confirmations(id).catch(() => null)), [id, fixedFid]);
  const pending = conf.data?.find((c) => c.status !== 'confirmed')?.factory_id;
  const [fid, setFid] = useState<string>('');
  const f = fixedFid ?? (fid || pending || ids[0] || '');
  if (round.loading) return <Loading what="Loading…" />;
  if (!ids.length) return <Banner>No factory has been asked yet: approve the plan and send the sourcing round.</Banner>;
  return (
    <div className="grid2">
      <div className="phone">
        {!fixedFid && <label className="note">Factory <select aria-label="Factory" value={f} onChange={(e) => setFid(e.target.value)}>{ids.map((x) => <option key={x}>{x}</option>)}</select></label>}
        <OrderToConfirm key={`order-${f}`} order={order} fid={f} />
        <Sharing fid={f} />
        <Inbox order={order} fid={f} />
        <UpdateForm key={f} order={order} fid={f} />
      </div>
      <div className="stack">
        <OwnRecord fid={f} />
        <Ratings order={order} factoryId={f} />
      </div>
    </div>
  );
}

function Sharing({fid}: {fid: string}) {
  const {role, factoryRoles} = useApp();
  const rec = useLoad(() => api.factoryRecord(fid), [fid]);
  const act = useAction();
  const can = factoryRoles.includes(role);
  if (!rec.data) return null;
  const shared = rec.data.record_shared;
  return (
    <div className="msg">
      <b>Your record for new exporters</b>
      <p className="note">Exporters you work with always see their own orders with you. Sharing your record with exporters
        you have not worked with helps them trust you.</p>
      <div className="row">
        <span>{shared === null ? 'Not chosen yet' : shared ? 'Shared' : 'Not shared'}</span>
        <button className="secondary" type="button" disabled={act.busy || !can} onClick={() => act.run(() => api.sharing(fid, !shared))}>
          {shared ? 'Stop sharing' : 'Share it'}</button>
      </div>
      <ErrorLine error={act.error} />
    </div>
  );
}

// D49: after the exporter approves the split, the factory confirms its order (or raises an issue) before production.
function OrderToConfirm({order, fid}: {order: S['OrderOut']; fid: string}) {
  const {role, factoryRoles} = useApp();
  const q = useLoad(() => api.factoryOrder(fid, order.order_id), [fid, order.order_id]);
  const [issue, setIssue] = useState<string | null>(null);
  const act = useAction();
  const c = q.data;
  if (!c) return null;
  const can = factoryRoles.includes(role);
  if (c.status === 'confirmed') return <div className="msg okt">You confirmed this order on day {c.answered_day}. Production can start.</div>;
  return (
    <div className="msg attention stack" role="region" aria-label="Order to confirm">
      <b>Order to confirm</b>
      <div>{c.text}</div>
      {c.status === 'issue' && <div className="warnt">You raised an issue: “{c.note}”. The exporter sees it; confirm when it is settled.</div>}
      {issue === null ? (
        <div className="row">
          <button className="primary" type="button" disabled={act.busy || !can}
                  onClick={() => act.run(() => api.answerOrder(fid, {order_id: order.order_id, decision: 'confirm', note: ''}))}>Confirm the order</button>
          <button className="secondary" type="button" disabled={act.busy || !can} onClick={() => setIssue('')}>Raise an issue</button>
        </div>
      ) : (
        <div className="stack">
          <label className="note">What is the issue?<input value={issue} onChange={(e) => setIssue(e.target.value)} /></label>
          <div className="row">
            <button className="primary" type="button" disabled={act.busy || !can || !issue.trim()}
                    onClick={() => act.run(async () => { await api.answerOrder(fid, {order_id: order.order_id, decision: 'issue', note: issue}); setIssue(null); })}>Send to the exporter</button>
            <button className="secondary" type="button" onClick={() => setIssue(null)}>Cancel</button>
          </div>
        </div>
      )}
      {!can && <span className="note">Switch to a factory role to answer.</span>}
      <ErrorLine error={act.error} />
    </div>
  );
}

function Inbox({order, fid}: {order: S['OrderOut']; fid: string}) {
  const {role, factoryRoles} = useApp();
  const inbox = useLoad(() => api.inbox(fid, order.order_id), [fid, order.order_id]);
  const [v, setV] = useState({decision: 'accept' as 'accept' | 'reject' | 'counter', qty: '', late: '0', text: ''});
  const act = useAction();
  return (
    <Loaded q={inbox} what="Loading messages…">
      {(msgs) => {
        const asked = msgs.some((m) => m.kind === 'request');
        const answered = msgs.some((m) => m.kind === 'offer_reply' && m.direction === 'in');
        return (
          <>
            {msgs.map((m) => (
              <div key={m.msg_id} className={`msg ${m.direction === 'out' ? 'out' : ''}`}>
                <div className="note">{m.direction === 'out' ? 'From the exporter' : 'You'} · day {m.day}</div>
                <div>{m.text}</div>
              </div>
            ))}
            {asked && !answered && (
              <div className="msg stack">
                <b>Answer the request</b>
                <div className="row">{(['accept', 'counter', 'reject'] as const).map((d) => (
                  <label key={d} className="row"><input type="radio" name="dec" checked={v.decision === d} onChange={() => setV({...v, decision: d})} />{d}</label>
                ))}</div>
                <label className="note">Pieces you can make<input type="number" min={0} value={v.qty} onChange={(e) => setV({...v, qty: e.target.value})} /></label>
                <label className="note">Days late (0 if on time)<input type="number" min={0} value={v.late} onChange={(e) => setV({...v, late: e.target.value})} /></label>
                <label className="note">Message<input value={v.text} onChange={(e) => setV({...v, text: e.target.value})} /></label>
                <button className="primary" type="button" disabled={act.busy || !factoryRoles.includes(role)}
                        onClick={() => act.run(() => api.factoryReply(fid, {order_id: order.order_id, decision: v.decision,
                          qty: v.qty ? Number(v.qty) : null, delay_days: Number(v.late) || 0, text: v.text}))}>Send answer</button>
                {!factoryRoles.includes(role) && <span className="note">Switch to a factory role to answer.</span>}
                <ErrorLine error={act.error} />
              </div>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

// D46: the form starts from the factory's own latest update (workers planned; the last count as a hint), says when
// today's update is already posted, and asks for a reason only when the factory says it is late.
function UpdateForm({order, fid}: {order: S['OrderOut']; fid: string}) {
  const {role, factoryRoles} = useApp();
  const form = useLoad(() => api.factoryForm(fid, order.order_id), [fid, order.order_id, order.day]);
  const [v, setV] = useState({done: '', late: '0', why: '', present: '', planned: ''});
  const act = useAction();
  const f = form.data;
  useEffect(() => {
    if (f?.workers_planned != null) setV((x) => (x.planned ? x : {...x, planned: String(f.workers_planned)}));
  }, [f?.workers_planned]);
  if (order.day < 2) return null;
  if (f?.posted_today) return <div className="msg okt">Today's update (day {f.day}) is posted. The next one is due tomorrow.</div>;
  const below = f?.last_pieces != null && v.done !== '' && Number(v.done) < f.last_pieces;
  return (
    <div className="msg stack">
      <b>Daily update for day {order.day}</b>
      {f && <div className="note">Your pieces on this order: {n(f.pieces_planned)}.{f.last_pieces != null
        ? ` Your last update (day ${f.last_day}): ${n(f.last_pieces)} finished.` : ' No update posted yet.'}</div>}
      <label className="note">Pieces finished so far<input type="number" min={f?.last_pieces ?? 0} value={v.done} onChange={(e) => setV({...v, done: e.target.value})} /></label>
      {below && <div className="warnt">That is fewer than your last update ({n(f!.last_pieces)}). Check the count.</div>}
      <label className="note">Workers present<input type="number" min={0} value={v.present} onChange={(e) => setV({...v, present: e.target.value})} /></label>
      <label className="note">Workers planned<input type="number" min={0} value={v.planned} onChange={(e) => setV({...v, planned: e.target.value})} /></label>
      <label className="note">Days late (0 if on time)<input type="number" min={0} value={v.late} onChange={(e) => setV({...v, late: e.target.value})} /></label>
      {Number(v.late) > 0 && <label className="note">Why late? (in your own words)<input value={v.why} onChange={(e) => setV({...v, why: e.target.value})} /></label>}
      <button className="primary" type="button" disabled={act.busy || !factoryRoles.includes(role) || !v.done}
              onClick={() => act.run(() => api.factoryUpdate(fid, {order_id: order.order_id, pieces_done: Number(v.done), delay_days: Number(v.late) || 0,
                cause_text: Number(v.late) > 0 ? v.why : '', workers_present: v.present ? Number(v.present) : null, workers_planned: v.planned ? Number(v.planned) : null}))}>Post update</button>
      <ErrorLine error={act.error} />
    </div>
  );
}

function OwnRecord({fid}: {fid: string}) {
  const rec = useLoad(() => api.factoryRecord(fid), [fid]);
  return (
    <Loaded q={rec} what="Loading the record…">
      {(r) => {
        const p = r.platform as Record<string, number | null>;
        const h = r.synthetic_history;
        return (
          <Card title={`${fid}: your record`}>
            <table><tbody>
              <tr><td>Orders asked on Bunon</td><td className="r">{n(p.orders_asked)}</td></tr>
              <tr><td>On time (platform)</td><td className="r">{pct(p.on_time_rate)}</td></tr>
              <tr><td>QC pass (platform)</td><td className="r">{pct(p.qc_pass_rate, 1)}</td></tr>
              <tr><td>Past jobs, shipped on time <span className="badge">synthetic</span></td><td className="r">{recordText(r.record)}{h.on_time_rate !== null && ` (${pct(h.on_time_rate)})`}</td></tr>
              <tr><td>Model estimate</td><td className="r">{r.record.estimate === null ? 'None before the first job' : pct(r.record.estimate)}</td></tr>
            </tbody></table>
            <div className="body note">{r.estimate_note} Platform figures are counted from this demo's rows (simulated factories). Past jobs are synthetic (seed 42).</div>
          </Card>
        );
      }}
    </Loaded>
  );
}
