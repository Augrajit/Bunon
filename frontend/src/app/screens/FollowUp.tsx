// Step 4, follow-up & rescue (days 12-14): the daily updates (the factory's report and the exporter's floor count, read
// or typed), the forecast from the engine, the brief "What it means" box, the rescue options with their chance and cost,
// the messages a person approves, and why the factory is late (AI suggests, a person decides).
import {useState} from 'react';
import {PhotoReader} from './PhotoReader';
import {api, type S} from '../api';
import {Banner, bdt, bold, Card, ErrorLine, Loaded, n, pct, Simulated, Source, tidy, useAction, useApp, useLoad, dayDate} from '../ui';

// D52: the level comes from the pieces short and the days left to act (the API), never from the percentage
const LEVEL: Record<string, string> = {'act today': 'bad', 'act soon': 'watch', 'behind target': 'watch', watch: 'watch', 'on track': 'ok'};
export const CHANCE_LABEL = 'Chance every factory ships on its date (possibly short)';
function levelText(f: S['ForecastOut']): string {
  if (f.level === 'act soon') return `Short, ${f.days_to_act} ${f.days_to_act === 1 ? 'day' : 'days'} to act`;
  return ({'act today': 'Act today', 'behind target': 'Behind target', watch: 'Watch', 'on track': 'On track'} as Record<string, string>)[f.level] ?? f.level;
}

export function FollowUp({order}: {order: S['OrderOut']}) {
  const id = order.order_id;
  const forecast = useLoad(() => api.forecast(id), [id]);
  const updates = useLoad(() => api.updates(id), [id]);
  return (
    <>
      <StorySoFar id={id} />
      <Loaded q={forecast} what="Reading today's updates and re-forecasting the order…">
        {(f) => <Headline f={f} />}
      </Loaded>
      <div className="grid2">
        <Loaded q={updates} what="Reading the updates…">{(u) => <Reports order={order} u={u} />}</Loaded>
        {forecast.data && <Brief id={id} />}
      </div>
      <RegisterPhoto order={order} />
      {forecast.data && <Rescue order={order} f={forecast.data} />}
      {forecast.data && <Attribution id={id} />}
    </>
  );
}

// D53: after "Jump to day 12" only: what the shortcut went through, from the order's own timeline, replies and updates.
// Nothing here is written for the strip; a step missing from the timeline is not shown.
function StorySoFar({id}: {id: string}) {
  const timeline = useLoad(() => api.timeline(id), [id]);
  const offers = useLoad(() => api.offers(id), [id]);
  const updates = useLoad(() => api.updates(id), [id]);
  const ev = timeline.data;
  if (!ev || !offers.data || !updates.data || !ev.some((e) => e.kind === 'demo_shortcut')) return null;
  const last = (kind: string, starts = '') => ev.filter((e) => e.kind === kind && e.summary.startsWith(starts)).pop();
  const sent = last('requests_sent'), replied = last('offer_reply_received'), split = last('plan_approved', 'Split from offers');
  const up = updates.data.updates[0];
  const reply = offers.data.offers.find((o) => o.factory_id === up?.factory_id);
  const val = (k: string) => up?.fields.find((x) => x.name === k && x.status === 'ok')?.value ?? null;
  const done = val('pieces_done'), late = val('delay_days');
  return (
    <section className="story" aria-label="Story so far">
      <h2>Story so far <span className="note">from this order's timeline; the factories are simulated</span></h2>
      <ol>
        {sent && <li><b>Day {sent.day}: requests sent</b><div>{sent.summary}</div></li>}
        {replied && <li><b>Day {replied.day}: the factories reply</b>
          {reply && <div>{reply.factory_id}: <span className="quote">“{reply.text}”</span></div>}</li>}
        {split && <li><b>Day {split.day}: split approved</b><div>{tidy(split.summary.replace(/^.*?\((.*)\)$/, '$1').replace(/, P [\d.]+/, ''))}</div></li>}
        {up && <li><b>Day {up.day}: daily update</b><div>{up.factory_id}: {done !== null && <>{n(Number(done))} pieces done</>}
          {done !== null && late !== null && ', '}{late !== null && <>{late} {late === '1' ? 'day' : 'days'} late</>}{done === null && late === null && 'see Today\'s reports'}</div></li>}
      </ol>
    </section>
  );
}

