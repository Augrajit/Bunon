// "Ask Bunon": the real analyst (a tool loop over the engine, at most six calls). The AI writes words only; every
// number comes from a tool result. A question runs as a background job (D41): its steps are shown as they run, a
// question answered before (the three examples always are) comes back at once, and after the time limit the visitor
// is told plainly that this server is too slow for it. The three examples are fixed questions, not AI output.
import {useEffect, useRef, useState} from 'react';
import {MessageSquare, X} from 'lucide-react';
import {api, type S} from '../api';
import {Card, ErrorLine, Markdown, pct, place, Source} from '../ui';

const EXAMPLES = [
  'If the Ashulia stoppage turns severe, what happens to our plan, and what should we do?',
  'Should we stop using F2184 and keep any district under 50%? Compare that with the current plan.',
  'If a nationwide hartal lasts 2 days, can any plan still reach our target?',
];
export const chatTiming = {POLL_MS: 1000};

const STEP_LABEL: Record<string, string> = {
  plans: 'Finishing the plan comparison', thinking: 'The AI reads the results', run_simulation: 'Simulating a disruption',
  solve_plan: 'Solving a new plan', compare_plans: 'Comparing plans',
};

// Each tool's inputs in words, exactly as the AI sent them (a call id such as c1 is the plan from that step)
const INPUT: Record<string, string> = {
  area: 'Area', shock_area: 'Area', severity: 'Severity', shock_severity: 'Severity', duration_days: 'Days', shock_duration_days: 'Days',
  max_district_share: 'Most in one district', max_factories: 'Most factories', unproven_cap: 'Most with unproven factories', exclude_factories: 'Leave out', first: 'First plan', second: 'Second plan',
};
function inputText(k: string, v: unknown): string {
  if (Array.isArray(v)) return v.map((x) => inputText(k, x)).join(', ');
  if (typeof v === 'number') return k.endsWith('_share') || k.endsWith('_cap') ? pct(v, Math.round(v * 1000) % 10 === 0 ? 0 : 1) : String(v);
  if (typeof v !== 'string') return JSON.stringify(v);
  if (k === 'first' || k === 'second') return v === 'current' ? 'the current plan' : v.replace(/^c(\d+)$/, 'the plan from step $1');
  return k.endsWith('area') ? (v === 'national' ? 'the whole country' : place(v)) : v;
}

// D53: what the agent did, open by default and large enough for a projector
function AgentSteps({calls}: {calls: S['ToolCall'][]}) {
  return (
    <details className="agent" open>
      <summary>What the agent did: {calls.length} engine {calls.length === 1 ? 'call' : 'calls'}</summary>
      <ol>
        {calls.map((c, i) => (
          <li key={i}>
            <div><b>{STEP_LABEL[c.name] ?? c.name}</b> <code>{c.name}</code>{!c.ok && <span className="flag"> failed</span>}</div>
            <dl>{Object.entries(c.args).map(([k, v]) => <div key={k}><dt>{INPUT[k] ?? k.replace(/_/g, ' ')}</dt><dd>{inputText(k, v)}</dd></div>)}</dl>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Steps({job}: {job: S['AskJobOut']}) {
  return (
    <ol className="steplist">
      {job.steps.map((s, i) => (
        <li key={i} className={!s.done && i === job.steps.length - 1 ? 'now' : ''}>
          {STEP_LABEL[s.name] ?? s.name}
          {s.kind === 'tool' && Object.keys(s.args).length > 0 && <span className="note"> ({Object.entries(s.args).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ')})</span>}
          {s.done ? (s.ok ? ' · done' : ' · failed') : ' …'}
        </li>
      ))}
    </ol>
  );
}

function Answer({job}: {job: S['AskJobOut']}) {
  const a = job.answer;
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { top.current?.scrollIntoView?.({block: 'start'}); }, [job.status]);   // a new answer comes into view
  return (
    <div className="stack answer" ref={top}>
      <b>{job.question}</b>
      {(job.status === 'running' || job.status === 'timeout') && <Steps job={job} />}
      {job.status === 'running' && <div className="note" role="status"><span className="spinner" aria-hidden />Working… {Math.round(job.elapsed_s)} s of at most {Math.round(job.limit_s)} s</div>}
      {job.message && <div className={job.status === 'error' ? 'flag' : 'warnt'} role="alert">{job.message}</div>}
      {a && (a.source === 'unavailable'
        ? <p className="note">AI unavailable for this question (not in the cache, or the AI's daily limit is used up). Try an example.</p>
        : <>{a.calls.length > 0 && <AgentSteps calls={a.calls} />}
          <Markdown text={a.answer_markdown} /><Source source={a.source} /></>)}
    </div>
  );
}

export function Chat({orderId}: {orderId: string}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<S['AskJobOut'][]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = jobs.some((j) => j.status === 'running');

  // Follow the running question until it is done, failed, or past its time limit.
  useEffect(() => {
    const running = jobs.find((j) => j.status === 'running');
    if (!running) return;
    timer.current = setTimeout(async () => {
      try {
        const j = await api.askStatus(orderId, running.job_id);
        setJobs((xs) => xs.map((x) => (x.job_id === j.job_id ? j : x)));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setJobs((xs) => xs.map((x) => (x.job_id === running.job_id ? {...x, status: 'error', message: 'Lost track of this question. Ask again.'} : x)));
      }
    }, chatTiming.POLL_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [jobs, orderId]);

  const ask = async (question: string) => {
    setError(null);
    try {
      const j = await api.ask(orderId, question);
      setJobs((xs) => [...xs, j]);
      setQ('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="chat">
      {open && (
        <Card title={<span className="row" style={{justifyContent: 'space-between'}}>Ask Bunon
          <button className="secondary" type="button" aria-label="Close" onClick={() => setOpen(false)}><X aria-hidden size={16} /></button></span>} className="panel">
          <div className="body stack">
            {jobs.map((j) => <Answer key={j.job_id} job={j} />)}
            <div className="note">Examples (fixed questions, not AI output; they answer at once):</div>
            {EXAMPLES.map((e) => <button key={e} className="secondary" type="button" disabled={busy} onClick={() => ask(e)} style={{textAlign: 'left'}}>{e}</button>)}
            <textarea aria-label="Your question" style={{minHeight: 70}} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask a what-if about this order" />
            <div className="row"><button className="primary" type="button" disabled={busy || q.trim().length < 3} onClick={() => ask(q)}>Ask</button><ErrorLine error={error} /></div>
            <div className="note">A new question runs the engine on this server; on the free host that can take minutes.</div>
          </div>
        </Card>
      )}
      <button className="primary" aria-expanded={open} type="button" onClick={() => setOpen(!open)}><MessageSquare aria-hidden size={16} style={{verticalAlign: -3, marginRight: 8}} />Ask Bunon</button>
    </div>
  );
}
