// Plans (D47, demo only): proposed prices for exporters (factories use Bunon free). "Start free trial" records the
// plan on this workspace for the demo. No payment is taken and no card details are ever asked for or shown.
import {api} from '../api';
import {Banner, Card, ErrorLine, Loaded, n, useAction, useApp, useLoad} from '../ui';

export function Pricing() {
  const {account, workspace, reloadMe} = useApp();
  const plans = useLoad(() => api.plans());
  const act = useAction();
  const mayStart = !account || account.kind === 'exporter';
  const until = workspace?.trial_until ? new Date(workspace.trial_until).toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric'}) : null;
  return (
    <main className="content">
      <section>
        <h1 className="head">Plans <span className="status">Demo, no payment taken</span></h1>
        <p className="lead">Exporters pay for Bunon; factories use it free. The prices below are proposed, for
          discussion. Starting a trial here only marks the plan in this demo: no card, no payment, nothing billed.</p>
      </section>
      <Loaded q={plans} what="Loading the plans…">
        {(p) => (
          <>
            {workspace?.plan_id && <Banner kind="ok">Trial active: <b>{p.plans.find((x) => x.plan_id === workspace.plan_id)?.name}</b>
              {until && <> until {until}</>} (demo, no payment taken).</Banner>}
            <div className="grid3">
              {p.plans.map((pl) => (
                <Card key={pl.plan_id} title={pl.name}>
                  <div className="body stack">
                    <div><span className="metric"><span className="v">৳{n(pl.price_bdt_month)}</span></span> <span className="note">a month, proposed</span></div>
                    <div className="note">For {pl.audience}.</div>
                    <ul className="steplist">{pl.features.map((f) => <li key={f}>{f}</li>)}</ul>
                  </div>
                  <div className="actions">
                    {workspace?.plan_id === pl.plan_id
                      ? <span className="okt">Your trial plan</span>
                      : <button className={pl.plan_id === 'growth' ? 'primary' : 'secondary'} type="button" disabled={act.busy || !mayStart}
                                onClick={() => act.run(async () => { await api.startTrial(pl.plan_id); reloadMe?.(); })}>
                          Start {p.trial_days}-day free trial</button>}
                  </div>
                </Card>
              ))}
            </div>
            <p className="note">{p.note}</p>
            {!mayStart && <p className="note">Plans are for exporter accounts.</p>}
            <ErrorLine error={act.error} />
          </>
        )}
      </Loaded>
    </main>
  );
}
