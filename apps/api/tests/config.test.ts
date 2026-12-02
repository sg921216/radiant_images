import { SERVICE_CATEGORY_IDS } from '@radiant/shared';
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { createApp } from './helpers/app';
import { ownerHeaders } from './helpers/owner';
import { seedLocalDatabase } from '../src/db/seedData';
import { sha256 } from '../src/services/crypto';
import type { Runtime } from '../src/services/runtime';
import { TrialConfiguration } from '../../../scripts/live-mail-trial-configuration';
import { trialStore } from '../../../scripts/live-mail-trial-store';
let headers: Record<string, string>;
beforeEach(async () => {
  await seedLocalDatabase(env.DB, true);
  headers = await ownerHeaders(env);
});
const draft = {
  inquiryRecipient: 'new-inquiries@example.invalid',
  senderAddress: 'owner@example.invalid',
  publicContactEmail: 'public@example.invalid',
  shootLocations: ['Garden', 'Studio'],
  referralSources: ['Friend', 'Search'],
  timezone: 'America/New_York',
};
function fixture(verified = true) {
  const sent: string[] = [];
  const runtime: Runtime = {
    now: () => new Date('2026-11-13T12:00:00Z'),
    fetch: vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('siteverify'))
        return Response.json({
          success: true,
          hostname: new URL(env.WEB_ORIGIN).hostname,
          action: 'inquiry',
        });
      if (url.includes('/token')) return Response.json({ access_token: 'synthetic' });
      if (url.includes('/settings/sendAs'))
        return Response.json({
          sendAs: [
            { sendAsEmail: 'connected@example.invalid', isPrimary: true },
            {
              sendAsEmail: 'owner@example.invalid',
              verificationStatus: verified ? 'accepted' : 'pending',
            },
          ],
        });
      if (url.endsWith('/messages/send')) {
        sent.push(atob(JSON.parse(String(init?.body)).raw.replace(/-/g, '+').replace(/_/g, '/')));
        return Response.json({ id: 'synthetic' });
      }
      throw new Error('Unexpected provider');
    }),
  };
  const app = createApp(runtime);
  return {
    app,
    runtime,
    sent,
    save: (body: unknown = draft) =>
      app.request(
        '/admin/config',
        { method: 'PUT', headers, body: JSON.stringify(body) },
        { ...env, SESSION_SHARING_ENABLED: 'false' },
      ),
  };
}
test('a private trial hold refuses an authenticated Settings save before sender lookup and drains on release', async () => {
  const target = { ...env, TRIAL_TARGET: 'live-mail-trial', SESSION_SHARING_ENABLED: 'false' };
  const f = fixture();
  const gate = new TrialConfiguration(trialStore(env.RECOVERY));
  await gate.hold('trial-settings');
  const save = () =>
    f.app.request('/admin/config', { method: 'PUT', headers, body: JSON.stringify(draft) }, target);
  expect((await save()).status).toBe(503);
  expect(f.runtime.fetch).not.toHaveBeenCalled();
  await gate.release('trial-settings');
  expect((await save()).status).toBe(200);
});
test('settings save atomically, keep public contact independent and direct subsequent inquiries to the new private recipient', async () => {
  const f = fixture();
  expect((await f.save()).status).toBe(200);
  expect(await (await f.app.request('/admin/config', { headers }, env)).json()).toEqual(draft);
  const bootstrap = (await (await f.app.request('/public/bootstrap', {}, env)).json()) as {
    config: Record<string, unknown>;
  };
  expect(bootstrap.config).toEqual({
    shootLocations: draft.shootLocations,
    referralSources: draft.referralSources,
    timezone: draft.timezone,
    publicContactEmail: draft.publicContactEmail,
  });
  const response = await f.app.request(
    '/inquiries',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstName: 'Avery',
        lastName: 'Example',
        email: 'avery@example.invalid',
        contactMethod: 'email',
        sessionTypeId: SERVICE_CATEGORY_IDS.family,
        shootLocation: 'Garden',
        turnstileToken: 'synthetic',
      }),
    },
    env,
  );
  expect(response.status).toBe(202);
  expect(f.sent[0]).toContain(`To: ${draft.inquiryRecipient}`);
  expect(f.sent[0]).toContain(`From: ${draft.senderAddress}`);
  expect(f.sent[0]).not.toContain(draft.publicContactEmail);
});
test('malformed or missing contact addresses, duplicate/empty options and unverified sender preserve the complete old configuration', async () => {
  const f = fixture();
  expect((await f.save()).status).toBe(200);
  for (const changes of [
    { publicContactEmail: '' },
    { publicContactEmail: 'bad' },
    { inquiryRecipient: 'bad' },
    { senderAddress: 'bad' },
    { shootLocations: [] },
    { shootLocations: ['Same', ' Same '] },
    { referralSources: [] },
    { timezone: 'Not/AZone' },
  ])
    expect((await f.save({ ...draft, ...changes })).status).toBe(400);
  const missing = { ...draft } as Partial<typeof draft>;
  delete missing.publicContactEmail;
  expect((await f.save(missing)).status).toBe(400);
  expect(
    (await fixture(false).save({ ...draft, inquiryRecipient: 'changed@example.invalid' })).status,
  ).toBe(400);
  expect(await (await f.app.request('/admin/config', { headers }, env)).json()).toEqual(draft);
});

