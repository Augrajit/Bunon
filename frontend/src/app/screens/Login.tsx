// Login: one click into the demo as the exporter or as a factory. Nothing typed is checked or stored; the session is
// a random id the API creates. (The login photo waits for its source to be confirmed: FRONTEND_PLAN §0.)
import {useState} from 'react';
import {Banner, ErrorLine, Logo} from '../ui';

export function Login({onEnter}: {onEnter: (side: 'exporter' | 'factory') => Promise<void>}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (side: 'exporter' | 'factory') => {
    setBusy(true);
    setError(null);
    try {
      await onEnter(side);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <div className="login">
      <div className="card">
        <div className="body stack">
          <Logo />
          <h1 className="head">Subcontracting you can trust</h1>
          <p className="lead">Plan which factories to ask, follow every order day by day, rescue it in time, and keep a
            record both sides can verify.</p>
          <Banner>A demo with one fictional programme: 10 styles, 16,800 pieces. Factories are real but pseudonymous;
            their capacity, prices and history are synthetic, and their messages are simulated.</Banner>
          <div className="row">
            <button className="primary" type="button" disabled={busy} onClick={() => go('exporter')}>Enter as the exporter</button>
            <button className="secondary" type="button" disabled={busy} onClick={() => go('factory')}>Enter as a factory</button>
          </div>
          <ErrorLine error={error} />
        </div>
      </div>
    </div>
  );
}
