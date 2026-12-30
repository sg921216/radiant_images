import type { EmailMessage, EmailOutcome } from '../../apps/api/src/services/email';
import { apiOrigin, webOrigin } from './gateway';

export function participantOrigins(target: string, web: string, api: string, sharing: boolean) {
  return target === 'private-candidate' && web === webOrigin && api === apiOrigin && sharing;
}

export type Scope = { target: string; run: string };
export type ClockStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
};
export function scopeKey(scope: Scope) {
  if (
    !['private-candidate', 'cutover-rehearsal', 'disposable-recovery'].includes(scope.target) ||
    typeof scope.run !== 'string' ||
    !/^[a-z0-9][a-z0-9-]{0,63}$/.test(scope.run)
  )
    throw new Error('Invalid rehearsal scope.');
  return 'rehearsal-clock/' + scope.target + '/' + scope.run;
}
export function fixtureAddress(address: string) {
  return /^[a-z0-9][a-z0-9._+-]*@example\.invalid$/i.test(address);
}
function instant(value: string) {
  const result = new Date(value);
  if (!Number.isFinite(result.getTime()) || result.toISOString() !== value)
    throw new Error('Invalid rehearsal instant.');
  return result;
}
export async function setClock(scope: Scope, store: ClockStore, at: string) {
  await store.put(
    scopeKey(scope),
    JSON.stringify({ target: scope.target, run: scope.run, at: instant(at).toISOString() }),
  );
}
export async function proofTime(scope: Scope, store: Pick<ClockStore, 'get'>) {
  const raw = await store.get(scopeKey(scope));
  if (!raw) throw new Error('Missing rehearsal clock.');
  const value = JSON.parse(raw);
  if (value.target !== scope.target || value.run !== scope.run)
    throw new Error('Stale rehearsal clock.');
  return instant(value.at);
}
export function createMailbox() {
  const receivers = new Map<string, (mail: EmailMessage) => void>();
  function subscribe(scope: Scope, recipient: string, receive: (mail: EmailMessage) => void) {
    const key = scopeKey(scope) + '/' + recipient;
    if (!fixtureAddress(recipient) || receivers.has(key))
      throw new Error('Rehearsal subscription unavailable.');
    receivers.set(key, receive);
    return () => {
      if (receivers.get(key) === receive) receivers.delete(key);
    };
  }
  async function send(scope: Scope, recipient: string, mail: EmailMessage): Promise<EmailOutcome> {
    const key = scopeKey(scope) + '/' + recipient;
    const receiver = receivers.get(key);
    if (!receiver || recipient !== mail.to || !fixtureAddress(recipient))
      return { kind: 'not_sent' };
    receivers.delete(key);
    receiver(mail);
    return { kind: 'accepted', providerId: crypto.randomUUID() };
  }
  return { subscribe, send };
}
