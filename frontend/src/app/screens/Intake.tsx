// Step 1, intake: the buyer's email is read by the AI under the quote rule (every value must be quoted from the email
// and checked by code); the attached styles come from the delivery orders, read in code. A person confirms.
import {useEffect} from 'react';
import {api, type S} from '../api';
import {Banner, Card, ErrorLine, forgetKept, Loaded, Source, useAction, useApp, useKept, useLoad} from '../ui';
import {DeliveryOrders} from './DeliveryOrders';

const LABELS: Record<string, string> = {
  total_qty: 'Order quantity', deadline: 'Deadline', delivery_terms: 'Delivery terms', fabric: 'Fabric', gsm: 'GSM',
  quality_aql: 'AQL', fob_usd_per_piece: 'FOB (USD per piece)', late_penalty_pct_per_week: 'Late penalty (% of FOB per week)',
  penalty_text: 'Penalty clause', compliance_required: 'Compliance',
};

export function Intake({onConfirmed}: {onConfirmed: (o: S['OrderOut']) => void}) {
  const {role, exporterRoles} = useApp();
  const email = useLoad(() => api.demoEmail());
  const programme = useLoad(() => api.programme());
  const meta = useLoad(() => api.meta());
  const [docStyles, setDocStyles] = useKept<S['StyleIn'][] | null>('intake.styles', null);
  const [text, setText] = useKept('intake.text', '');
  const [intake, setIntake] = useKept<S['IntakeOut'] | null>('intake.read', null);
  const [form, setForm] = useKept<Record<string, string>>('intake.form', {});
  const read = useAction();
  const confirm = useAction();

  useEffect(() => { if (email.data && !text) setText(email.data.text); }, [email.data, text]);

  const readEmail = () => read.run(async () => {
    const out = await api.parseIntake(text);
    setIntake(out);
    const p = out.prefill;
    setForm({total_qty: String(p.total_qty ?? ''), own: String(out.own_capacity_default), deadline: String(p.deadline ?? ''),
             fob: String(p.fob_usd_per_piece ?? ''), penalty: String(p.late_penalty_pct_per_week ?? ''), aql: String(p.quality_aql ?? '')});
  });
  const num = (k: string) => (form[k] ? Number(form[k]) : null);
  const canConfirm = exporterRoles.includes(role);

  return (
    <>
      <section>
        <h1 className="head">A new order from the buyer</h1>
        <p className="lead">Paste the buyer's email. The AI reads it into order terms; every value must come with a
          word-for-word quote from the email, and anything that fails the check is left for you.</p>
      </section>
      <Card title="Buyer email (fictional)">
        <div className="body stack">
          <textarea aria-label="Buyer email" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row">
            <button className="primary" type="button" disabled={read.busy || !text.trim()} onClick={readEmail}>Read the email</button>
            <ErrorLine error={read.error} />
          </div>
        </div>
      </Card>

      {intake && (
        <Card title="What the email says">
          <table>
            <thead><tr><th>Field</th><th>Value</th><th className="hide-sm">Quote from the email</th><th>Check</th></tr></thead>
            <tbody>
              {intake.fields.map((f) => (
                <tr key={f.name}>
                  <td>{LABELS[f.name] ?? f.name}</td><td>{f.value ?? '—'}</td>
                  <td className="hide-sm quote">{f.quote ? `“${f.quote}”` : ''}</td>
                  <td>{f.status === 'ok' ? <span className="okt">Found</span> : f.status === 'missing' ? 'Not stated'
                    : <span className="flag" title={f.note}>Check failed</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="body"><Source source={intake.source} />{intake.issues.map((i) => <Banner key={i} kind="warn">{i}</Banner>)}</div>
        </Card>
      )}

      <DeliveryOrders readingEnabled={!!meta.data?.doc_upload_reading} canConfirm={canConfirm} onStyles={setDocStyles} />

      {intake && docStyles && (
        <Card title={`Styles from the delivery orders you read: ${docStyles.length} styles, ${docStyles.reduce((a, s) => a + s.qty, 0).toLocaleString('en-US')} pieces`}>
          <table>
            <thead><tr><th>Style</th><th>Item</th><th className="r">Pieces</th><th className="hide-sm">Size ranges</th></tr></thead>
            <tbody>{docStyles.map((s) => (
              <tr key={s.style_id}><td>{s.style_id}</td><td>{s.item}</td><td className="r">{s.qty.toLocaleString('en-US')}</td>
                <td className="hide-sm">{[...new Set((s.rows ?? []).map((r) => r.range))].join(', ')}</td></tr>
            ))}</tbody>
          </table>
          <div className="body note">Read by the AI under the quote rule and confirmed by you. Each style goes whole to one factory.
            The engine keeps its own fabric rate per size range; the rates read here are checked, not used for planning.</div>
        </Card>
      )}

      {intake && !docStyles && (
        <Loaded q={programme} what="Loading the attached delivery orders…">
          {(p) => (
            <Card title={`Attached delivery orders: ${p.styles.length} styles, ${p.pieces.toLocaleString('en-US')} pieces`}>
              <table>
                <thead><tr><th>Style</th><th>Item</th><th className="r">Pieces</th><th className="hide-sm">Size ranges</th><th className="hide-sm">Colours</th></tr></thead>
                <tbody>{p.styles.map((s) => (
                  <tr key={s.style_id}><td>{s.style_id}</td><td>{s.item}</td><td className="r">{s.qty.toLocaleString('en-US')}</td>
                    <td className="hide-sm">{s.ranges.join(', ')}</td><td className="hide-sm">{s.colours.join(', ')}</td></tr>
                ))}</tbody>
              </table>
              <div className="body note">Read in code from the anonymised delivery orders (no AI). Each style goes whole to one factory.</div>
            </Card>
          )}
        </Loaded>
      )}

      {intake && (
        <Card title="Check and confirm the order">
          <div className="body stack">
            <div className="form">
              {([['total_qty', 'Order quantity (pieces)', 'number'], ['own', 'Your own capacity in the window (pieces)', 'number'],
                 ['deadline', 'Deadline (fixed)', 'date'], ['fob', 'FOB (USD per piece)', 'number'],
                 ['penalty', 'Late penalty (% of FOB per week)', 'number'], ['aql', 'AQL', 'number']] as const).map(([k, label, type]) => (
                <label key={k}>{label}
                  <input type={type} value={form[k] ?? ''} onChange={(e) => setForm({...form, [k]: e.target.value})} step="any" />
                </label>
              ))}
            </div>
            <p className="note">Blank fields were not verified in the email. Your own capacity is typed by you, never read from the email.</p>
          </div>
          <div className="actions">
            <button className="primary" type="button" disabled={confirm.busy || !canConfirm || !form.total_qty || !form.deadline}
                    onClick={() => confirm.run(async () => {
                      const o = await api.confirm({email: text, total_qty: num('total_qty')!, own_capacity_qty: num('own') ?? 0,
                        deadline: form.deadline, fob_usd_per_piece: num('fob'), late_penalty_pct_per_week: num('penalty'),
                        quality_aql: num('aql'), styles: docStyles});
                      forgetKept();
                      onConfirmed(o);
                    })}>Confirm order</button>
            {!canConfirm && <span className="note">Switch to an exporter role to confirm.</span>}
            <ErrorLine error={confirm.error} />
          </div>
        </Card>
      )}
    </>
  );
}