function Headline({f}: {f: S['ForecastOut']}) {
  const fc = f.forecasts[0];
  const lastToday = f.last_rescue_day === f.day;
  return (
    <section className="stack">
      <div>
        <h1 className="head">{f.order_shortfall > 0 ? <>{fc.factory_id} is heading for {n(fc.shortfall)} pieces short</>
          : <>{fc.factory_id} is at {pct(fc.output_ratio)} of its daily target</>}
          <span className={`status ${LEVEL[f.level] ?? 'watch'}`}>{levelText(f)}</span></h1>
        <p className="lead num">Day {f.day}, {dayDate(f.date)}. {n(fc.pieces_done)} of {n(fc.planned)} pieces done
          {fc.workers_present !== null && fc.workers_planned ? `, ${fc.workers_present} of ${fc.workers_planned} workers present` : ''}
          {fc.reporter === 'floor_rep' ? ' (counted by your floor representative)' : ''}: {pct(fc.output_ratio)} of its daily
          target. At this rate it makes {n(fc.projected)} by its ship-by date.
          {f.order_shortfall > 0 && <> Last day to rescue: {f.last_rescue_day === null ? 'none left' : lastToday ? 'today' : `day ${f.last_rescue_day}`}.</>}</p>
      </div>
      {f.before && <BeforeAfter f={f} b={f.before} />}
      {f.loss && <LossHeadline f={f} l={f.loss} />}
      {f.forecasts.length > 1 && (
        <Card title={`${f.forecasts.length} factories sent updates`}>
          <table><thead><tr><th>Factory</th><th className="r">Done</th><th className="r">Output vs target</th><th className="r">By ship-by day</th><th className="r">Short</th></tr></thead>
            <tbody>{f.forecasts.map((x) => <tr key={x.factory_id}><td>{x.factory_id}</td><td className="r">{n(x.pieces_done)}</td>
              <td className="r">{pct(x.output_ratio)}</td><td className="r">{n(x.projected)}</td><td className="r">{n(x.shortfall)}</td></tr>)}</tbody></table>
        </Card>
      )}
      <details className="how note num">
        <summary>How this is worked out</summary>
        {f.loss && f.order_shortfall > 0 && <p>The cancellation risk is an assumption: {bdt(f.loss.cancel_loss_bdt)} lost if a late factory makes the buyer cancel the
          order, times the chance of that. Options within {pct(f.loss.tie_pct)} of each other, risk included, are called about the same.</p>}
        <p>{CHANCE_LABEL}: <b>{pct(f.chance_after, 1)}</b>{f.chance_after !== f.chance_before && <> (planned: {pct(f.chance_before, 1)})</>}. {f.chance_note}</p>
      </details>
    </section>
  );
}

