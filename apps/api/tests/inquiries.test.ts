import { env } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { createApp } from './helpers/app';
import { seedLocalDatabase } from '../src/db/seedData';
import type { Runtime } from '../src/services/runtime';
import { createBackup } from '../src/services/backup';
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

function deliveredBodies(f: ReturnType<typeof fixture>) {
  const calls = vi
    .mocked(f.runtime.fetch)
    .mock.calls.filter(([url]) => String(url).includes('/messages/send'));
  return calls.map(([, init]) => {
    const mime = atob(JSON.parse(String(init!.body)).raw.replace(/-/g, '+').replace(/_/g, '/'));
    return new TextDecoder()
      .decode(Uint8Array.from(atob(mime.split('\r\n\r\n')[1]!), (c) => c.charCodeAt(0)))
      .split('\r\n');
  });
}
test.each(['accepted', 'rejected', 'lost'] as const)(
  'inquiry content remains transient after %s dispatch',
  async (mode) => {
    const marker = 'synthetic-inquiry-' + crypto.randomUUID(),
      f = fixture(mode);
    const logger = vi.spyOn(console, 'error');
    try {
      const response = await f.send({ ...valid, preferredTimeframe: marker });
      expect(response.status).toBe(mode === 'accepted' ? 202 : mode === 'rejected' ? 502 : 504);
      const db = env.DB;
      const tables = await db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
        )
        .all<{ name: string }>();
      for (const { name } of tables.results) {
        const rows = await db.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '"').all();
        expect(JSON.stringify(rows.results).includes(marker)).toBe(false);
      }
      const backup = await createBackup(env, new Date('2026-11-13T12:00:00Z'));
      expect((await (await env.RECOVERY.get(backup))!.text()).includes(marker)).toBe(false);
      expect(JSON.stringify(logger.mock.calls).includes(marker)).toBe(false);
    } finally {
      logger.mockRestore();
    }
  },
);
test('an offered renamed service keeps its due date and a withdrawn type stops before providers', async () => {
  const id = '01K00000000000000000000002',
    f = fixture();
  await env.DB.prepare(
    "UPDATE categories SET name='Infant portraits',normalized_name='infant portraits' WHERE id=?",
  )
    .bind(id)
    .run();
  expect(
    (
      await f.send({
        ...valid,
        sessionTypeId: id,
        dueDate: '2026-09-08',
        childrenDetails: 'x'.repeat(2001),
      })
    ).status,
  ).toBe(202);
  expect(deliveredBodies(f)[0]).toContain('Session type: Infant portraits');
  expect(deliveredBodies(f)[0]).toContain('Due date: 2026-09-08');
  const withdrawn = '01K00000000000000000000009';
  await env.DB.prepare(
    "INSERT INTO categories(id,name,normalized_name,sort_order,show_in_portfolio,offer_for_inquiries) VALUES (?,'School','school',9,1,0)",
  )
    .bind(withdrawn)
    .run();
  const stale = fixture();
  expect((await stale.send({ ...valid, sessionTypeId: withdrawn })).status).toBe(400);
  expect(stale.runtime.fetch).not.toHaveBeenCalled();
});
test('each changed timeframe delivers once while an omitted or hidden answer deduplicates', async () => {
  const f = fixture();
  for (const preferredTimeframe of ['early March', 'late March']) {
    expect(
      (
        await f.send({
          ...valid,
          preferredTimeframe,
          dueDate: 'impossible',
          childrenDetails: ' First child aged four ',
        })
      ).status,
    ).toBe(202);
  }
  expect(
    deliveredBodies(f).map(
      (lines, i) =>
        lines.includes('Preferred timeframe: ' + ['early March', 'late March'][i]) &&
        lines.includes('Children’s details: First child aged four') &&
        !lines.some((l) => l.startsWith('Due date:')),
    ),
  ).toEqual([true, true]);
});
test('omitted and blank applicable answers share the same fingerprint across fresh challenges', async () => {
  const f = fixture();
  expect((await f.send({ ...valid, preferredTimeframe: '  ', childrenDetails: '  ' })).status).toBe(
    202,
  );
  expect((await f.send({ ...valid, turnstileToken: 'fresh' })).status).toBe(409);
  expect(f.sends()).toBe(1);
});
test.each([
  ['dueDate', { sessionTypeId: '01K00000000000000000000002', dueDate: 'impossible' }],
  ['childrenDetails', { childrenDetails: 'x'.repeat(2001) }],
  ['turnstileToken', { turnstileToken: 'x'.repeat(2049) }],
  ['turnstileToken', { turnstileToken: '' }],
  ['phone', { contactMethod: 'call', phone: 'letters' }],
] as const)('visible invalid %s stops before challenge verification', async (field, extra) => {
  const f = fixture();
  const res = await f.send({ ...valid, ...extra });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ error: { fields: { [field]: expect.any(String) } } });
  expect(f.runtime.fetch).not.toHaveBeenCalled();
});
test('an open 001 form gets recovery instructions without a provider call or claim', async () => {
  const { sessionTypeId: _type, ...data } = valid;
  const f = fixture(),
    res = await f.send({ ...data, shootType: 'family' });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({
    error: {
      code: 'inquiry_form_updated',
      message: expect.stringMatching(/keep this tab open.*new tab/i),
    },
  });
  expect(f.runtime.fetch).not.toHaveBeenCalled();
  expect(await env.DB.prepare('SELECT count(*) AS n FROM inquiry_dedupe').first('n')).toBe(0);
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
    if (preferredDay.trim()) expect(body).toContain('Preferred day: ' + preferredDay);
    else expect(body.some((line) => line.startsWith('Preferred day:'))).toBe(false);
    expect(body.some((line) => /^(Session length|Number of people|Postal code)/.test(line))).toBe(
      false,
    );
    expect(f.sends()).toBe(1);
  },
);
