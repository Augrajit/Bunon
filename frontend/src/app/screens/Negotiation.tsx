// Step 2, negotiation (days 0-2): the plan and its memo, a new entrant's priced trial style, the sourcing round
// (drafts a person approves), the factories' replies read under the quote rule, and the split a person approves.
import {api, type S} from '../api';
import {Banner, bdt, bold, Card, ErrorLine, Loaded, Markdown, Metric, n, pct, place, RecordCell, Simulated, Source, useAction, useApp, useLoad} from '../ui';

const approved = (s: string | null | undefined) => s === 'approved' || s === 'superseded';

export function Negotiation({order}: {order: S['OrderOut']}) {
  const id = order.order_id;
  const plan = useLoad(() => api.plan(id), [id]);
  return (
    <>
      <section>
        <h1 className="head">Whom to ask, and how much</h1>
        <p className="lead num">{n(order.subcontract_qty)} pieces in {order.styles} styles, by {order.deadline} (fixed).
          Day {order.day}. Bunon plans which factories are most likely to ship every style on time; you approve before
          anything is sent.</p>
      </section>
      <Loaded q={plan} what="Computing the plan (about 25 seconds the first time)…">
        {(p) => (
          <>
            <PlanCard order={order} plan={p} />
            {approved(p.status) && <Round order={order} />}
          </>
        )}
      </Loaded>
    </>
  );
}

function PlanCard({order, plan: p}: {order: S['OrderOut']; plan: S['PlanOut']}) {
  const id = order.order_id;
  const {role, exporterRoles} = useApp();
  const memo = useLoad(() => api.memo(id), [id]);
  const entrants = useLoad(() => api.newEntrants(id), [id]);
  const act = useAction();
  if (!p.feasible) return <Banner kind="bad">No feasible plan under the current limits. Nothing was planned or sent.</Banner>;
  const canDecide = exporterRoles.includes(role);
  return (
    <>
      <div className="grid3">
        <Metric k="Chance every factory ships on its date" v={pct(p.chance, 1)} s={`Basic plan: ${pct(p.naive_chance, 1)}`} />
        {p.short_cost_bdt !== null
          ? <Metric k="Expected short pieces and rejects" v={bdt(p.short_cost_bdt)} s={`Basic plan: ${bdt(p.naive_short_cost_bdt)}`} />
          : <Metric k="Pieces allocated" v={n(p.pieces)} s={p.buffer_pcs ? `+${n(p.buffer_pcs)} over-cut` : 'No over-cut needed'} />}
        <Metric k="Cash cost" v={bdt(p.cost_total_bdt)} s={`Basic plan: ${bdt(p.naive_cost_bdt)}`} />
      </div>
      <p className="note num">Basic plan: the lowest prices at the capacity the factories declare. {p.short_cost_bdt !== null && <>{n(p.pieces)} pieces
        allocated, {p.buffer_pcs ? `${n(p.buffer_pcs)} of them over-cut` : 'no over-cut needed'}.</>}</p>
      {!p.target_met && <Banner kind="warn">No plan reaches the {pct(p.target)} target; this is the most likely one.</Banner>}
      <div className="grid2">
        <Card title="The plan">
          <table>
            <thead><tr><th>Factory, its record, the model estimate</th><th>Styles</th><th className="r">Pieces</th>
              <th className="r hide-xs">CM, ৳ per piece</th><th className="r hide-sm">Late or short in failed runs</th></tr></thead>
            <tbody>{p.lines.map((l) => (
              <tr key={l.factory_id}><td><b>{l.factory_id}</b> <span className="note">{place(l.district)}</span><RecordCell r={l.record} /></td><td>{l.styles.join(', ')}</td>
                <td className="r">{n(l.pieces)}</td><td className="r hide-xs">{l.cm_bdt_per_piece.toFixed(1)}</td>
                <td className="r hide-sm">{pct(l.fail_share)}</td></tr>
            ))}</tbody>
          </table>
          {p.why.map((w) => <WhyThis key={w.factory_id} w={w} />)}
          <div className="body note">{p.estimate_note}</div>
          {p.whole_styles && <div className="body note">Success means every factory ships its styles by its date. Short pieces
            and rejects are a cost: about {n(p.expected_short_pcs)} pieces short and {n(p.expected_reject_pcs)} rejects expected.</div>}
          <div className="actions">
            {approved(p.status) ? <span className="okt">Plan approved</span> : (
              <>
                <button className="primary" type="button" disabled={act.busy || !canDecide}
                        onClick={() => act.run(() => api.decide(id, {step: 'plan', decision: 'approved'}))}>Approve the plan</button>
                <button className="secondary" type="button" disabled={act.busy || !canDecide}
                        onClick={() => act.run(() => api.decide(id, {step: 'plan', decision: 'rejected'}))}>Reject</button>
                {!canDecide && <span className="note">Switch to an exporter role to decide.</span>}
                {p.status === 'rejected' && <span className="flag">Rejected</span>}
              </>
            )}
            <ErrorLine error={act.error} />
          </div>
        </Card>
        <Card title="Decision memo" className="brief">
          <div className="body">
            <Loaded q={memo} what="Writing the memo…">{(m) => <><Markdown text={m.markdown} /><Source source={m.source} />
              <p className="note">Naive plan = the basic plan on the cards above</p></>}</Loaded>
          </div>
        </Card>
      </div>
      <Loaded q={entrants} what="Checking new factories…">
        {(es) => <>{es.map((e) => (
          <Card key={e.factory_id} title={<>New entrant: {e.factory_id} ({place(e.district)}) · no past jobs {e.simulated && <span className="badge">Simulated profile</span>}</>}>
            <div className="body stack">
              <div className="note">Owner: {e.owner_background}</div>
              {e.vouches.map((v) => <div key={v.date + v.who} className="note">Vouched for by {v.who} on {v.date}: {v.note}</div>)}
              {e.site_visits.map((v) => <div key={v.date + v.by} className="note">Site visit on {v.date} by {v.by}: {v.findings}</div>)}
              {e.trial_style ? (
                <p className="num">Eligible for <b>one trial style</b> under the {pct(e.unproven_cap)} cap for unproven
                  factories: giving it <b>{e.trial_style}</b> gives a {pct(e.trial_chance, 1)} chance
                  ({e.trial_chance_delta !== null && e.trial_chance_delta >= 0 ? '+' : ''}{((e.trial_chance_delta ?? 0) * 100).toFixed(1)} pts)
                  and costs {bdt(e.trial_cost_delta_bdt)} more, plus {bdt(e.trial_short_cost_delta_bdt)} expected for short pieces.
                  The plan above does not include it; a person decides.</p>
              ) : <p className="note">Eligible, but no style fits its capacity, minimum batch and the cap.</p>}
            </div>
          </Card>
        ))}</>}
      </Loaded>
    </>
  );
}

