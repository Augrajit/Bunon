// Show the maths: the plan comparison, the over-cut curve, the candidates' forecasts and the calibration. Read-only;
// every figure is from the engine.
import {api} from '../api';
import {Banner, bdt, Card, Loaded, Loading, n, pct, place, useLoad} from '../ui';

const NAMES: Record<string, string> = {baseline: 'Basic plan: declared capacity, lowest price', baseline_buffered: 'Basic plan with the same over-cut', ours: "Bunon's plan"};

export function Maths() {
  const orders = useLoad(() => api.orders());
  const last = orders.data?.[orders.data.length - 1]?.order_id;
  return (
    <main className="content">
      <section>
        <h1 className="head">Show the maths</h1>
        <p className="lead">How the plan was chosen: the same simulation scores every plan, and the synthetic lateness is
          calibrated to the interview's base rate (a placeholder anchor).</p>
      </section>
      {orders.data === null ? <Loading what="Loading…" /> : !last ? <Banner>Confirm an order first.</Banner> : <Body id={last} />}
    </main>
  );
}

function Body({id}: {id: string}) {
  const m = useLoad(() => api.maths(id), [id]);
  return (
    <Loaded q={m} what="Loading the maths…">
      {(x) => (
        <>
          <Card title="Three plans, one simulation">
            <table><thead><tr><th>Plan</th><th className="r">Chance every style ships on time</th><th className="r hide-xs">Over-cut</th><th className="r">Cash cost</th><th className="r hide-sm">Short pieces</th></tr></thead>
              <tbody>{x.comparison.map((c) => <tr key={c.name}><td>{NAMES[c.name]}</td><td className="r">{pct(c.chance, 1)}</td>
                <td className="r hide-xs">{n(c.buffer_pcs)}</td><td className="r">{bdt(c.cost_total_bdt)}</td><td className="r hide-sm">{bdt(c.short_cost_bdt)}</td></tr>)}</tbody></table>
          </Card>
          <div className="grid2">
            <Card title="Over-cut and the chance of success">
              <table><thead><tr><th className="r">Over-cut</th><th className="r">Bunon</th><th className="r">Basic plan</th></tr></thead>
                <tbody>{x.frontier.map((f) => <tr key={f.buffer}><td className="r">{pct(f.buffer)}</td><td className="r">{pct(f.ours, 1)}</td><td className="r">{pct(f.baseline, 1)}</td></tr>)}</tbody></table>
            </Card>
            <Card title="Calibration">
              <div className="body stack num">
                <div>Target base rate: the basic plan succeeds {pct(x.calibration.target)} of the time.</div>
                <div>After calibration: basic plan {pct(x.calibration.naive_p, 1)}, Bunon {pct(x.calibration.bunon_p, 1)}.</div>
                <div className="note">{x.calibration.note} ({x.calibration.date})</div>
              </div>
            </Card>
          </div>
          <Card title="Candidates (ranked)">
            <table><thead><tr><th>Factory</th><th className="hide-xs">District</th><th className="r">Capacity, declared</th><th className="r">Risk-adjusted</th>
              <th className="r hide-sm">CM, ৳</th><th className="r">Late or fails</th><th className="r hide-sm">Short share</th></tr></thead>
              <tbody>{x.candidates.slice(0, 30).map((c) => <tr key={c.factory_id}><td>{c.factory_id}</td><td className="hide-xs">{place(c.district)}</td>
                <td className="r">{n(c.window_capacity_declared)}</td><td className="r">{n(c.window_capacity_risk_adj)}</td>
                <td className="r hide-sm">{c.unit_price_bdt.toFixed(1)}</td><td className="r">{pct(c.p_fail, 1)}</td><td className="r hide-sm">{pct(c.short_share, 1)}</td></tr>)}</tbody></table>
            <div className="body note">Capacity, price and history are synthetic (seed 42). Showing the first 30 of {x.candidates.length}.</div>
          </Card>
        </>
      )}
    </Loaded>
  );
}
