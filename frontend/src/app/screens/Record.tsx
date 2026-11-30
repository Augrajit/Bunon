// Step 6, track record: what happened on the platform on this order (counted by code from requests, replies, updates
// and QC), the exporter's payments, and, beside it but never mixed in, the ratings both sides gave after QC.
import {useState} from 'react';
import {api, type S} from '../api';
import {bdt, Card, ErrorLine, Loaded, n, pct, Simulated, useAction, useApp, useLoad} from '../ui';

export function Record({order}: {order: S['OrderOut']}) {
  const id = order.order_id;
  const {role, exporterRoles} = useApp();
  const rec = useLoad(() => api.record(id), [id]);
  const tl = useLoad(() => api.timeline(id), [id]);
  const act = useAction();
  return (
    <>
      <section>
        <h1 className="head">The record from this order</h1>
        <p className="lead">Counted only from what happened on the platform: requests, replies, updates and QC. Never from
          rumours, and never from ratings.</p>
      </section>
      <Loaded q={rec} what="Loading the record…">
        {(r) => (
          <div className="grid2">
            <Card title="Verified record per factory">
              <table>
                <thead><tr><th>Factory</th><th>Answered</th><th className="hide-xs">Delays</th><th className="hide-sm">No cause given</th><th>On time</th><th className="r">QC pass</th></tr></thead>
                <tbody>{r.factories.map((f) => (
                  <tr key={f.factory_id}><td>{f.factory_id}</td><td>{f.answered ? f.decision : 'no reply'}</td>
                    <td className="hide-xs">{f.delays_reported}</td><td className="hide-sm">{f.delays_without_cause}</td>
                    <td>{f.delivered_on_time === null ? '—' : f.delivered_on_time ? <span className="okt">yes</span> : <span className="flag">no</span>}</td>
                    <td className="r">{pct(f.qc_pass_rate, 1)}</td></tr>
                ))}</tbody>
              </table>
              <div className="body note">In this demo the factories are simulated.</div>
            </Card>
            <Card title="Payments: the exporter's record">
              <table>
                <thead><tr><th>Factory</th><th className="r">Good pieces</th><th className="r">Amount</th><th className="r hide-xs">Due</th><th className="r">Paid</th></tr></thead>
                <tbody>{r.due.map((d) => (
                  <tr key={d.factory_id}><td>{d.factory_id}</td><td className="r">{n(d.good)}</td><td className="r">{bdt(d.amount_bdt)}</td>
                    <td className="r hide-xs">day {d.due_day}</td><td className="r">{d.paid_day === null ? '—' : `day ${d.paid_day}`}</td></tr>
                ))}</tbody>
              </table>
              <div className="body note">Amount = good pieces × the agreed CM rate, due {r.payment_term_days} days after delivery
                (placeholder term). Factories see whether an exporter pays on time, from these records only.
                {r.exporter.payments > 0 && <> Paid on time: {r.exporter.on_time} of {r.exporter.payments}.</>}</div>
              {r.due.some((d) => d.paid_day === null) && (
                <div className="actions">
                  <button className="primary" type="button" disabled={act.busy || !exporterRoles.includes(role)}
                          onClick={() => act.run(() => api.pay(id))}>Record payment today (day {order.day})</button>
                  <ErrorLine error={act.error} />
                </div>
              )}
            </Card>
          </div>
        )}
      </Loaded>
      <Ratings order={order} />
      <Loaded q={tl} what="Loading the timeline…">
        {(t) => (
          <Card title="Timeline">
            <table><thead><tr><th className="r">Day</th><th>What happened</th><th className="hide-sm">Who (role)</th></tr></thead>
              <tbody>{t.map((e, i) => <tr key={i}><td className="r">{e.day}</td><td>{e.summary}</td><td className="hide-sm">{e.role ?? (e.source === 'simulated_persona' ? 'simulated factory' : 'Bunon')}</td></tr>)}</tbody></table>
          </Card>
        )}
      </Loaded>
    </>
  );
}

