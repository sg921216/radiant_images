import { expect, test } from 'vitest';
import { env } from 'cloudflare:workers';
import {
  clientSessionFixture,
  day,
  minute,
  start,
  matchingGrantPair,
  retainedCodePair,
  retryAfter,
  needsVerification,
} from './helpers/client-session';
import { disable } from './helpers/session-sharing';
import { afterAuthorizedSnapshot } from './helpers/authorized-snapshot';

test('an unknown link returns the neutral private reply for every operation', async () => {
  const f = await clientSessionFixture();
  const token = '0'.repeat(64);
  const proof = 'x'.repeat(43);
  for (const [action, input] of [
    ['view', { token }],
    ['request-code', { token }],
    ['verify', { token, code: 'A'.repeat(8) }],
    ['forget', { token, rememberedAccess: proof }],
  ] as const) {
    const res = await f.call(action, input);
    expect(res.status).toBe(404);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe('not_available');
  }
  expect(f.mail.length).toBe(0);
});

test('retained code and refused resend over HTTP', async () => {
  const f = await clientSessionFixture();
  await retainedCodePair(f, f.call);
});

test('a definite delivery failure records only its sanitized operation and correlation', async () => {
  const f = await clientSessionFixture(async () => ({ kind: 'not_sent' }));
  const { token } = await f.open();
  const response = await f.call('request-code', { token });
  expect(response.status).toBe(502);
  const row = await env.DB.prepare(
    'SELECT actor,action,outcome,entity_id,detail FROM audit_events WHERE request_id=?',
  )
    .bind(response.headers.get('X-Request-Id'))
    .first();
  expect(row).toEqual({
    actor: 'system',
    action: 'delivery.failed',
    outcome: 'error',
    entity_id: null,
    detail: '{"code":"email_not_sent"}',
  });
});
test('each remembered browser grant belongs to its own link over HTTP', async () => {
  const f = await clientSessionFixture();
  await matchingGrantPair(f, f.call);
});

test('concurrent requests reserve one send and concurrent redemptions consume it once', async () => {
  const f = await clientSessionFixture();
  const { token } = await f.open();
  const requests = await Promise.all([
    f.call('request-code', { token }),
    f.call('request-code', { token }),
  ]);
  expect(requests.map((r) => r.status).sort()).toEqual([202, 429]);
  expect(f.mail.length).toBe(1);
  const code = f.lastCode();
  const attempts = await Promise.all([
    f.call('verify', { token, code }),
    f.call('verify', { token, code }),
  ]);
  expect(attempts.map((r) => r.status).sort()).toEqual([200, 400]);
  expect((await f.call('verify', { token, code })).status).toBe(400);
});

test.each(['uppercase', 'lowercase', 'display', 'lowercase display'])(
  'accepts the contracted code spelling, %s',
  async (spelling) => {
    const f = await clientSessionFixture();
    const { token } = await f.open();
    const raw = (await f.issue(token)).replace('-', '');
    const malformed = raw.slice(0, 3) + '-' + raw.slice(3);
    expect((await f.call('verify', { token, code: malformed })).status).toBe(400);
    let code = spelling.includes('lowercase') ? raw.toLowerCase() : raw.toUpperCase();
    if (spelling.includes('display')) code = code.slice(0, 4) + '-' + code.slice(4);
    await f.redeem(token, code);
  },
);

test.each([-1, 0])(
  'code expires at its original deadline across suspension, offset %i ms',
  async (offset) => {
    const f = await clientSessionFixture();
    const { token } = await f.open();
    const code = await f.issue(token);
    f.owner.bindings.SESSION_SHARING_ENABLED = 'off';
    expect((await f.call('verify', { token, code })).status).toBe(404);
    expect((await f.call('request-code', { token })).status).toBe(404);
    f.advanceTo(15 * minute + offset);
    f.owner.bindings.SESSION_SHARING_ENABLED = 'true';
    if (offset === 0) expect((await f.call('verify', { token, code })).status).toBe(400);
    else await f.redeem(token, code);
    expect(f.mail.length).toBe(1);
  },
);

