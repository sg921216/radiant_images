import { env } from 'cloudflare:workers';
import { expect } from 'vitest';
import type { EmailMessage, EmailOutcome } from '../../src/services/email';
import { sharingFixture } from './session-sharing';
import type { Runtime } from '../../src/services/runtime';

export const minute = 60_000;
export const day = 24 * 60 * minute;
export const start = Date.parse('2027-01-02T09:00:00.000Z');
export type Operation = 'view' | 'request-code' | 'verify' | 'forget';
export type SessionCall = (
  operation: Operation,
  input: Record<string, string>,
  network?: string,
) => Promise<Response>;
export async function clientSessionFixture(
  delivery?: (mail: EmailMessage) => Promise<EmailOutcome>,
) {
  let at = start;
  const mail: EmailMessage[] = [];
  const runtime: Runtime = {
    fetch: async () => {
      throw new Error('Unexpected external request');
    },
    now: () => new Date(Date.parse('2026-11-13T12:00:00.000Z') + at - start),
    proofTime: async () => new Date(at),
    deliverEmail: async (message) => {
      mail.push(message);
      return delivery ? delivery(message) : { kind: 'accepted', providerId: crypto.randomUUID() };
    },
  };
  const owner = await sharingFixture(runtime);
  const advanceTo = (elapsed: number) => {
    at = start + elapsed;
  };
  const call: SessionCall = async (action, input, network = '192.0.2.10') =>
    owner.request('/client-session/' + action, 'POST', input, {
      'Content-Type': 'application/json',
      'CF-Connecting-IP': network,
    });
  async function open(
    email = 'intended@example.invalid',
    message = 'First synthetic summary',
    recipient: string | null = null,
  ) {
    const id = await owner.client(email);
    const initial = await owner.read(id);
    const edited = await owner.details(id, initial, message, recipient);
    expect(edited.status).toBe(200);
    const shared = await owner.share(id, await owner.read(id));
    expect(shared.shareUrl !== null).toBe(true);
    return { id, token: new URL(shared.shareUrl!).pathname.slice(3), shared, email, message };
  }
  function lastCode() {
    // Only the synthetic transport can expose the actual message. Keep proof values out of assertion output.
    const code =
      mail.at(-1)?.body.match(/\b[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}\b/)?.[0] ??
      mail.at(-1)?.body.match(/\b[A-HJ-NP-Z2-9]{8}\b/)?.[0];
    if (!code) throw new Error('A synthetic verification message must contain one readable code');
    return code;
  }
  const proof = (id: string) =>
    env.DB.prepare(
      'SELECT code_hash,requested_at,expires_at,used_at FROM client_session_codes JOIN client_session_links ON link_id=id WHERE client_id=?',
    )
      .bind(id)
      .first();
  async function issue(token: string, send = call) {
    const total = mail.length;
    expect((await send('request-code', { token })).status).toBe(202);
    expect(mail.length).toBe(total + 1);
    return lastCode();
  }
  async function redeem(token: string, code: string, send = call) {
    const response = await send('verify', { token, code });
    expect(response.status).toBe(200);
    const value = await response.json<{
      status: string;
      rememberedAccess: string;
      summary: { message: string };
      expiresAt: string;
      serverNow: string;
    }>();
    expect(value.status).toBe('verified');
    expect(
      value.serverNow === new Date(at).toISOString() &&
        value.expiresAt === new Date(at + 30 * day).toISOString(),
    ).toBe(true);
    return value;
  }
  return { owner, runtime, advanceTo, call, open, proof, issue, redeem, mail, lastCode };
}
export type ClientSessionFixture = Awaited<ReturnType<typeof clientSessionFixture>>;
export async function needsVerification(response: Response) {
  expect(response.status).toBe(200);
  expect(
    JSON.stringify(await response.json()) === JSON.stringify({ status: 'verification_required' }),
  ).toBe(true);
}
export async function retryAfter(response: Response, seconds: number) {
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe(String(seconds));
}
export async function retainedCodePair(f: ClientSessionFixture, send: SessionCall) {
  const { id, token } = await f.open();
  const code = await f.issue(token, send);
  const before = await f.proof(id);
  expect(before !== null).toBe(true);
  f.advanceTo(minute - 1);
  await retryAfter(await send('request-code', { token }), 1);
  expect(f.mail.length).toBe(1);
  expect(JSON.stringify(await f.proof(id)) === JSON.stringify(before)).toBe(true);
  f.advanceTo(15 * minute - 1);
  await f.redeem(token, code, send);
  expect(f.mail.length).toBe(1);
}
export async function matchingGrantPair(f: ClientSessionFixture, send: SessionCall) {
  const a = await f.open('a@example.invalid', 'First fixture');
  const b = await f.open('b@example.invalid', 'Second fixture');
  const first = await f.redeem(a.token, await f.issue(a.token, send), send);
  const second = await f.redeem(b.token, await f.issue(b.token, send), send);
  await needsVerification(
    await send('view', { token: a.token, rememberedAccess: second.rememberedAccess }),
  );
  const own = await send('view', { token: a.token, rememberedAccess: first.rememberedAccess });
  expect(own.status).toBe(200);
  const view = await own.json<{ summary: { message: string }; expiresAt: string }>();
  expect(view.summary.message === a.message && view.expiresAt === first.expiresAt).toBe(true);
}