// D52: why the plan uses a factory whose own record is not the best (computed by the planner's own measure)
function WhyThis({w}: {w: S['WhyFactory']}) {
  return (
    <div className="body stack why">
      <div><b>Why {w.factory_id}?</b> {w.text}</div>
      <details>
        <summary className="note">Compare {w.rows.map((r) => r.factory_id).join(', ')} for these {n(w.pieces)} pieces</summary>
        <div className="scroll-x"><table className="num">
          <thead><tr><th>Factory</th><th>Record</th><th className="r">CM, ৳</th><th className="r">Rejects (est.)</th><th className="r">Expected total*</th></tr></thead>
          <tbody>{w.rows.map((r) => <tr key={r.factory_id}><td>{r.factory_id}</td><td>{r.on_time} of {r.jobs}</td><td className="r">{r.cm_bdt_per_piece.toFixed(1)}</td>
            <td className="r">{pct(r.reject_rate, 1)}</td><td className="r">{bdt(r.expected_bdt)}</td></tr>)}</tbody>
        </table></div>
        <div className="note">*Rate, transport, expected short pieces and rejects, and lateness risk. Fabric costs the same at every factory.</div>
      </details>
    </div>
  );
}

function Round({order}: {order: S['OrderOut']}) {
  const id = order.order_id;
  const {role, exporterRoles} = useApp();
  const round = useLoad(() => api.round(id), [id]);
  const act = useAction();
  const can = exporterRoles.includes(role);
  return (
    <Loaded q={round} what="Drafting the requests…">
      {(r) => (
        <>
          <Card title="Sourcing round: requests to the factories">
            <table>
              <thead><tr><th>Factory</th><th className="r">Asked for</th><th className="hide-xs">Finish by</th><th>Message</th><th className="hide-sm">Written by</th><th>Status</th></tr></thead>
              <tbody>{r.drafts.map((d) => (
                <tr key={d.factory_id}><td>{d.factory_id}{d.record_shared === false && <div className="note">record not shared</div>}
                    {d.standby && <div className="note">Standby: asked for its full spare capacity, in case a planned factory says no</div>}</td>
                  <td className="r">{n(d.qty)}</td><td className="hide-xs">{d.finish_by}</td>
                  <td className="note">{d.text}</td><td className="hide-sm">{d.written_by === 'llm' ? 'AI (checked)' : 'template'}</td>
                  <td>{d.sent ? 'sent' : 'draft'}</td></tr>
              ))}</tbody>
            </table>
            <div className="body note">The plan's factories plus the best proven factory outside it as a standby, each in its
              own language. Every number in a message is filled in from the plan; nothing is sent until you approve.</div>
            <div className="actions">
              {!r.sent && <button className="primary" type="button" disabled={act.busy || !can}
                                  onClick={() => act.run(() => api.approveRound(id))}>Approve and send the requests</button>}
              {r.sent && order.day < 2 && <button className="primary" type="button" disabled={act.busy || !can}
                                                  onClick={() => act.run(() => api.advance(id, 'replies'))}>Next: day 2, the factories reply</button>}
              {r.sent && <span className="okt">Sent in the app</span>}
              {!can && <span className="note">Switch to an exporter role.</span>}
              <ErrorLine error={act.error} />
            </div>
          </Card>
          {r.sent && order.day >= 2 && <OffersAndSplit order={order} />}
        </>
      )}
    </Loaded>
  );
}