test.each([-1, 0])(
  'grant expires at its original deadline across suspension, offset %i ms',
  async (offset) => {
    const f = await clientSessionFixture();
    const { token, message } = await f.open();
    const grant = await f.redeem(token, await f.issue(token));
    const input = { token, rememberedAccess: grant.rememberedAccess };
    f.owner.bindings.SESSION_SHARING_ENABLED = 'off';
    expect((await f.call('view', input)).status).toBe(404);
    f.advanceTo(30 * day + offset);
    f.owner.bindings.SESSION_SHARING_ENABLED = 'true';
    const res = await f.call('view', input);
    if (offset === 0) await needsVerification(res);
    else {
      expect(res.status).toBe(200);
      const data = await res.json<{
        status: string;
        summary: { message: string };
        serverNow: string;
        expiresAt: string;
      }>();
      expect(data.status).toBe('verified');
      expect(
        data.summary.message === message &&
          data.expiresAt === grant.expiresAt &&
          data.serverNow === new Date(start + 30 * day - 1).toISOString(),
      ).toBe(true);
    }
    expect(f.mail.length).toBe(1);
  },
);

test('an explicit forget during suspension removes only the selected browser grant', async () => {
  const f = await clientSessionFixture();
  const a = await f.open('first@example.invalid'),
    b = await f.open('second@example.invalid');
  const first = await f.redeem(a.token, await f.issue(a.token));
  const other = await f.redeem(b.token, await f.issue(b.token));
  f.advanceTo(minute);
  const second = await f.redeem(a.token, await f.issue(a.token));
  f.owner.bindings.SESSION_SHARING_ENABLED = 'off';
  let neutral: string | undefined;
  for (const rememberedAccess of [
    other.rememberedAccess,
    first.rememberedAccess,
    first.rememberedAccess,
  ]) {
    const res = await f.call('forget', { token: a.token, rememberedAccess });
    expect(res.status).toBe(404);
    const body = JSON.stringify(await res.json());
    if (neutral !== undefined) expect(body === neutral).toBe(true);
    neutral = body;
  }
  f.owner.bindings.SESSION_SHARING_ENABLED = 'true';
  await needsVerification(
    await f.call('view', { token: a.token, rememberedAccess: first.rememberedAccess }),
  );
  for (const [token, rememberedAccess] of [
    [a.token, second.rememberedAccess],
    [b.token, other.rememberedAccess],
  ] as const) {
    const res = await f.call('view', { token, rememberedAccess });
    expect((await res.json<{ status: string }>()).status).toBe('verified');
    expect((await f.call('forget', { token, rememberedAccess })).status).toBe(204);
    await needsVerification(await f.call('view', { token, rememberedAccess }));
  }
  expect(f.mail.length).toBe(3);
});

test('a replacement issuance accepts only its own latest code', async () => {
  const f = await clientSessionFixture();
  const first = await f.open('first@example.invalid'),
    second = await f.open('second@example.invalid');
  const initial = await f.issue(first.token);
  expect((await f.call('verify', { token: second.token, code: initial })).status).toBe(400);
  f.advanceTo(minute);
  const newest = await f.issue(first.token);
  expect((await f.call('verify', { token: first.token, code: initial })).status).toBe(400);
  await f.redeem(first.token, newest);
});

test('a locked link preserves the proof and its oldest counted attempt sets the deadline', async () => {
  const f = await clientSessionFixture();
  const { id, token } = await f.open();
  const code = await f.issue(token);
  const before = await f.proof(id);
  // Distinct reserved fixture networks isolate the per-network and per-link policies.
  const wrong = code.replace(/^[A-Z2-9]/, (c) => (c === 'A' ? 'B' : 'A'));
  for (let n = 0; n < 10; n++) {
    f.advanceTo(n * minute);
    expect((await f.call('verify', { token, code: wrong }, '192.0.2.11')).status).toBe(400);
  }
  f.advanceTo(10 * minute - 1);
  await retryAfter(await f.call('verify', { token, code }, '192.0.2.12'), 1);
  expect(JSON.stringify(await f.proof(id)) === JSON.stringify(before)).toBe(true);
  f.advanceTo(10 * minute);
  await f.redeem(token, code, (op, body) => f.call(op, body, '192.0.2.12'));
  expect(f.mail.length).toBe(1);
});

