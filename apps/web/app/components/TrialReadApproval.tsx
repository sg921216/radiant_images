import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';

type Scope = { runId: string; candidateId: string; probeClient: string; apiVersion: string };
export function TrialReadApproval({ runId }: { runId: string }) {
  const [scope, setScope] = useState<Scope | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const endpoint = '/admin/trial-read/' + encodeURIComponent(runId);
  useEffect(() => {
    const abort = new AbortController();
    apiRequest<Scope>(endpoint, { auth: true, signal: abort.signal })
      .then((result) => {
        if (!abort.signal.aborted) setScope(result);
      })
      .catch(() => {
        if (!abort.signal.aborted) setMessage('The registered inquiry trial could not be loaded.');
      });
    return () => abort.abort();
  }, [endpoint]);
  async function approve() {
    if (!scope || busy) return;
    setBusy(true);
    try {
      const result = await apiRequest<{ expiresAt: string }>(endpoint, {
        method: 'POST',
        auth: true,
        body: scope,
      });
      setMessage(
        'Approved until ' +
          new Date(result.expiresAt).toLocaleTimeString() +
          '. Signing out ends this approval.',
      );
    } catch {
      setMessage('Approval could not be saved. Reload and review the trial.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section aria-labelledby="trial-read-heading">
      <h2 id="trial-read-heading">Inquiry trial authorization</h2>
      {scope && (
        <>
          <p>
            Allow the trial controller to read whether sharing is on or off for one synthetic
            client. Access ends after one hour or when you sign out.
          </p>
          <dl>
            <dt>Trial run</dt>
            <dd>{scope.runId}</dd>
            <dt>Candidate</dt>
            <dd>{scope.candidateId}</dd>
            <dt>Client</dt>
            <dd>{scope.probeClient}</dd>
          </dl>
          <button type="button" disabled={busy} onClick={() => void approve()}>
            Approve read-only access
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