// D52: a floor count must visibly matter: the same screen on the factory's own report, and on the floor count
function BeforeAfter({f, b}: {f: S['ForecastOut']; b: S['BeforeFloor']}) {
  const best = (l: S['LossOut'] | null | undefined, short: number) => (short <= 0 ? 'not needed' : !l || !l.own.length ? 'none you can decide alone'
    : l.verdict === 'same' || l.verdict === 'depends' ? l.own.map((o) => `${SHORT[o.kind]} ${bdt(o.total_bdt)}`).join(' or ')
      : l.own.filter((o) => l.best.includes(o.kind)).map((o) => `${SHORT[o.kind]} ${bdt(o.total_bdt)}`)[0] ?? 'doing nothing costs least');
  const same = b.floor_count === b.factory_count;
  const change = f.order_shortfall - b.order_shortfall;
  const text = same ? "Your count matches the factory's own, so nothing changes."
    : f.order_shortfall <= 0 ? `On your count ${b.factory_id} finishes every piece in time. No rescue is needed.`
      : change > 0 ? `Your count is lower than the factory's own: ${n(change)} more pieces short.`
        : change < 0 ? `Your count is higher than the factory's own: ${n(-change)} fewer pieces short.` : 'Your count differs, but the pieces short stay the same.';
  return (
    <Card title={`What your floor count changed at ${b.factory_id}`}>
      <table className="num">
        <thead><tr><th /><th className="r">Factory's own report</th><th className="r">Your floor count</th></tr></thead>
        <tbody>
          <tr><td>Pieces finished</td><td className="r">{n(b.factory_count)}</td><td className="r"><b>{n(b.floor_count)}</b></td></tr>
          <tr><td>Pieces short by the ship-by date</td><td className="r">{n(b.order_shortfall)}</td><td className="r"><b>{n(f.order_shortfall)}</b></td></tr>
          <tr><td>Expected loss if you do nothing</td><td className="r">{bdt(b.loss?.do_nothing.total_bdt)}</td><td className="r"><b>{bdt(f.loss?.do_nothing.total_bdt)}</b></td></tr>
          <tr><td>Best rescue you can decide alone</td><td className="r wrap">{best(b.loss, b.order_shortfall)}</td><td className="r wrap"><b>{best(f.loss, f.order_shortfall)}</b></td></tr>
        </tbody>
      </table>
      <div className="body note">{text} Everything on this page now uses your count.</div>
    </Card>
  );
}

// The cancellation risk is always beside its label "assumption", and the two add up on screen (the API's sum)
function Risk({c}: {c: S['LossChoice']}) {
  return <><div className="s">+ {bdt(c.risk_bdt)} cancellation risk (assumption)</div>
    <div className="total">Total with cancellation risk: {bdt(c.with_risk_bdt)}</div></>;
}

const SHORT: Record<string, string> = {move: 'Move the unstarted styles', surge: 'Overtime', accept_shortfall: 'Do nothing'};

// D52: the headline is the expected loss in taka: doing nothing against the rescues the exporter can decide alone. When
// two options cannot be told apart (or the cancellation risk changes the order), both are shown and no winner is named.
function LossHeadline({f, l}: {f: S['ForecastOut']; l: S['LossOut']}) {
  if (f.order_shortfall <= 0) {
    return <p className="num">Expected loss: <b>{bdt(l.do_nothing.total_bdt)}</b>, the normal level for this order (a few short pieces and
      rejects). No rescue is needed.</p>;
  }
  const named = l.own.filter((o) => l.best.includes(o.kind));
  const open = l.verdict === 'same' || l.verdict === 'depends';
  const shown = open ? l.own : named.length ? named : l.own.slice(0, 1);
  const lo = shown[0], hi = shown[shown.length - 1];
  return (
    <div className="grid3 losses">
      <div className="card"><div className="metric"><div className="k">If you do nothing: expected loss</div>
        <div className="v flag">{bdt(l.do_nothing.total_bdt)}</div>
        {l.normal_bdt !== null && <div className="s">About {bdt(l.normal_bdt)} is normal for this order even on target. The delay adds {bdt(l.delay_bdt)}.</div>}
        <Risk c={l.do_nothing} /></div></div>
      <div className="card"><div className="metric"><div className="k">{open ? 'Rescues you can decide alone' : 'Cheapest rescue you can decide alone'}</div>
        {shown.length === 0 ? <><div className="v">None today</div><div className="s">See why under Rescue options.</div></> : (
          <>
            <div className="v okt">{lo === hi ? bdt(lo.total_bdt) : <>{bdt(lo.total_bdt)}–{n(hi.total_bdt)}</>}</div>
            {shown.map((o) => <div key={o.kind}><div className="s">{SHORT[o.kind] ?? o.title}{lo !== hi && <>: {bdt(o.total_bdt)}</>}</div><Risk c={o} /></div>)}
            {l.verdict === 'same' && <div className="s"><b>{l.best.map((k) => SHORT[k]).join(' and ')} cost about the same</b> once that risk is included: your call.</div>}
            {l.verdict === 'depends' && <div className="s"><b>{SHORT[l.best[0]]} is lower without that risk, {SHORT[l.best[1]].toLowerCase()} with it</b>: your call.</div>}
          </>
        )}</div></div>
      <div className="card"><div className="metric"><div className="k">Ask the buyer for a new date</div>
        <div className="v">{l.buyer ? bdt(l.buyer.total_bdt) : '—'}</div>
        <div className="s"><b>Needs the buyer's agreement.</b> Any discount they ask for is not included.</div>
        {l.buyer && <Risk c={l.buyer} />}</div></div>
    </div>
  );
}