function OffersAndSplit({order}: {order: S['OrderOut']}) {
  const id = order.order_id;
  const {role, exporterRoles} = useApp();
  const offers = useLoad(() => api.offers(id), [id]);
  const split = useLoad(() => api.split(id), [id]);
  const act = useAction();
  const can = exporterRoles.includes(role);
  return (
    <>
      <Loaded q={offers} what="Reading the replies…">
        {(o) => (
          <Card title="Day 2: replies and offers">
            <table>
              <thead><tr><th>Factory</th><th>Reply</th><th>Decision</th><th className="r">Pieces</th><th className="r hide-xs">Days late</th><th className="hide-sm">Read by</th></tr></thead>
              <tbody>{o.offers.map((x) => (
                <tr key={x.factory_id}><td>{x.factory_id}<div><Simulated tag={x.simulated} /></div></td>
                  <td className="quote">“{x.text}”{x.conditions.length > 0 && <div className="note">Conditions: {x.conditions.map((c) => `“${c}”`).join('; ')}</div>}</td>
                  <td>{x.decision ?? 'read by hand'}</td><td className="r">{n(x.qty)}</td><td className="r hide-xs">{x.delay_days ?? ''}</td>
                  <td className="hide-sm"><Source source={x.read_by} /></td></tr>
              ))}</tbody>
            </table>
            {o.waiting_for.length > 0 && <div className="body note">No reply yet from {o.waiting_for.join(', ')}.</div>}
          </Card>
        )}
      </Loaded>
      <Loaded q={split} what="Splitting the order over the offers…">
        {(s) => (
          <Card title="Day 2: the split over the factories that said yes">
            {!s.feasible ? <div className="body"><Banner kind="bad">No feasible split: the factories that said yes cannot cover the order. Ask more factories.</Banner></div> : (
              <>
                <table>
                  <thead><tr><th>Factory</th><th>Styles</th><th className="r">Pieces</th><th className="r hide-xs">Offered or asked</th></tr></thead>
                  <tbody>{s.lines.map((l) => (
                    <tr key={l.factory_id}><td>{l.factory_id}</td><td>{l.styles.join(', ')}</td><td className="r">{n(l.pieces)}</td><td className="r hide-xs">{n(l.offered_or_asked)}</td></tr>
                  ))}</tbody>
                </table>
                <div className="body num">{bold(`Chance every style ships on time: **${pct(s.chance, 1)}** · cash cost ${bdt(s.cost_total_bdt)}`)}
                  {!s.target_met && <Banner kind="warn">The factories that said yes cannot reach the target; this is the most likely split.</Banner>}</div>
                <div className="actions">
                  <button className="primary" type="button" disabled={act.busy || !can}
                          onClick={() => act.run(() => api.decide(id, {step: 'split', decision: 'approved'}))}>Approve the split</button>
                  <ErrorLine error={act.error} />
                </div>
              </>
            )}
          </Card>
        )}
      </Loaded>
    </>
  );
}
