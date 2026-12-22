// The factory's side, in a phone frame: its inbox, answering a request, the daily update (typed by the factory, so no
// AI reads it), its own record (platform rows, plus the synthetic history labelled so), the sharing choice, ratings and
// disputing a delay cause.
import {useEffect, useState} from 'react';
import {api, setWorkspace, type S} from '../api';
import {type T, useLang, type Lang} from '../factoryText';
import {Banner, Card, ErrorLine, Loaded, Loading, n, pct, useAction, useApp, useLoad} from '../ui';
import {Ratings} from './Record';

export function FactoryView() {
  const {account} = useApp();
  const [lang, setLang, t] = useLang();
  return (
    <main className="content" lang={lang}>
      <div className="langs" role="group" aria-label="Language / ভাষা">
        {([['en', 'English'], ['bn', 'বাংলা']] as [Lang, string][]).map(([l, label]) => (
          <button key={l} type="button" lang={l} aria-pressed={lang === l} onClick={() => setLang(l)}>{label}</button>
        ))}
      </div>
      {account?.kind === 'factory_owner' && account.factory_id ? <OwnerView fid={account.factory_id} t={t} /> : <DemoFactoryView t={t} />}
    </main>
  );
}

// D47: a factory-owner account sees the requests exporters sent to its own factory (and nothing else of theirs).
function OwnerView({fid, t}: {fid: string; t: T}) {
  const reqs = useLoad(() => api.factoryRequests());
  const [pick, setPick] = useState(0);
  const r = reqs.data?.[pick] ?? null;
  setWorkspace(r?.workspace_id ?? null);   // the exporter workspace this request came from (checked by the API)
  const order = useLoad(() => (r ? api.order(r.order_id) : Promise.resolve(null)), [r?.workspace_id, r?.order_id]);
  return (
    <>
      <section>
        <h1 className="head">{t('owner.title', {f: fid})}</h1>
        <p className="lead">{t('owner.lead')}</p>
      </section>
      <Loaded q={reqs} what={t('loading')}>
        {(l) => l.length === 0 ? <Banner>{t('owner.none')}</Banner> : (
          <>
            {l.length > 1 && <label className="note">{t('owner.request')} <select aria-label={t('owner.request')} value={pick} onChange={(e) => setPick(Number(e.target.value))}>
              {l.map((x, i) => <option key={x.workspace_id + x.order_id} value={i}>{x.exporter ?? t('owner.exporter')} · {x.order_id}</option>)}</select></label>}
            {order.data ? <Phone key={r!.workspace_id + r!.order_id} order={order.data} fixedFid={fid} t={t} /> : <Loading what={t('loading')} />}
          </>
        )}
      </Loaded>
    </>
  );
}

function DemoFactoryView({t}: {t: T}) {
  const orders = useLoad(() => api.orders());
  const order = orders.data?.[orders.data.length - 1] ?? null;
  return (
    <>
      <section>
        <h1 className="head">{t('title')}</h1>
        <p className="lead">{t('lead')}</p>
      </section>
      {orders.data === null ? <Loading what={t('loading')} /> : !order
        ? <Banner>{t('none.order')}</Banner>
        : <Phone order={order} t={t} />}
    </>
  );
}

function Phone({order, fixedFid, t}: {order: S['OrderOut']; fixedFid?: string; t: T}) {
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
  if (round.loading) return <Loading what={t('loading')} />;
  if (!ids.length) return <Banner>{t('none.asked')}</Banner>;
  return (
    <div className="grid2">
      <div className="phone">
        {!fixedFid && <label className="note">{t('factory')} <select aria-label={t('factory')} value={f} onChange={(e) => setFid(e.target.value)}>{ids.map((x) => <option key={x}>{x}</option>)}</select></label>}
        <OrderToConfirm key={`order-${f}`} order={order} fid={f} t={t} />
        <Sharing fid={f} t={t} />
        <Inbox order={order} fid={f} t={t} />
        <UpdateForm key={f} order={order} fid={f} t={t} />
      </div>
      <div className="stack">
        <OwnRecord fid={f} t={t} />
        <Ratings order={order} factoryId={f} t={t} />
      </div>
    </div>
  );
}