test.each(['link', 'network'] as const)(
  'the longest remaining request limit governs a retry, %s clears last',
  async (last) => {
    const f = await clientSessionFixture();
    const { id, token } = await f.open();
    const peer = await f.open('peer@example.invalid');
    const early = '192.0.2.20',
      current = '192.0.2.21';
    const send = (key: string, network: string) => f.call('request-code', { token: key }, network);
    // With five admissions the oldest link send sets the 24-hour boundary.
    // Four early-network requests leave the second network available for the overlap.
    for (let n = 0; n < 4; n++) {
      f.advanceTo(n * minute);
      expect((await send(token, early)).status).toBe(202);
    }
    const lastSend = last === 'link' ? 5 * minute : day - 4 * minute - 100;
    for (let n = 0; n < 4; n++) {
      f.advanceTo(lastSend + n * minute);
      expect((await send(peer.token, current)).status).toBe(202);
    }
    const at = lastSend + 4 * minute;
    f.advanceTo(at);
    expect((await send(token, current)).status).toBe(202);
    const code = f.lastCode();
    const before = await f.proof(id);
    f.advanceTo(at + 1);
    const latest = Math.max(day, at + minute, lastSend + 10 * minute);
    await retryAfter(await send(token, current), Math.ceil((latest - at - 1) / 1000));
    expect(JSON.stringify(await f.proof(id)) === JSON.stringify(before)).toBe(true);
    await f.redeem(token, code);
    expect(f.mail.length).toBe(9);
  },
);

test('view capacity is scoped to the network and an ordinary view sends nothing', async () => {
  const f = await clientSessionFixture();
  const { token } = await f.open();
  for (let n = 0; n < 30; n++) await needsVerification(await f.call('view', { token }));
  await retryAfter(await f.call('view', { token }), 600);
  await needsVerification(await f.call('view', { token }, '192.0.2.13'));
  expect(f.mail.length).toBe(0);
});

test('after revocation a new private draft is visible only after a fresh owner share and verification', async () => {
  const f = await clientSessionFixture();
  const { id, token, shared, message } = await f.open();
  const first = await f.redeem(token, await f.issue(token));
  expect(first.summary.message === message).toBe(true);
  expect((await f.owner.set(id, disable(shared))).status).toBe(200);
  const next = await f.owner.details(id, await f.owner.read(id), 'Second synthetic summary', null);
  expect(next.status).toBe(200);
  expect((await f.call('view', { token, rememberedAccess: first.rememberedAccess })).status).toBe(
    404,
  );
  const current = await f.owner.share(id, await f.owner.read(id));
  const replacement = new URL(current.shareUrl!).pathname.slice(3);
  await needsVerification(
    await f.call('view', { token: replacement, rememberedAccess: first.rememberedAccess }),
  );
  const verified = await f.redeem(replacement, await f.issue(replacement));
  expect(verified.summary.message === 'Second synthetic summary').toBe(true);
});

test('a changed signing generation refuses the old proofs before any delivery', async () => {
  const f = await clientSessionFixture();
  const { token } = await f.open();
  const prior = await f.redeem(token, await f.issue(token));
  f.advanceTo(minute);
  const pending = await f.issue(token);
  f.owner.bindings.AUTH_KEY += '-changed';
  for (const [action, input] of [
    ['view', { token, rememberedAccess: prior.rememberedAccess }],
    ['verify', { token, code: pending }],
    ['request-code', { token }],
  ] as const) {
    expect((await f.call(action, input)).status).toBe(404);
  }
  expect(f.mail.length).toBe(2);
});

test.each(['view', 'verify'] as const)(
  'the %s response uses the complete authorized snapshot across a private edit',
  async (operation) => {
    const f = await clientSessionFixture();
    const { id, token, shared, message } = await f.open();
    const code = await f.issue(token);
    const body: Record<string, string> =
      operation === 'verify'
        ? { token, code }
        : { token, rememberedAccess: (await f.redeem(token, code)).rememberedAccess };
    const updatedMessage = 'Reviewed second fixture summary';
    const held = afterAuthorizedSnapshot(f.owner.bindings.DB, message, async () => {
      expect((await f.owner.set(id, disable(shared))).status).toBe(200);
      expect((await f.owner.details(id, await f.owner.read(id), updatedMessage, null)).status).toBe(
        200,
      );
    });
    const res = await f.owner.request(
      '/client-session/' + operation,
      'POST',
      body,
      { 'Content-Type': 'application/json' },
      held.db,
    );
    expect(held.observed()).toBe(true);
    expect(res.status).toBe(200);
    const earlier = await res.json<{ summary: { message: string }; rememberedAccess?: string }>();
    expect(earlier.summary.message === message).toBe(true);
    expect((await f.call(operation, body)).status).toBe(404);
    const priorGrant = earlier.rememberedAccess ?? body.rememberedAccess;
    expect(typeof priorGrant).toBe('string');
    expect((await f.call('view', { token, rememberedAccess: priorGrant! })).status).toBe(404);
    const current = await f.owner.share(id, await f.owner.read(id));
    const freshToken = new URL(current.shareUrl!).pathname.slice(3);
    const fresh = await f.redeem(freshToken, await f.issue(freshToken));
    expect(fresh.summary.message === updatedMessage).toBe(true);
  },
);
