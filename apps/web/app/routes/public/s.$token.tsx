import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { flushSync } from 'react-dom';
import { sessionViewSchema, verificationResultSchema, type ClientSummary } from '@radiant/shared';
import { APIError } from '../../lib/api';
import {
  displayClock,
  readAccess,
  retireGrant,
  sessionCall,
  sessionKey,
} from '../../lib/clientSession';

function SessionPage({ token }: { token: string }) {
  const [state, setState] = useState<'pending' | 'required' | 'unavailable' | 'error' | 'verified'>(
    'pending',
  );
  const [summary, setSummary] = useState<ClientSummary | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const key = useRef('');
  const version = useRef(0);
  const [refresh, setRefresh] = useState(0);
  const [wait, setWait] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const cancelClock = useRef<() => void>(() => {});
  useEffect(() => {
    if (!retryAt) return;
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((retryAt - performance.now()) / 1000));
      setWait(seconds);
      if (!seconds) setRetryAt(0);
    };
    tick();
    const timer = setInterval(tick, 200);
    return () => clearInterval(timer);
  }, [retryAt]);
  async function load(op: 'view' | 'verify') {
    const current = ++version.current;
    cancelClock.current();
    setSummary(null);
    setBusy(true);
    setNotice('');
    if (op === 'view') setState('pending');
    try {
      const name = key.current || (await sessionKey(token));
      if (current !== version.current) return;
      key.current = name;
      const prior = readAccess(name);
      const body: Record<string, string> = { token };
      if (op === 'verify') body.code = code;
      else if (prior.rememberedAccess) body.rememberedAccess = prior.rememberedAccess;
      const remaining = displayClock();
      const raw = await sessionCall(op, body);
      const value =
        op === 'verify' ? verificationResultSchema.parse(raw) : sessionViewSchema.parse(raw);
      const issued =
        'rememberedAccess' in value && typeof value.rememberedAccess === 'string'
          ? value.rememberedAccess
          : undefined;
      let discard = false;
      await navigator.locks.request(name, () => {
        const stored = readAccess(name);
        if (
          current !== version.current ||
          document.visibilityState === 'hidden' ||
          stored.generation !== prior.generation ||
          (op === 'view' && stored.rememberedAccess !== prior.rememberedAccess)
        ) {
          discard = true;
          return;
        }
        if (value.status === 'verification_required') {
          setState('required');
          return;
        }
        if (!issued && !prior.rememberedAccess) {
          setState('required');
          return;
        }
        const budget = Date.parse(value.expiresAt) - Date.parse(value.serverNow);
        if (
          budget > 30 * 86400000 ||
          (!issued && prior.expiresAt && value.expiresAt !== prior.expiresAt)
        )
          throw new Error('Invalid grant deadline');
        let frame = 0,
          timer = 0,
          interval = 0;
        function stop() {
          cancelAnimationFrame(frame);
          clearTimeout(timer);
          clearInterval(interval);
        }
        function check() {
          if (current !== version.current) return false;
          const left = remaining(budget);
          if (left > 0) {
            clearTimeout(timer);
            timer = window.setTimeout(check, Math.min(left, 2147483647));
            return true;
          }
          stop();
          setSummary(null);
          setCode('');
          setState(Number.isFinite(left) ? 'required' : 'error');
          setNotice(Number.isFinite(left) ? 'Verification expired.' : 'Check your session again.');
          return false;
        }
        if (!check()) {
          discard = true;
          return;
        }
        function onFrame() {
          if (check()) frame = requestAnimationFrame(onFrame);
        }
        frame = requestAnimationFrame(onFrame);
        interval = window.setInterval(check, 250);
        cancelClock.current = stop;
        if (issued)
          localStorage.setItem(
            name,
            JSON.stringify({ ...prior, rememberedAccess: issued, expiresAt: value.expiresAt }),
          );
        setState('verified');
        setSummary(value.summary);
        setCode('');
      });
      if (discard && issued) void retireGrant(token, issued);
    } catch (error) {
      if (current !== version.current) return;
      if (error instanceof APIError && error.status === 404) {
        setState('unavailable');
        setCode('');
      } else if (
        op === 'verify' &&
        error instanceof APIError &&
        [400, 429].includes(error.status)
      ) {
        setState('required');
        setNotice(error.message);
      } else {
        setState('error');
        setNotice('Your session could not be loaded.');
      }
    } finally {
      if (current === version.current) setBusy(false);
    }
  }
  useEffect(() => {
    const lifecycle = version;
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) void load('view');
    });
    function clear() {
      ++version.current;
      cancelClock.current();
      flushSync(() => {
        setSummary(null);
        setCode('');
        setBusy(false);
        setState('pending');
        setNotice('');
      });
    }
    function restore() {
      void load('view');
    }
    function visibility() {
      if (document.visibilityState === 'hidden') clear();
      else restore();
    }
    function show(event: PageTransitionEvent) {
      if (event.persisted) restore();
    }
    function storage(e: StorageEvent) {
      if (e.key !== key.current) return;
      version.current++;
      setSummary(null);
      setCode('');
      setNotice('');
      setBusy(false);
      setRefresh((n) => n + 1);
    }
    window.addEventListener('storage', storage);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('freeze', clear);
    window.addEventListener('pagehide', clear);
    window.addEventListener('pageshow', show);
    return () => {
      mounted = false;
      lifecycle.current++;
      cancelClock.current();
      window.removeEventListener('storage', storage);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('freeze', clear);
      window.removeEventListener('pagehide', clear);
      window.removeEventListener('pageshow', show);
    };
    // The view is keyed by the route and explicit refresh. Typing a code never submits a request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, refresh]);
  async function forget() {
    cancelClock.current();
    setRetryAt(0);
    setWait(0);
    version.current++;
    setSummary(null);
    setCode('');
    setState(state === 'unavailable' ? 'unavailable' : 'required');
    setBusy(true);
    setNotice('');
    const name = key.current || (await sessionKey(token));
    const grant = await navigator.locks.request(name, () => {
      const saved = readAccess(name);
      localStorage.setItem(name, JSON.stringify({ generation: crypto.randomUUID() }));
      return saved.rememberedAccess;
    });
    if (grant) void retireGrant(token, grant);
    setBusy(false);
    setNotice('Browser access cleared.');
  }
  async function request() {
    const current = version.current;
    setBusy(true);
    try {
      await sessionCall('request-code', { token });
      if (current === version.current) setNotice('Enter the newest code sent to your email.');
    } catch (error) {
      if (current !== version.current) return;
      if (error instanceof APIError && error.status === 404) {
        setState('unavailable');
        setCode('');
      } else if (error instanceof APIError && error.status === 429 && error.retryAfter) {
        setWait(error.retryAfter);
        setRetryAt(performance.now() + error.retryAfter * 1000);
        setNotice('You can still enter your current code.');
      } else
        setNotice(
          'Check your email. Enter a code already received or request a new code when allowed.',
        );
    } finally {
      if (current === version.current) setBusy(false);
    }
  }
  return (
    <main className="page-shell">
      <h1>Session details</h1>
      {state === 'pending' && <p>Checking session access…</p>}
      {state === 'unavailable' && <p>This page is not available.</p>}
      {state === 'error' && <button onClick={() => setRefresh((n) => n + 1)}>Try again</button>}
      {state === 'required' && (
        <>
          <button disabled={busy || wait > 0} onClick={() => void request()}>
            Request email code
          </button>
          {wait > 0 && <p>Request another code in {wait} seconds.</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void load('verify');
            }}
          >
            <label>
              Verification code
              <input
                autoComplete="one-time-code"
                autoCapitalize="characters"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            <button disabled={busy || !code}>Verify code</button>
          </form>
        </>
      )}
      {summary && (
        <dl>
          <dt>First name</dt>
          <dd>{summary.firstName}</dd>
          <dt>Session type</dt>
          <dd>{summary.sessionType}</dd>
          {summary.sessionDate && (
            <>
              <dt>Session date</dt>
              <dd>{summary.sessionDate}</dd>
            </>
          )}
          {summary.message && (
            <>
              <dt>Message from Rebekah</dt>
              <dd style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {summary.message}
              </dd>
            </>
          )}
        </dl>
      )}
      <button onClick={() => void forget()}>Forget this browser</button>
      <p role="status">{notice}</p>
    </main>
  );
}
export default function ClientSessionPage() {
  const { token = '' } = useParams();
  return <SessionPage key={token} token={token} />;
}