function Sharing({fid, t}: {fid: string; t: T}) {
  const {role, factoryRoles} = useApp();
  const rec = useLoad(() => api.factoryRecord(fid), [fid]);
  const act = useAction();
  const can = factoryRoles.includes(role);
  if (!rec.data) return null;
  const shared = rec.data.record_shared;
  return (
    <div className="msg">
      <b>{t('share.title')}</b>
      <p className="note">{t('share.note')}</p>
      <div className="row">
        <span>{t(shared === null ? 'share.unset' : shared ? 'share.on' : 'share.off')}</span>
        <button className="secondary" type="button" disabled={act.busy || !can} onClick={() => act.run(() => api.sharing(fid, !shared))}>
          {t(shared ? 'share.stop' : 'share.start')}</button>
      </div>
      <ErrorLine error={act.error} />
    </div>
  );
}

// D49: after the exporter approves the split, the factory confirms its order (or raises an issue) before production.
function OrderToConfirm({order, fid, t}: {order: S['OrderOut']; fid: string; t: T}) {
  const {role, factoryRoles} = useApp();
  const q = useLoad(() => api.factoryOrder(fid, order.order_id), [fid, order.order_id]);
  const [issue, setIssue] = useState<string | null>(null);
  const act = useAction();
  const c = q.data;
  if (!c) return null;
  const can = factoryRoles.includes(role);
  if (c.status === 'confirmed') return <div className="msg okt">{t('order.done', {d: c.answered_day ?? ''})}</div>;
  return (
    <div className="msg attention stack" role="region" aria-label={t('order.title')}>
      <b>{t('order.title')}</b>
      <div>{c.text}</div>
      {c.status === 'issue' && <div className="warnt">{t('order.issue', {t: c.note ?? ''})}</div>}
      {issue === null ? (
        <div className="row">
          <button className="primary" type="button" disabled={act.busy || !can}
                  onClick={() => act.run(() => api.answerOrder(fid, {order_id: order.order_id, decision: 'confirm', note: ''}))}>{t('order.confirm')}</button>
          <button className="secondary" type="button" disabled={act.busy || !can} onClick={() => setIssue('')}>{t('order.raise')}</button>
        </div>
      ) : (
        <div className="stack">
          <label className="note">{t('order.what')}<input value={issue} onChange={(e) => setIssue(e.target.value)} /></label>
          <div className="row">
            <button className="primary" type="button" disabled={act.busy || !can || !issue.trim()}
                    onClick={() => act.run(async () => { await api.answerOrder(fid, {order_id: order.order_id, decision: 'issue', note: issue}); setIssue(null); })}>{t('order.send')}</button>
            <button className="secondary" type="button" onClick={() => setIssue(null)}>{t('cancel')}</button>
          </div>
        </div>
      )}
      {!can && <span className="note">{t('role.answer')}</span>}
      <ErrorLine error={act.error} />
    </div>
  );
}

