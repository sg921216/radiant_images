import { env } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { createApp } from './helpers/app';
import { seedLocalDatabase } from '../src/db/seedData';
import type { Runtime } from '../src/services/runtime';
const valid = {
  firstName: 'Avery',
  lastName: 'Example',
  email: 'avery@example.invalid',
  contactMethod: 'email',
  sessionTypeId: '01K00000000000000000000003',
  message: 'A synthetic family session',
  turnstileToken: 'synthetic',
};
beforeEach(async () => {
  await seedLocalDatabase(env.DB, true);
});
function fixture(
  mode: 'accepted' | 'rejected' | 'lost' | 'captcha' | 'captcha_outage' = 'accepted',
) {
  let sends = 0;
  const runtime: Runtime = {
    now: () => new Date('2026-11-13T12:00:00Z'),
    fetch: vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('siteverify')) {
        if (mode === 'captcha_outage') throw new Error('outage');
        return Response.json({
          success: mode !== 'captcha',
          hostname: new URL(env.WEB_ORIGIN).hostname,
          action: 'inquiry',
        });
      }
      if (url.includes('/token')) return Response.json({ access_token: 'test' });
      sends++;
      if (mode === 'lost') throw new Error('response lost');
      return mode === 'rejected'
        ? new Response('', { status: 403 })
        : Response.json({ id: 'synthetic-message' });
    }),
  };
  const app = createApp(runtime);
  return {
    runtime,
    send: (body: unknown = valid) =>
      app.request(
        '/inquiries',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
        env,
      ),
    sends: () => sends,
  };
}
test('accepted inquiry uses configured recipient/sender, includes fields and retains no content', async () => {
  const f = fixture();
  const response = await f.send({
    ...valid,
    phone: '5551234567',
    preferredDay: '2026-12-01',
    sessionLengthHours: 2,
    numberOfPeople: 4,
    shootLocation: 'Studio',
    referralSource: 'Business Card',
    specialRequests: 'Synthetic request',
    postalCode: '10001',
  });
  expect(response.status).toBe(202);
  expect(await response.json()).toEqual({ status: 'sent' });
  expect(f.sends()).toBe(1);
  const call = f.runtime.fetch as ReturnType<typeof vi.fn>;
  expect(call.mock.calls.filter(([url]) => String(url).includes('siteverify'))).toHaveLength(1);
  const init = call.mock.calls.at(-1)?.[1] as RequestInit;
  const raw = JSON.parse(String(init.body)).raw;
  const mime = atob(raw.replace(/-/g, '+').replace(/_/g, '/'));
  expect(mime).toContain('To: inquiries@example.invalid');
  expect(mime).toContain('From: owner@example.invalid');
  expect(mime).toContain('Reply-To: avery@example.invalid');
  const audit = JSON.stringify((await env.DB.prepare('SELECT * FROM audit_events').all()).results);
  expect(audit).not.toContain(valid.email);
  expect(audit).not.toContain(valid.message);
  const dedupe = await env.DB.prepare('SELECT * FROM inquiry_dedupe').first();
  expect(Object.keys(dedupe ?? {}).sort()).toEqual(['expires_at', 'hash']);
});
test('failed CAPTCHA, stale options and forged delivery fields never dispatch', async () => {
  const invalid = fixture('captcha');
  expect((await invalid.send()).status).toBe(400);
  expect(invalid.sends()).toBe(0);
  for (const fields of [
    { contactMethod: 'text', phone: '' },
    { shootLocation: 'Removed' },
    { senderAddress: 'forged@example.invalid' },
  ]) {
    const f = fixture();
    expect((await f.send({ ...valid, ...fields })).status).toBe(400);
    expect(f.sends()).toBe(0);
  }
});
test('a whitespace-only first name identifies the field and sends no inquiry', async () => {
  const f = fixture();
  const response = await f.send({ ...valid, firstName: '   ' });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: { code: 'validation_failed', fields: { firstName: expect.any(String) } },
  });
  expect(f.sends()).toBe(0);
});
test('an invalid reply address identifies the email field before any provider call', async () => {
  const f = fixture();
  const response = await f.send({ ...valid, email: 'hello@studio-.org' });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: { code: 'validation_failed', fields: { email: expect.any(String) } },
  });
  expect(f.runtime.fetch).not.toHaveBeenCalled();
});
test('concurrent normalized duplicates dispatch once', async () => {
  const f = fixture();
  const responses = await Promise.all([
    f.send(),
    f.send({ ...valid, email: 'AVERY@example.invalid', message: '  A synthetic family session  ' }),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([202, 409]);
  expect(f.sends()).toBe(1);
});
test('a duplicate inquiry verifies each fresh challenge before returning the duplicate error', async () => {
  const accepted = fixture();
  expect((await accepted.send()).status).toBe(202);
  expect(accepted.sends()).toBe(1);

  const rejected = fixture('captcha');
  const invalid = await rejected.send({ ...valid, turnstileToken: 'rejected-challenge' });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({
    error: { code: 'captcha_invalid', fields: { turnstileToken: expect.any(String) } },
  });

  const retry = fixture();
  const duplicate = await retry.send({ ...valid, turnstileToken: 'fresh-valid-challenge' });
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toMatchObject({ error: { code: 'duplicate' } });

  for (const attempt of [rejected, retry]) {
    expect(attempt.runtime.fetch).toHaveBeenCalledTimes(1);
    expect(attempt.runtime.fetch).toHaveBeenCalledWith(
      expect.stringContaining('/siteverify'),
      expect.anything(),
    );
    expect(attempt.sends()).toBe(0);
  }
});
test('definite rejection releases duplicate claim for an explicit retry', async () => {
  const f = fixture('rejected');
  const r = await f.send();
  expect(r.status).toBe(502);
  expect(await r.json()).toMatchObject({ error: { code: 'email_not_sent', retryable: true } });
  expect((await fixture().send()).status).toBe(202);
});
test('lost acceptance response retains duplicate claim and never signals retryable failure', async () => {
  const f = fixture('lost');
  const r = await f.send();
  expect(r.status).toBe(504);
  expect(await r.json()).toMatchObject({
    error: { code: 'email_outcome_unknown', retryable: false },
  });
  expect((await f.send()).status).toBe(409);
  expect(f.sends()).toBe(1);
});
test('known acceptance survives an audit write failure with sanitized fallback', async () => {
  await env.DB.exec(
    "CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;",
  );
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect((await fixture().send()).status).toBe(202);
    expect(JSON.stringify(log.mock.calls)).not.toContain(valid.email);
    expect(JSON.stringify(log.mock.calls)).not.toContain(valid.message);
    expect(log).toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
test('CAPTCHA outage is definite non-delivery and does not claim a duplicate', async () => {
  const f = fixture('captcha_outage');
  const response = await f.send();
  expect(response.status).toBe(502);
  expect(await response.json()).toMatchObject({
    error: { code: 'email_not_sent', retryable: true },
  });
  expect((await env.DB.prepare('SELECT * FROM inquiry_dedupe').all()).results).toHaveLength(0);
});
test.each([
  { contactMethod: 'call', phone: '' },
  { recipient: 'forged@example.invalid' },
  { preferredDay: '2026-11-12' },
  { preferredDay: '2028-05-14' },
  { preferredDay: '2027-02-30' },
  { sessionLengthHours: 0 },
  { sessionLengthHours: 5 },
  { numberOfPeople: 13 },
  { numberOfPeople: 1.5 },
  { message: 'x'.repeat(2001) },
])(
  'API rejects invalid conditional/date/numeric/text fields before dispatch (%#)',
  async (fields) => {
    const f = fixture();
    expect((await f.send({ ...valid, ...fields })).status).toBe(400);
    expect(f.sends()).toBe(0);
    expect(f.runtime.fetch).not.toHaveBeenCalled();
  },
);
test.each(['2028-05-13', '   '])(
  'API normalizes inquiry fields for preferred day "%s"',
  async (preferredDay) => {
    const f = fixture();
    const surname = 'a'.repeat(80);
    const message = 'x'.repeat(2000);
    expect(
      (
        await f.send({
          ...valid,
          lastName: ' ' + surname + ' ',
          email: ' ' + valid.email + ' ',
          message: ' ' + message + ' ',
          specialRequests: '  Studio portraits  ',
          phone: '',
          postalCode: '',
          sessionLengthHours: '',
          numberOfPeople: '',
          preferredDay,
        })
      ).status,
    ).toBe(202);
    const call = f.runtime.fetch as ReturnType<typeof vi.fn>;
    const init = call.mock.calls.at(-1)?.[1] as RequestInit;
    const mime = atob(JSON.parse(String(init.body)).raw.replace(/-/g, '+').replace(/_/g, '/'));
    const body = atob(mime.split('\r\n\r\n')[1]!).split('\r\n');
    expect(body).toContain('Last name: ' + surname);
    expect(body).toContain('Email: ' + valid.email);
    expect(body).toContain('Message: ' + message);
    expect(body).toContain('Special requests: Studio portraits');
    expect(body).toContain('Preferred day: ' + (preferredDay.trim() || 'Not provided'));
    expect(body).toContain('Session length (hours): Not provided');
    expect(body).toContain('Number of people: Not provided');
    expect(f.sends()).toBe(1);
  },
);
