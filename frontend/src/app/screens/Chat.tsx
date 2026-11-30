// "Ask Bunon": the real analyst (a tool loop over the engine, at most six calls, each shown). The AI writes words only;
// every number comes from a tool result. The three example questions are fixed examples, not AI output.
import {useState} from 'react';
import {MessageSquare, X} from 'lucide-react';
import {api, type S} from '../api';
import {Card, ErrorLine, Loading, Markdown, Source} from '../ui';

const EXAMPLES = [
  'If the Ashulia stoppage turns severe, what happens to our plan, and what should we do?',
  'Should we stop using F2184 and keep any district under 50%? Compare that with the current plan.',
  'If a nationwide hartal lasts 2 days, can any plan still reach our target?',
];

export function Chat({orderId}: {orderId: string}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<{q: string; a: S['AskOut']}[]>([]);
  const ask = async (question: string) => {
    setBusy(true);
    setError(null);
    try {
      const a = await api.ask(orderId, question);
      setAnswers((x) => [...x, {q: question, a}]);
      setQ('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="chat">
      {open && (
        <Card title={<span className="row" style={{justifyContent: 'space-between'}}>Ask Bunon
          <button className="secondary" type="button" aria-label="Close" onClick={() => setOpen(false)}><X aria-hidden size={16} /></button></span>} className="panel">
          <div className="body stack">
            {answers.map(({q: qq, a}, i) => (
              <div key={i} className="stack">
                <b>{qq}</b>
                {a.source === 'unavailable' ? <p className="note">AI unavailable for this question on the public demo (answers replay from a cache). Try an example.</p>
                  : <Markdown text={a.answer_markdown} />}
                <Source source={a.source === 'unavailable' ? null : a.source} />
                {a.calls.length > 0 && <details><summary className="note">{a.calls.length} engine call(s)</summary>
                  <ul className="note">{a.calls.map((c, j) => <li key={j}>{c.name}({Object.entries(c.args).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}){c.ok ? '' : ` failed: ${c.error}`}</li>)}</ul></details>}
              </div>
            ))}
            {busy && <Loading what="Running the engine…" />}
            <div className="note">Examples (fixed questions, not AI output):</div>
            {EXAMPLES.map((e) => <button key={e} className="secondary" type="button" disabled={busy} onClick={() => ask(e)} style={{textAlign: 'left'}}>{e}</button>)}
            <textarea aria-label="Your question" style={{minHeight: 70}} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask a what-if about this order" />
            <div className="row"><button className="primary" type="button" disabled={busy || q.trim().length < 3} onClick={() => ask(q)}>Ask</button><ErrorLine error={error} /></div>
          </div>
        </Card>
      )}
      {!open && <button className="primary" type="button" onClick={() => setOpen(true)}><MessageSquare aria-hidden size={16} style={{verticalAlign: -3, marginRight: 8}} />Ask Bunon</button>}
    </div>
  );
}
