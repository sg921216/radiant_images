import { expect, test } from 'vitest';
import { clientSessionFixture, minute } from './helpers/client-session';
import { requestSessionCode, verifySession, viewSession } from '../src/services/clientSession';
import { afterAuthorizedSnapshot } from './helpers/authorized-snapshot';
import { disable } from './helpers/session-sharing';
import { randomToken, sha256 } from '../src/services/crypto';

test('service reserves a single delivery and preserves the pending code on limited resend', async () => {
  const f = await clientSessionFixture();
  const { id, token } = await f.open();
  const issue = async () =>
    requestSessionCode(f.owner.bindings, f.runtime, token, await f.runtime.proofTime!());
  await issue();
  expect(f.mail.length).toBe(1);
  const before = await f.proof(id);
  expect(before !== null).toBe(true);
  f.advanceTo(minute - 1);
  const status = await issue().then(
    () => 202,
    (error) => error.status,
  );
  expect({
    status,
    sends: f.mail.length,
    preserved: JSON.stringify(await f.proof(id)) === JSON.stringify(before),
  }).toEqual({ status: 429, sends: 1, preserved: true });
  f.advanceTo(15 * minute - 1);
  const redeemed = await verifySession(
    f.owner.bindings,
    token,
    f.lastCode(),
    await f.runtime.proofTime!(),
  );
  expect(redeemed.status).toBe('verified');
  expect(f.mail.length).toBe(1);
});

test.each(['view', 'verify'] as const)(
  'service holds a completed %s through revocation and private edit',
  async (operation) => {
    const f = await clientSessionFixture();
    const { id, token, shared, message } = await f.open();
    const env = f.owner.bindings,
      now = await f.runtime.proofTime!();
    await requestSessionCode(env, f.runtime, token, now);
    const code = f.lastCode();
    const grant =
      operation === 'view'
        ? (await verifySession(env, token, code, now)).rememberedAccess
        : undefined;
    const held = afterAuthorizedSnapshot(env.DB, message, async () => {
      expect((await f.owner.set(id, disable(shared))).status).toBe(200);
      expect(
        (await f.owner.details(id, await f.owner.read(id), 'Updated fixture', null)).status,
      ).toBe(200);
    });
    const read = (db: D1Database) =>
      operation === 'view'
        ? viewSession({ ...env, DB: db }, token, grant, now)
        : verifySession({ ...env, DB: db }, token, code, now);
    const earlier = await read(held.db);
    expect(
      held.observed() && earlier.status === 'verified' && earlier.summary.message === message,
    ).toBe(true);
    await expect(read(env.DB)).rejects.toMatchObject({ status: 404 });
  },
);

test('service returns a summary only for the matching stored grant on an active link', async () => {
  const f = await clientSessionFixture();
  const env = f.owner.bindings;
  const a = await f.open('first@example.invalid', 'First fixture');
  const b = await f.open('second@example.invalid', 'Second fixture');
  const now = await f.runtime.proofTime!();
  const seed = async (id: string) => {
    const grant = randomToken();
    await env.DB.prepare(
      'INSERT INTO client_session_grants(link_id,grant_hash,created_at,expires_at) SELECT id,?,?,? FROM client_session_links WHERE client_id=?',
    )
      .bind(
        await sha256(grant),
        now.toISOString(),
        new Date(now.getTime() + 30 * 86400000).toISOString(),
        id,
      )
      .run();
    return grant;
  };
  const own = await seed(a.id);
  const other = await seed(b.id);
  expect(await viewSession(env, a.token, other, now)).toEqual({ status: 'verification_required' });
  const permitted = await viewSession(env, a.token, own, now);
  expect(
    'summary' in permitted && (permitted.summary as { message: string }).message === a.message,
  ).toBe(true);
});
