// Step 3, fabric & handover: the exporter supplies the fabric. Today this shows the booking per style from the delivery
// orders (fabric per piece, material per piece) and which factory sews it; delivery tracking against challans is the
// next feature after the renewal (HANDOFF §4). Nothing here is invented.
import {api, type S} from '../api';
import {Card, ErrorLine, Loaded, n, useAction, useApp, useLoad} from '../ui';

export function Fabric({order}: {order: S['OrderOut']}) {
  const id = order.order_id;
  const {role, exporterRoles} = useApp();
  const programme = useLoad(() => api.programme());
  const split = useLoad(() => api.split(id), [id]);
  const act = useAction();
  const factoryOf = new Map<string, string>();
  for (const l of split.data?.lines ?? []) for (const s of l.styles) factoryOf.set(s, l.factory_id);
  return (
    <>
      <section>
        <h1 className="head">Fabric to the factories</h1>
        <p className="lead">The split is approved. You supply the fabric: here is the booking per style from the delivery
          orders. Recording each delivery against its challan comes next.</p>
      </section>
      <Loaded q={programme} what="Loading the styles…">
        {(p) => (
          <Card title="Fabric booking per style">
            <table>
              <thead><tr><th>Style</th><th>Factory</th><th className="r">Pieces</th><th className="r">Fabric, kg per piece</th>
<th className="r hide-sm">Material, ৳ per piece</th></tr></thead>
              <tbody>{p.styles.map((s) => (
                <tr key={s.style_id}><td>{s.style_id}</td><td>{factoryOf.get(s.style_id) ?? '—'}</td><td className="r">{n(s.qty)}</td>
                  <td className="r">{s.fabric_kg_per_piece.toFixed(3)}</td>
                  <td className="r hide-sm">{s.material_bdt_per_piece.toFixed(1)}</td></tr>
              ))}</tbody>
            </table>
            <div className="body note">From the delivery orders' rates per dozen by size range, plus the waste allowance.
              Fabric and trim prices are placeholders.</div>
          </Card>
        )}
      </Loaded>
      <Card>
        <div className="actions">
          <button className="primary" type="button" disabled={act.busy || !exporterRoles.includes(role)}
                  onClick={() => act.run(() => api.advance(id, 'update'))}>Next: day 12, the daily updates arrive</button>
          <ErrorLine error={act.error} />
        </div>
      </Card>
    </>
  );
}