function Inbox({order, fid, t}: {order: S['OrderOut']; fid: string; t: T}) {
  const {role, factoryRoles} = useApp();
  const inbox = useLoad(() => api.inbox(fid, order.order_id), [fid, order.order_id]);
  const [v, setV] = useState({decision: 'accept' as 'accept' | 'reject' | 'counter', qty: '', late: '0', text: ''});
  const act = useAction();
  return (
    <Loaded q={inbox} what={t('loading')}>
      {(msgs) => {
        const asked = msgs.some((m) => m.kind === 'request');
        const answered = msgs.some((m) => m.kind === 'offer_reply' && m.direction === 'in');
        return (
          <>
            {msgs.map((m) => (
              <div key={m.msg_id} className={`msg ${m.direction === 'out' ? 'out' : ''}`}>
                <div className="note">{t(m.direction === 'out' ? 'from.exporter' : 'from.you')} · {t('day', {d: m.day})}</div>
                <div>{m.text}</div>
              </div>
            ))}
            {asked && !answered && (
              <div className="msg stack">
                <b>{t('answer.title')}</b>
                <div className="row">{(['accept', 'counter', 'reject'] as const).map((d) => (
                  <label key={d} className="row"><input type="radio" name="dec" checked={v.decision === d} onChange={() => setV({...v, decision: d})} />{t(`answer.${d}`)}</label>
                ))}</div>
                <label className="note">{t('answer.pieces')}<input type="number" min={0} value={v.qty} onChange={(e) => setV({...v, qty: e.target.value})} /></label>
                <label className="note">{t('late')}<input type="number" min={0} value={v.late} onChange={(e) => setV({...v, late: e.target.value})} /></label>
                <label className="note">{t('answer.message')}<input value={v.text} onChange={(e) => setV({...v, text: e.target.value})} /></label>
                <button className="primary" type="button" disabled={act.busy || !factoryRoles.includes(role)}
                        onClick={() => act.run(() => api.factoryReply(fid, {order_id: order.order_id, decision: v.decision,
                          qty: v.qty ? Number(v.qty) : null, delay_days: Number(v.late) || 0, text: v.text}))}>{t('answer.send')}</button>
                {!factoryRoles.includes(role) && <span className="note">{t('role.answer')}</span>}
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
function UpdateForm({order, fid, t}: {order: S['OrderOut']; fid: string; t: T}) {
  const {role, factoryRoles} = useApp();
  const form = useLoad(() => api.factoryForm(fid, order.order_id), [fid, order.order_id, order.day]);
  const [v, setV] = useState({done: '', late: '0', why: '', present: '', planned: ''});
  const act = useAction();
  const f = form.data;
  useEffect(() => {
    if (f?.workers_planned != null) setV((x) => (x.planned ? x : {...x, planned: String(f.workers_planned)}));
  }, [f?.workers_planned]);
  if (order.day < 2) return null;
  if (f?.posted_today) return <div className="msg okt">{t('update.posted', {d: f.day})}</div>;
  const below = f?.last_pieces != null && v.done !== '' && Number(v.done) < f.last_pieces;
  return (
    <div className="msg stack">
      <b>{t('update.title', {d: order.day})}</b>
      {f && <div className="note">{t('update.planned', {n: n(f.pieces_planned)})}{' '}{f.last_pieces != null
        ? t('update.last', {d: f.last_day ?? '', n: n(f.last_pieces)}) : t('update.nolast')}</div>}
      <label className="note">{t('update.done')}<input type="number" min={f?.last_pieces ?? 0} value={v.done} onChange={(e) => setV({...v, done: e.target.value})} /></label>
      {below && <div className="warnt">{t('update.fewer', {n: n(f!.last_pieces)})}</div>}
      <label className="note">{t('update.present')}<input type="number" min={0} value={v.present} onChange={(e) => setV({...v, present: e.target.value})} /></label>
      <label className="note">{t('update.workers')}<input type="number" min={0} value={v.planned} onChange={(e) => setV({...v, planned: e.target.value})} /></label>
      <label className="note">{t('late')}<input type="number" min={0} value={v.late} onChange={(e) => setV({...v, late: e.target.value})} /></label>
      {Number(v.late) > 0 && <label className="note">{t('update.why')}<input value={v.why} onChange={(e) => setV({...v, why: e.target.value})} /></label>}
      <button className="primary" type="button" disabled={act.busy || !factoryRoles.includes(role) || !v.done}
              onClick={() => act.run(() => api.factoryUpdate(fid, {order_id: order.order_id, pieces_done: Number(v.done), delay_days: Number(v.late) || 0,
                cause_text: Number(v.late) > 0 ? v.why : '', workers_present: v.present ? Number(v.present) : null, workers_planned: v.planned ? Number(v.planned) : null}))}>{t('update.post')}</button>
      <ErrorLine error={act.error} />
    </div>
  );
}

function OwnRecord({fid, t}: {fid: string; t: T}) {
  const rec = useLoad(() => api.factoryRecord(fid), [fid]);
  return (
    <Loaded q={rec} what={t('loading')}>
      {(r) => {
        const p = r.platform as Record<string, number | null>;
        const h = r.synthetic_history;
        return (
          <Card title={t('record.title', {f: fid})}>
            <table><tbody>
              <tr><td>{t('record.asked')}</td><td className="r">{n(p.orders_asked)}</td></tr>
              <tr><td>{t('record.ontime')}</td><td className="r">{pct(p.on_time_rate)}</td></tr>
              <tr><td>{t('record.qc')}</td><td className="r">{pct(p.qc_pass_rate, 1)}</td></tr>
              <tr><td>{t('record.past')} <span className="badge">{t('synthetic')}</span></td><td className="r">{r.record.jobs ? t('record.of', {k: r.record.on_time ?? 0, n: r.record.jobs}) : t('record.none')}{h.on_time_rate !== null && ` (${pct(h.on_time_rate)})`}</td></tr>
              <tr><td>{t('record.estimate')}</td><td className="r">{r.record.estimate === null ? t('record.noestimate') : pct(r.record.estimate)}</td></tr>
            </tbody></table>
            <div className="body note">{t('record.note', {d: r.spare_days, p: pct(r.assumed_target)})}</div>
          </Card>
        );
      }}
    </Loaded>
  );
}