test('an enabled sender change uses receipt evidence for the connected account, alias and delivery build', async () => {
  const { app } = fixture();
  const digest = 'b'.repeat(64);
  const bindings = {
    ...env,
    SESSION_SHARING_ENABLED: 'true',
    VERIFICATION_DELIVERY_DIGEST: digest,
  };
  const input = { ...draft, senderAddress: 'connected@example.invalid' };
  const save = (body: typeof draft) =>
    app.request('/admin/config', { method: 'PUT', headers, body: JSON.stringify(body) }, bindings);
  const profile = await sha256(JSON.stringify([input.senderAddress, input.senderAddress]));
  const key = `verification-delivery/${digest}/${profile}.json`;
  const passing = {
    status: 'passed',
    deliveryDigest: digest,
    senderProfileId: profile,
    started: 10,
    summaryCount: 10,
    receivedWithinFiveMinutes: 10,
  };
  try {
    await env.RECOVERY.delete(key);
    expect((await save(draft)).status).toBe(200);
    expect((await save(input)).status).toBe(400);
    for (const change of [
      { status: 'incomplete' },
      { senderProfileId: 'c'.repeat(64) },
      { deliveryDigest: 'd'.repeat(64) },
      { started: 9, summaryCount: 9, receivedWithinFiveMinutes: 9 },
      { receivedWithinFiveMinutes: 9 },
      { summaryCount: 1 },
      { summaryCount: 2 },
      { summaryCount: 9 },
      { summaryCount: 11 },
    ]) {
      await env.RECOVERY.put(key, JSON.stringify({ ...passing, ...change }));
      expect((await save(input)).status).toBe(400);
    }
    expect(await (await app.request('/admin/config', { headers }, bindings)).json()).toEqual(draft);
    expect(
      (
        await env.DB.prepare(
          "SELECT COUNT(*) AS n FROM audit_events WHERE action='config.saved' AND outcome='ok'",
        ).first()
      )?.n,
    ).toBe(1);
    await env.RECOVERY.put(key, JSON.stringify(passing));
    expect((await save(input)).status).toBe(200);
    expect(await (await app.request('/admin/config', { headers }, bindings)).json()).toEqual(input);
  } finally {
    await env.RECOVERY.delete(key);
  }
});
test('provider outage and audit failure cannot partially update settings, and old form selections are rejected', async () => {
  const f = fixture();
  expect((await f.save()).status).toBe(200);
  const unavailable = createApp({
    now: () => new Date('2026-11-13T12:00:00Z'),
    fetch: async () => {
      throw new Error('synthetic provider outage');
    },
  });
  expect(
    (
      await unavailable.request(
        '/admin/config',
        {
          method: 'PUT',
          headers,
          body: JSON.stringify({ ...draft, publicContactEmail: 'changed@example.invalid' }),
        },
        env,
      )
    ).status,
  ).toBe(502);
  await env.DB.exec(
    "CREATE TRIGGER fail_config_audit BEFORE INSERT ON audit_events BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END;",
  );
  expect((await f.save({ ...draft, publicContactEmail: 'changed@example.invalid' })).status).toBe(
    500,
  );
  expect(await (await f.app.request('/admin/config', { headers }, env)).json()).toEqual(draft);
  expect(
    (
      await f.app.request(
        '/inquiries',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firstName: 'Avery',
            lastName: 'Example',
            email: 'avery@example.invalid',
            contactMethod: 'email',
            sessionTypeId: SERVICE_CATEGORY_IDS.family,
            shootLocation: 'Outdoors',
            turnstileToken: 'synthetic',
          }),
        },
        env,
      )
    ).status,
  ).toBe(400);
  expect(f.sent).toHaveLength(0);
});