function Reports({order, u}: {order: S['OrderOut']; u: S['UpdatesOut']}) {
  const {role, floorRole} = useApp();
  const flagged = u.mismatches.filter((m) => m.flagged);
  return (
    <Card title="Today's reports">
      <table>
        <thead><tr><th>Reported by</th><th>Factory</th><th>What they said</th></tr></thead>
        <tbody>
          {u.updates.map((x) => (
            <tr key={x.factory_id + x.day}><td>The factory<div><Simulated tag={x.simulated} /></div></td><td>{x.factory_id}</td>
              <td><span className="quote">“{x.text}”</span><Source source={x.read_by} />
                {!x.usable && <div className="warnt">No verified piece count: ask the factory. Left out of the forecast.</div>}</td></tr>
          ))}
          {u.floor_reports.map((x) => (
            <tr key={'f' + x.factory_id + x.day + x.pieces_done + x.corrected}><td>Your floor representative{x.corrected && <div className="note">corrected later</div>}</td>
              <td>{x.factory_id}</td><td className={x.corrected ? 'note struck' : ''}>{x.text}</td></tr>
          ))}
        </tbody>
      </table>
      {flagged.map((m) => (
        <div key={m.factory_id + m.day} className="body note num"><span className="flag">Counts differ at {m.factory_id} by {pct(m.diff_pct)}</span>{' '}
          (factory {n(m.factory_count)}, floor {n(m.floor_count)}; flagged above {pct(u.mismatch_threshold)}, a placeholder).
          The forecast uses the floor representative's count.</div>
      ))}
      {role === floorRole ? <FloorForm order={order} u={u} />
        : u.floor_reports.length === 0 && <div className="body note">Switch to “{floorRole}” to post the day's count from inside a factory.</div>}
    </Card>
  );
}

function FloorForm({order, u}: {order: S['OrderOut']; u: S['UpdatesOut']}) {
  const open = [...u.floor_report_open, ...u.floor_report_correctable];
  const pick = open.find((f) => u.floor_script.some((s) => s.factory_id === f)) ?? open[0];
  const [chosen, setChosen] = useState<string | null>(null);
  const fid = chosen && open.includes(chosen) ? chosen : pick;
  if (!fid) return <div className="body note">Today's count can no longer be corrected: a rescue was chosen from it.</div>;
  const posted = u.floor_reports.filter((x) => x.factory_id === fid && x.day === order.day && !x.corrected)[0];
  return (
    <div className="body stack">
      <div><b>{posted ? `Correct today's count at ${fid}` : `Floor report for day ${order.day}`}</b> <span className="note">Typed by you; no AI reads it. {posted
        ? 'The earlier count stays on the timeline; everything is recalculated from the latest one.' : "Defaults are the demo's script."}</span></div>
      <FloorFields key={`${fid}-${posted?.pieces_done ?? 'new'}`} order={order} u={u} fid={fid} open={open} posted={posted} onPick={setChosen} />
    </div>
  );
}

const count = (s: string) => (s.trim() === '' ? null : Number(s));

function FloorFields({order, u, fid, open, posted, onPick}: {order: S['OrderOut']; u: S['UpdatesOut']; fid: string; open: string[]; posted?: S['FloorReport']; onPick: (f: string) => void}) {
  const d = posted ?? u.floor_script.find((s) => s.factory_id === fid);
  const str = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
  const note = !posted && d && 'note' in d ? d.note : '';
  const [v, setV] = useState({pieces: str(d?.pieces_done), present: str(d?.workers_present), planned: str(d?.workers_planned), note: note ?? ''});
  const act = useAction();
  // an empty box is a missing count, never a zero; the API checks the same things
  const pieces = count(v.pieces);
  const problem = pieces === null ? 'Enter the number of pieces you counted (0 if none are finished).'
    : pieces < 0 || (count(v.present) ?? 0) < 0 || (count(v.planned) ?? 0) < 0 ? 'A count cannot be negative.'
      : !Number.isInteger(pieces) ? 'Enter a whole number of pieces.' : null;
  return (
    <>
      <div className="form">
        <label>Factory<select value={fid} onChange={(e) => onPick(e.target.value)}>{open.map((f) => <option key={f}>{f}</option>)}</select></label>
        <label>Pieces counted<input type="number" min={0} value={v.pieces} onChange={(e) => setV({...v, pieces: e.target.value})} /></label>
        <label>Workers present<input type="number" min={0} value={v.present} onChange={(e) => setV({...v, present: e.target.value})} /></label>
        <label>Workers planned<input type="number" min={0} value={v.planned} onChange={(e) => setV({...v, planned: e.target.value})} /></label>
        <label style={{gridColumn: 'span 2'}}>What you saw<input value={v.note} onChange={(e) => setV({...v, note: e.target.value})} /></label>
      </div>
      <div className="row">
        <button className="primary" type="button" disabled={act.busy || problem !== null} onClick={() => act.run(() => api.floorReport(order.order_id, {
          factory_id: fid, pieces_done: pieces, workers_present: count(v.planned) ? count(v.present) : null, workers_planned: count(v.planned) || null, note: v.note}))}>
          {posted ? 'Post the corrected count' : 'Post floor report'}</button>
        {problem && <span className="warnt" role="alert">{problem}</span>}
        <ErrorLine error={act.error} />
      </div>
    </>
  );
}

function Brief({id}: {id: string}) {
  const w = useLoad(() => api.warning(id), [id]);
  return (
    <Card title="What it means" className="brief">
      <div className="body">
        <Loaded q={w} what="Explaining the forecast…">
          {(x) => {
            const e = x.explanation;
            if (!e) return <p>Every factory that sent an update is on track. No rescue needed.</p>;
            return e.kind === 'brief' ? (
              <><p className="decision">{bold(e.decision ?? '')}</p><ul>{e.bullets.map((b) => <li key={b}>{bold(b)}</li>)}</ul>
                <Source source={e.source} noNumbers /><div className="src">Level set by code from the pieces short and the days left: {e.level}. You choose what to do.</div></>
            ) : (
              <><p className="decision">{bold(e.headline ?? '')}</p><p>{bold(e.text ?? '')}</p>
                <Source source={e.source} /><div className="src">Level set by code: {e.level}. Every number comes from the engine.</div></>
            );
          }}
        </Loaded>
      </div>
    </Card>
  );
}

function Rescue({order, f}: {order: S['OrderOut']; f: S['ForecastOut']}) {
  const id = order.order_id;
  const {role, exporterRoles} = useApp();
  const rescue = useLoad(() => api.rescue(id), [id]);
  const [pick, setPick] = useState<string | null>(null);
  const act = useAction();
  const can = exporterRoles.includes(role);
  return (
    <Loaded q={rescue} what="Scoring the rescue options…">
      {(r) => {
        const chosen = r.options.find((o) => o.kind === r.chosen) ?? null;
        // no option is preselected when the numbers name no winner (D52)
        const open = f.loss?.verdict === 'same' || f.loss?.verdict === 'depends';
        const sel = pick ?? (open ? null : f.loss?.best[0] ?? r.options.find((o) => o.allowed)?.kind ?? null);
        const canMove = r.options.some((o) => o.kind === 'move' && o.allowed);
        const moveApproved = chosen?.kind === 'move' && (chosen.plan_status === 'approved' || chosen.plan_status === 'superseded');
        const needsMessages = chosen && (chosen.kind === 'surge' || moveApproved);
        return (
          <>
            {!r.needed && <Banner kind="ok">No shortfall projected, so nothing to rescue.</Banner>}
            {r.needed && (
              <Card title="Rescue options">
                <table>
                  <thead><tr><th aria-label="Choose" /><th>Option</th><th className="r hide-xs">Extra cash</th>
                    <th className="r hide-sm">Short pieces</th><th className="r">Expected loss</th><th className="r hide-xs">Cancellation risk (assumption)</th>
                    <th className="r hide-sm">Every factory ships on its date</th></tr></thead>
                  <tbody>{r.options.map((o) => (
                    <tr key={o.kind} className={!o.allowed ? 'disabled' : (chosen ? chosen.kind : sel) === o.kind ? 'sel' : ''}>
                      <td><input type="radio" name="rescue" aria-label={o.title} disabled={!o.allowed || !!chosen}
                                 checked={(chosen ? chosen.kind : sel) === o.kind} onChange={() => setPick(o.kind)} /></td>
                      <td>{o.title}{o.kind === 'accept_shortfall' && ' (do nothing)'}{o.needs_buyer && <> <span className="badge">needs the buyer's agreement</span></>}
                        <div className="note">{o.note}</div></td>
                      <td className="r hide-xs">{o.allowed ? bdt(o.cash_cost_bdt) : '—'}</td>
                      <td className="r hide-sm">{bdt(o.short_cost_bdt)}</td><td className="r"><b>{bdt(o.total_cost_bdt)}</b></td>
                      <td className="r hide-xs">{bdt(o.cancel_risk_bdt)}</td><td className="r hide-sm">{pct(o.chance, 1)}</td></tr>
                  ))}</tbody>
                </table>
                {r.cancel_loss_bdt && <div className="body note num">Expected loss = extra cash + short pieces and rejects, if the order ships. The cancellation risk
                  is an assumption: {bdt(r.cancel_loss_bdt)} per cancelled order. The last column counts dates only, never the pieces short.</div>}
                <div className="actions">
                  {!chosen && <button className="primary" type="button" disabled={act.busy || !can || !sel}
                                      onClick={() => act.run(() => api.chooseRescue(id, sel!))}>Choose this rescue</button>}
                  {chosen && <span className="okt">Chosen: {chosen.title}</span>}
                  {chosen?.kind === 'move' && !moveApproved && (
                    <>
                      <button className="primary" type="button" disabled={act.busy || !can}
                              onClick={() => act.run(() => api.decide(id, {step: 'rescue', decision: 'approved'}))}>Approve the move plan</button>
                      <button className="secondary" type="button" disabled={act.busy || !can}
                              onClick={() => act.run(() => api.decide(id, {step: 'rescue', decision: 'rejected'}))}>Reject</button>
                    </>
                  )}
                  {!chosen && order.day < 14 && <button className="secondary" type="button" disabled={act.busy || !can}
                                                       onClick={() => act.run(() => api.advance(id, 'update2'))}>Wait: day 14, more updates arrive</button>}
                  {!can && <span className="note">Switch to an exporter role (production manager) to choose.</span>}
                  <span className="note">Nothing is sent until you approve the messages.</span>
                  <ErrorLine error={act.error} />
                </div>
              </Card>
            )}
            {needsMessages && <Messages order={order} />}
            {(!r.needed || (chosen && !needsMessages && chosen.kind !== 'move')) && <ToQc order={order} />}
            {f.last_rescue_by && canMove && <div className="note">The factory that could still take a style today: {f.last_rescue_by}.</div>}
          </>
        );
      }}
    </Loaded>
  );
}

function Messages({order}: {order: S['OrderOut']}) {
  const id = order.order_id;
  const {role, exporterRoles} = useApp();
  const m = useLoad(() => api.rescueMessages(id), [id]);
  const act = useAction();
  return (
    <Loaded q={m} what="Drafting the messages…">
      {(x) => {
        const allSent = x.messages.length > 0 && x.messages.every((y) => y.sent);
        return (
          <>
            <Card title="Messages to approve">
              <table>
                <thead><tr><th>To</th><th className="hide-xs">Styles</th><th className="r">Extra pieces</th><th>Message</th><th>Status</th></tr></thead>
                <tbody>{x.messages.map((y) => (
                  <tr key={y.factory_id + y.kind}><td>{y.factory_id}</td><td className="hide-xs">{y.styles.join(', ')}</td><td className="r">{n(y.extra_pcs)}</td>
                    <td className="note">{y.text}<Source source={y.source} /></td><td>{y.sent ? 'sent' : 'draft'}</td></tr>
                ))}</tbody>
              </table>
              <div className="actions">
                {!allSent && <button className="primary" type="button" disabled={act.busy || !exporterRoles.includes(role)}
                                     onClick={() => act.run(() => api.sendRescue(id))}>Approve and send</button>}
                {allSent && <span className="okt">Sent in the app</span>}
                <ErrorLine error={act.error} />
              </div>
            </Card>
            {x.replies.length > 0 && (
              <Card title="Their answers">
                <table><tbody>{x.replies.map((y) => (
                  <tr key={y.factory_id}><td>{y.factory_id}<div><Simulated tag={y.simulated} /></div></td><td className="quote">“{y.text}”<Source source={y.read_by} /></td>
                    <td>{y.decision === 'accept' ? <span className="okt">Accepts</span> : y.decision ? <span className="warnt">{y.decision}: re-plan before relying on it</span> : 'read by hand'}</td></tr>
                ))}</tbody></table>
              </Card>
            )}
            {allSent && <ToQc order={order} />}
          </>
        );
      }}
    </Loaded>
  );
}

function ToQc({order}: {order: S['OrderOut']}) {
  const {role, exporterRoles} = useApp();
  const act = useAction();
  return (
    <Card>
      <div className="actions">
        <button className="primary" type="button" disabled={act.busy || !exporterRoles.includes(role)}
                onClick={() => act.run(() => api.advance(order.order_id, 'qc'))}>Next: day 26, the goods arrive for inspection</button>
        <ErrorLine error={act.error} />
      </div>
    </Card>
  );
}

// D45: the factory names fabric as the cause; the code sets its words beside the challans and the planned handover.
// "Our side (exporter)" is suggested only when a challan shows the fabric late; a person still decides.
function FabricCheck({f}: {f: S['FabricCheck']}) {
  const date = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'});
  return (
    <div className={f.late ? 'msg attention' : 'msg'}>
      <b>Fabric: the factory's words against the challans</b>
      <div className="finding-sides">
        <div><div className="note">The factory says</div><span className="quote">“{f.stated_quote}”</span>
          <div className="note" style={{marginTop: 6}}>Planned handover: day {f.needed_day}, {date(f.needed_date)}</div>
          <div className="note">Source: {f.needed_source}</div></div>
        <div><div className="note">Challans recorded for this factory</div>
          {f.challans.length === 0 ? <div>none</div> : f.challans.map((c, i) => (
            <div key={i}>{c.challan_no ?? 'no number'}: received day {c.day}, {date(c.received_date)}
              {c.date_as_written ? <> · as written <span className="quote">“{c.date_as_written}”</span></> : <span className="note"> · {c.source}</span>}
              <span className="note"> · {c.kg.toLocaleString('en-US', {maximumFractionDigits: 1})} kg</span></div>
          ))}</div>
      </div>
      <div className={f.late ? 'warnt' : 'note'}>{f.summary}</div>
    </div>
  );
}

function Attribution({id}: {id: string}) {
  const {role, exporterRoles} = useApp();
  const a = useLoad(() => api.attribution(id), [id]);
  const [cat, setCat] = useState<Record<string, string>>({});
  const act = useAction();
  if (a.data && a.data.delays.length === 0) return null;
  return (
    <Loaded q={a} what="Suggesting a cause…">
      {(x) => (
        <Card title="Why is it late? (for the factory's record)">
          <div className="body stack">
            <p className="note">The AI suggests a cause and quotes the factory's own words. It may say “an outside event” only
              when a recorded news item covers the factory's district; otherwise at most “unclear”. A power cut starts as “unclear”. A person decides, and
              the factory can dispute. A delay counts against on-time whatever its cause.</p>
            {x.delays.map((d) => (
              <div key={d.delay_id} className="stack">
                <div><b>{d.factory_id}</b> reports {d.delay_days} {d.delay_days === 1 ? 'day' : 'days'} late{d.cause_quote ? <>, in its words: <span className="quote">“{d.cause_quote}”</span></> : ', with no reason given'}.</div>
                {d.suggested_label && <Banner>Suggested: <b>{d.suggested_label}</b>.{d.explanation ? ` ${d.explanation}` : ''}</Banner>}
                {d.fabric && <FabricCheck f={d.fabric} />}
                {d.notes.map((n) => <div key={n} className="note">{n}</div>)}
                <Source source={d.source} />
                {d.decided ? <div className="okt">Recorded: {d.decided_label} (decided by the {d.decided_by?.toLowerCase()}){d.disputed && <span className="flag"> · the factory disputes this</span>}</div>
                  : exporterRoles.includes(role) && (
                    <div className="row">
                      <select aria-label={`Cause for ${d.factory_id}`} value={cat[d.delay_id] ?? d.suggested ?? 'unclear'}
                              onChange={(e) => setCat({...cat, [d.delay_id]: e.target.value})}>
                        {Object.entries(x.categories).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                      <button className="secondary" type="button" disabled={act.busy}
                              onClick={() => act.run(() => api.decideCause(id, {delay_id: d.delay_id, category: cat[d.delay_id] ?? d.suggested ?? 'unclear'}))}>Record the cause</button>
                      <ErrorLine error={act.error} />
                    </div>
                  )}
              </div>
            ))}
          </div>
        </Card>
      )}
    </Loaded>
  );
}

// D43: a page of the factory's own production register, read from a photo (or typed) and confirmed field by field,
// becomes that factory's daily update. Exporter roles and the floor representative.
function RegisterPhoto({order}: {order: S['OrderOut']}) {
  const {role, exporterRoles, floorRole} = useApp();
  const split = useLoad(() => api.split(order.order_id), [order.order_id]);
  const meta = useLoad(() => api.meta());
  const [open, setOpen] = useState(false);
  if (!exporterRoles.includes(role) && role !== floorRole) return null;
  const factories = (split.data?.lines ?? []).map((l) => l.factory_id);
  return (
    <Card title="A page of the factory's register">
      <div className="body stack">
        {!open ? (
          <div className="row"><span className="note">Has the factory shown you its production register? Read the page from a
            photo, or type it; you confirm every value before it becomes the factory's update.</span>
            <button className="secondary" type="button" onClick={() => setOpen(true)}>Add a register page</button></div>
        ) : <PhotoReader orderId={order.order_id} kind="register" factories={factories} defaultFactory={factories[1] ?? factories[0]}
                         readingEnabled={!!meta.data?.photo_reading} />}
      </div>
    </Card>
  );
}
