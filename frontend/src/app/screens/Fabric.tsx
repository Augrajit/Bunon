// Step 3, fabric & handover: the exporter supplies the fabric. The booking per style comes from the delivery orders;
// fabric received is recorded from each challan (typed, or read from a photo and confirmed field by field, D43), and the
// code compares it with the booking: short, above the booking, late, or at another factory. Nothing here is invented.
import {Fragment} from 'react';
import {api, type S} from '../api';
import {Card, ErrorLine, Loaded, n, useAction, useApp, useLoad} from '../ui';
import {PhotoReader} from './PhotoReader';

export function Fabric({order}: {order: S['OrderOut']}) {
  const id = order.order_id;
  const {role, exporterRoles} = useApp();
  const fabric = useLoad(() => api.fabric(id), [id]);
  const split = useLoad(() => api.split(id), [id]);
  const meta = useLoad(() => api.meta());
  const conf = useLoad(() => api.confirmations(id), [id]);
  const waiting = (conf.data ?? []).filter((c) => c.status !== 'confirmed');
  const act = useAction();
  const factories = (split.data?.lines ?? []).map((l) => l.factory_id);
  const can = exporterRoles.includes(role);
  return (
    <>
      <section>
        <h1 className="head">Fabric to the factories</h1>
        <p className="lead">You supply the fabric. Record each delivery from its challan, typed or read from a photo, and
          Bunon checks it against the booking on the delivery orders.</p>
      </section>
      <Loaded q={conf} what="Loading the factories' confirmations…">
        {(cs) => cs.length === 0 ? null : (
          <Card title="Orders sent to the factories">
            <table>
              <thead><tr><th>Factory</th><th>Order</th><th>Status</th></tr></thead>
              <tbody>{cs.map((c) => (
                <tr key={c.factory_id}><td>{c.factory_id}</td><td className="note">{c.text}</td>
                  <td className={c.status === 'confirmed' ? 'okt' : 'warnt'}>
                    {c.status === 'confirmed' ? `Confirmed on day ${c.answered_day}` : c.status === 'issue' ? `Issue: ${c.note}` : 'Waiting for the factory'}</td></tr>
              ))}</tbody>
            </table>
            <div className="body note">Production starts only when every factory has confirmed its order in its app. In
              the demo, choose <b>Factory owner</b> under "Acting as" to open the factory's app and confirm.</div>
          </Card>
        )}
      </Loaded>
      <Loaded q={fabric} what="Loading the fabric booking…">
        {(f) => (
          <Card title="Fabric booked and received, per style">
            <table>
              <thead><tr><th>Style</th><th>Factory</th><th className="r">Booked, kg</th><th className="r">Received, kg</th>
                <th className="r hide-xs">Rolls</th><th>Status</th></tr></thead>
              <tbody>{f.rows.map((r) => (
                <Fragment key={r.style}><tr className={r.note ? 'attention noted' : ''}><td>{r.style}</td><td>{r.factory_id}</td><td className="r">{n(r.booked_kg)}</td>
                  <td className="r">{r.received_kg ? r.received_kg.toLocaleString('en-US', {maximumFractionDigits: 1}) : '—'}</td>
                  <td className="r hide-xs">{r.rolls || '—'}</td>
                  <td className={r.status === 'received in full' ? 'okt' : r.status === 'not received' ? 'note' : 'warnt'}>{r.status}</td></tr>
                  {r.note && <tr className="attention"><td colSpan={6}><b>Check {r.style}'s fabric rate.</b> {r.note}</td></tr>}</Fragment>
              ))}</tbody>
            </table>
            <div className="body note">{f.note} Needed by day {f.needed_by_day}. Fabric and trim prices are placeholders;
              the over-receipt margin is a placeholder too.</div>
          </Card>
        )}
      </Loaded>
      {can && factories.length > 0 && (
        <Card title="Record fabric received (a challan)">
          <div className="body">
            <PhotoReader orderId={id} kind="challan" factories={factories} readingEnabled={!!meta.data?.photo_reading} />
          </div>
        </Card>
      )}
      {(order.day < 12 || waiting.length > 0 || !can || act.error) && <Card>
        <div className="actions">
          {order.day < 12 && <button className="primary" type="button" disabled={act.busy || !can || waiting.length > 0 || conf.data === null}
                                     onClick={() => act.run(() => api.advance(id, 'update'))}>Next: day 12, the daily updates arrive</button>}
          {waiting.length > 0 && <span className="warnt">Waiting for {waiting.map((c) => c.factory_id).join(' and ')} to confirm the order.</span>}
          {!can && <span className="note">Switch to an exporter role to record fabric or move on.</span>}
          <ErrorLine error={act.error} />
        </div>
      </Card>}
    </>
  );
}
