// Marketplace: factories ranked in the interview's order (capacity, workers, capability, quality), with their profile
// (vouches, site visits) and whether a new entrant may take a trial style. Capacity, workers and history are synthetic.
import {useState} from 'react';
import {api} from '../api';
import {Card, Loaded, n, pct, useLoad} from '../ui';

export function Marketplace() {
  const orders = useLoad(() => api.orders());
  const last = orders.data?.[orders.data.length - 1]?.order_id;
  const list = useLoad(() => api.factories(last), [last]);
  const [open, setOpen] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [district, setDistrict] = useState('');
  const [newOnly, setNewOnly] = useState(false);
  return (
    <main className="content">
      <section>
        <h1 className="head">Marketplace</h1>
        <p className="lead">Every factory that could take this programme, ranked by capacity, then workers, then
          capability, then quality. New factories with a vouch and a recent site visit can earn a trial style.</p>
      </section>
      <Loaded q={list} what="Ranking the factories (the first time takes about 25 seconds)…">
        {(l) => {
          const districts = [...new Set(l.factories.map((f) => f.district))].sort();
          const rows = l.factories.filter((f) => (!district || f.district === district) && (!newOnly || f.new_entrant));
          const shown = showAll ? rows : rows.slice(0, 50);
          return (
            <div className="stack">
              <div className="row toolbar">
                <label className="note">District <select aria-label="District" value={district} onChange={(e) => setDistrict(e.target.value)}>
                  <option value="">All districts</option>{districts.map((d) => <option key={d}>{d}</option>)}</select></label>
                <label className="note check"><input type="checkbox" checked={newOnly} onChange={(e) => setNewOnly(e.target.checked)} /> New entrants only</label>
                <span className="note">{rows.length} of {l.factories.length} factories</span>
              </div>
              {open && <Profile fid={open} onClose={() => setOpen(null)} />}
              <Card title="Ranked factories">
                <div className="scroll-x">
                  <table>
                    <thead><tr><th>#</th><th>Factory</th><th>District</th><th className="r">Capacity</th><th className="r hide-sm">Workers</th>
                      <th className="r hide-sm">Capability</th><th className="r">Ships on time</th><th>Record</th></tr></thead>
                    <tbody>{shown.map((f) => (
                      <tr key={f.factory_id} className={open === f.factory_id ? 'sel' : ''}>
                        <td className="note">{l.factories.indexOf(f) + 1}</td>
                        <td><button className="link" type="button" onClick={() => setOpen(f.factory_id)}>{f.factory_id}</button>
                          {f.new_entrant && <> <span className="badge">New entrant</span></>}</td>
                        <td>{f.district}</td><td className="r">{n(f.capacity_risk_adj)}</td><td className="r hide-sm">{n(f.workers)}</td>
                        <td className="r hide-sm">{f.capability} of 3</td><td className="r">{pct(f.on_time_share)}</td>
                        <td>{f.record_shared === false ? 'not shared' : f.proven ? 'proven' : 'no past jobs'}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
                {!showAll && rows.length > 50 && <div className="actions"><button className="secondary" type="button" onClick={() => setShowAll(true)}>Show all {rows.length}</button></div>}
                <div className="body note">{l.note}</div>
              </Card>
            </div>
          );
        }}
      </Loaded>
    </main>
  );
}

function Profile({fid, onClose}: {fid: string; onClose: () => void}) {
  const p = useLoad(() => api.profile(fid), [fid]);
  return (
    <Card title={`${fid}: profile`}>
      <div className="actions"><button className="secondary" type="button" onClick={onClose}>Close the profile</button></div>
      <div className="body">
        {p.error?.status === 404 ? <p className="note">No profile yet: this factory has not set one up.</p> : (
          <Loaded q={p} what="Loading…">
            {(x) => (
              <div className="stack">
                {x.simulated && <span className="badge">Simulated profile</span>}
                <div>Owner: {x.owner_background}</div>
                {x.vouches.map((v) => <div key={v.date + v.who} className="note">Vouched for by {v.who} on {v.date}: {v.note}</div>)}
                {x.site_visits.map((v) => <div key={v.date + v.by} className="note">Site visit on {v.date} by {v.by}: {v.findings}</div>)}
                <div className={x.eligible_new_entrant ? 'okt' : 'note'}>{x.eligible_new_entrant ? 'Eligible for one trial style' : 'Not eligible for a trial style yet'}</div>
              </div>
            )}
          </Loaded>
        )}
      </div>
    </Card>
  );
}