export function Stars({value, onChange, label}: {value: number; onChange?: (v: number) => void; label: string}) {
  return (
    <div className="stars" role={onChange ? 'radiogroup' : undefined} aria-label={label}>
      {[1, 2, 3, 4, 5].map((k) => (
        <button key={k} type="button" aria-pressed={k === value} disabled={!onChange} onClick={() => onChange?.(k)}
                aria-label={`${k} of 5`}>{k}</button>
      ))}
    </div>
  );
}

// Ratings: opinions, both ways, after QC only. Shown apart from the verified record above.
export function Ratings({order, factoryId}: {order: S['OrderOut']; factoryId?: string}) {
  const id = order.order_id;
  const {role, exporterRoles, factoryRoles} = useApp();
  const q = useLoad(() => api.ratings(id), [id]);
  const isExporter = exporterRoles.includes(role);
  const isFactory = factoryRoles.includes(role);
  return (
    <Loaded q={q} what="Loading the ratings…">
      {(r) => {
        const rows = r.ratings.filter((x) => !factoryId || x.factory_id === factoryId);
        const toRate = isExporter ? r.open_for_exporter : isFactory && factoryId && r.open_for_factory.includes(factoryId) ? [factoryId] : [];
        return (
          <Card title="Ratings after delivery (opinions, kept apart from the record)">
            <div className="body stack">
              {rows.length === 0 && <p className="note">No ratings yet.</p>}
              {rows.map((x) => <RatingRow key={x.rating_id} id={id} x={x} questions={r.questions[x.side]} />)}
              {toRate.map((f) => <RateForm key={f} id={id} factoryId={f} side={isExporter ? 'exporter' : 'factory'}
                                           questions={r.questions[isExporter ? 'exporter' : 'factory']} />)}
            </div>
          </Card>
        );
      }}
    </Loaded>
  );
}

function RatingRow({id, x, questions}: {id: string; x: S['Rating']; questions: Record<string, string>}) {
  const {role, exporterRoles, factoryRoles} = useApp();
  const [text, setText] = useState('');
  const act = useAction();
  const canReply = !x.reply && (x.side === 'exporter' ? factoryRoles.includes(role) : exporterRoles.includes(role));
  return (
    <div className="msg">
      <div className="row"><b>{x.side === 'exporter' ? `The exporter rated ${x.factory_id}` : `${x.factory_id} rated the exporter`}</b>
        <Simulated tag={x.simulated} /><span className="note">day {x.day}</span></div>
      <table><tbody>{Object.entries(questions).map(([k, label]) => (
        <tr key={k}><td>{label}</td><td className="r">{x.scores[k]} of 5</td></tr>
      ))}</tbody></table>
      {x.comment && <p className="quote">“{x.comment}”</p>}
      {x.reply && <p><b>Reply</b> ({x.reply_role}): {x.reply}</p>}
      {canReply && (
        <div className="row">
          <input aria-label="Reply" placeholder="Reply once, in your own words" value={text} onChange={(e) => setText(e.target.value)} style={{flex: 1}} />
          <button className="secondary" type="button" disabled={act.busy || !text.trim()} onClick={() => act.run(() => api.replyRating(id, {rating_id: x.rating_id, text}))}>Reply</button>
          <ErrorLine error={act.error} />
        </div>
      )}
    </div>
  );
}

function RateForm({id, factoryId, side, questions}: {id: string; factoryId: string; side: 'exporter' | 'factory'; questions: Record<string, string>}) {
  const [scores, setScores] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const act = useAction();
  const complete = Object.keys(questions).every((k) => scores[k]);
  return (
    <div className="msg out stack">
      <b>{side === 'exporter' ? `Rate ${factoryId}` : 'Rate the exporter'}</b>
      {Object.entries(questions).map(([k, label]) => (
        <div key={k} className="row"><span style={{minWidth: 220}}>{label}</span>
          <Stars label={label} value={scores[k] ?? 0} onChange={(v) => setScores({...scores, [k]: v})} /></div>
      ))}
      <input aria-label="Comment" placeholder="A comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} />
      <div className="row">
        <button className="primary" type="button" disabled={act.busy || !complete}
                onClick={() => act.run(() => api.rate(id, {factory_id: factoryId, side, scores, comment}))}>Save rating</button>
        <ErrorLine error={act.error} />
      </div>
    </div>
  );
}
