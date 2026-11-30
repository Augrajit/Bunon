// Step 5, gate QC (day 26): the goods arrive; the quality inspector checks the pre-filled rows (the scripted delivery,
// simulated placeholder shares) and records good and rejected pieces. Only good pieces count.
import {useEffect, useState} from 'react';
import {api, type S} from '../api';
import {Card, ErrorLine, Loaded, n, useAction, useApp, useLoad} from '../ui';

export function Qc({order}: {order: S['OrderOut']}) {
  const id = order.order_id;
  const {role} = useApp();
  const qc = useLoad(() => api.qc(id), [id]);
  const [rows, setRows] = useState<S['QcRow'][]>([]);
  const act = useAction();
  useEffect(() => { if (qc.data) setRows(qc.data.prefill); }, [qc.data]);
  const set = (i: number, k: 'received' | 'rejected', v: number) => setRows(rows.map((r, j) => (j === i ? {...r, [k]: v} : r)));
  const inspector = role === 'Quality inspector';
  return (
    <>
      <section>
        <h1 className="head">The goods arrive for inspection</h1>
        <p className="lead">Day {order.day}. The quality inspector records what arrived and what passed. Only good pieces
          count towards the order and the factories' records.</p>
      </section>
      <Loaded q={qc} what="Loading the deliveries…">
        {() => (
          <Card title="Receive and QC">
            <table>
              <thead><tr><th>Factory</th><th className="r hide-xs">Expected</th><th className="r">Received</th><th className="r">Rejected</th><th className="hide-sm">Whole lot rejected</th><th className="r hide-xs">Day</th></tr></thead>
              <tbody>{rows.map((r, i) => (
                <tr key={r.factory_id}><td>{r.factory_id}</td><td className="r hide-xs">{n(r.expected)}</td>
                  <td className="r"><input type="number" min={0} aria-label={`Received from ${r.factory_id}`} value={r.received} disabled={!inspector}
                                           onChange={(e) => set(i, 'received', Number(e.target.value))} /></td>
                  <td className="r"><input type="number" min={0} aria-label={`Rejected from ${r.factory_id}`} value={r.rejected} disabled={!inspector}
                                           onChange={(e) => set(i, 'rejected', Number(e.target.value))} /></td>
                  <td className="hide-sm">{r.lot_rejected ? 'yes' : 'no'}</td><td className="r hide-xs">{r.day}</td></tr>
              ))}</tbody>
            </table>
            <div className="body note">Pre-filled from the scripted delivery and QC outcome (simulated, placeholder shares).
              Expected = approved pieces, capped at the latest projection from the updates.</div>
            <div className="actions">
              <button className="primary" type="button" disabled={act.busy || !inspector} onClick={() => act.run(() => api.recordQc(id, rows))}>Record QC</button>
              {!inspector && <span className="note">Switch the role to “Quality inspector” to record QC.</span>}
              <ErrorLine error={act.error} />
            </div>
          </Card>
        )}
      </Loaded>
    </>
  );
}
