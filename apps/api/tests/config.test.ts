import { SERVICE_CATEGORY_IDS } from '@radiant/shared';
import { env } from 'cloudflare:workers';
import { evictDurableObject } from 'cloudflare:test';
import { controlFixture } from './helpers/release';
import { withWriteAdmission } from '../src/services/writeAdmission';
import {
  hasVerificationDeliveryEvidence,
  senderProfileId,
} from '../src/services/verificationDelivery';
import { beforeEach, expect, test, vi } from 'vitest';
import { createApp } from './helpers/app';
import { ownerHeaders } from './helpers/owner';
import { seedLocalDatabase } from '../src/db/seedData';
import { sha256 } from '../src/services/crypto';
import type { Runtime } from '../src/services/runtime';
import { TrialConfiguration } from '../../../scripts/live-mail-trial-configuration';
import { trialStore } from '../../../scripts/live-mail-trial-store';
import { verificationStore } from '../../../scripts/release-verification-store';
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
test('release profiles recheck the saved sender and destination without disclosing either', async () => {
  const f = fixture();
  const ops = await controlFixture({
    version: 'active',
    enabled: 'true',
    delivery: 'a'.repeat(64),
  });
  const releaseId = 'opening';
  const apiVersion = 'active';
  const openingId = 'attempt';
  const request = { releaseId, apiVersion };
  const route = 'release/profiles';
  await ops.writeOwner(releaseId);
  const key = 'release/studio/owner';
  async function record(state: string) {
    const row = (await ops.stub().readRelease(key))!;
    const previous = JSON.parse(row.value);
    const value = {
      ...previous,
      phase: state === 'finished' ? 'finished' : 'resume',
      opening: { openingId, state },
    };
    expect(await ops.stub().writeRelease(key, row.version, JSON.stringify(value))).toBe(true);
  }
  expect((await f.save()).status).toBe(200);
  const provider = vi.spyOn(globalThis, 'fetch').mockImplementation(f.runtime.fetch);
  try {
    expect((await ops.call(route, request, ops.reader)).status).toBe(403);
    expect((await ops.call(route, { ...request, apiVersion: 'other' })).status).toBe(409);
    expect(provider).not.toHaveBeenCalled();
    await record('finished');
    const initial = await ops.call(route, request);
    expect(initial.status).toBe(200);
    const expected = {
      ...request,
      sharingMode: 'on',
      deliveryDigest: 'a'.repeat(64),
      senderProfileId: await senderProfileId('connected@example.invalid', draft.senderAddress),
      destinationProfileId: await sha256(draft.inquiryRecipient),
    };
    expect(await initial.json()).toEqual(expected);
    const inquiryRecipient = 'replacement@example.invalid';
    expect((await f.save({ ...draft, inquiryRecipient })).status).toBe(200);
    const held = { ...request, openingId };
    await record('draining');
    expect((await ops.call(route, held)).status).toBe(409);
    await record('held');
    expect((await ops.call(route, { ...held, releaseId: 'other' })).status).toBe(409);
    expect((await ops.call(route, { ...held, openingId: 'other' })).status).toBe(409);
    expect(await (await ops.call(route, held)).json()).toEqual({
      ...expected,
      openingId,
      destinationProfileId: await sha256(inquiryRecipient),
    });
    provider.mockImplementation(fixture(false).runtime.fetch);
    const refused = await ops.call(route, held);
    expect(refused.status).toBe(503);
    expect(await refused.text()).not.toContain('@');
    expect(f.sent).toHaveLength(0);
  } finally {
    provider.mockRestore();
  }
});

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

test('V1 opening drains a private Settings save and fences retries through restart and an unknown edge outcome', async () => {
  const { call, reader, stub } = await controlFixture();
  const key = 'release/studio/owner';
  const attempt = { releaseId: 'active', openingId: 'attempt-one' };
  const claim = {
    intent: {
      releaseId: attempt.releaseId,
      target: 'studio',
      schema: '0004',
      intended: { apiVersion: 'deployed-api', sharingMode: 'on' },
    },
    phase: 'resume',
    opening: { openingId: attempt.openingId, state: 'requested' },
  };
  await stub().writeRelease(key, null, JSON.stringify(claim));
  const gate = (op: string, body: object = attempt, token?: string) =>
    call('release/settings/' + op, body, token);
  for (const op of ['hold', 'release']) {
    expect.soft((await gate(op, attempt, '')).status).toBe(401);
    expect.soft((await gate(op, attempt, reader)).status).toBe(403);
    expect.soft((await gate(op, { releaseId: 'active' })).status).toBe(400);
    expect.soft((await gate(op, { ...attempt, releaseId: 'outsider' })).status).toBe(409);
    expect.soft((await gate(op, { ...attempt, openingId: 'past' })).status).toBe(409);
  }
  const f = fixture();
  const target = { ...env, RELEASE_TARGET: 'studio', SESSION_SHARING_ENABLED: 'true' };
  const saved = () =>
    env.DB.prepare('SELECT inquiry_recipient FROM site_config WHERE id=1').first(
      'inquiry_recipient',
    );
  const before = await saved();
  let resume!: () => void, entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const wait = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const save = (recipient: string, held = false) => {
    const req = new Request('https://api.example.invalid/admin/config', {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ...draft, inquiryRecipient: recipient }),
    });
    return withWriteAdmission(req, target, async (b) => {
      if (held) {
        entered();
        await wait;
      }
      return f.app.request(req, {}, b);
    });
  };
  const first = save(draft.inquiryRecipient, true);
  await started;
  const draining = await gate('hold');
  const retry = 'retry@example.invalid';
  const refused = await save(retry);
  const inFlight = await saved();
  resume();
  expect((await first).status).toBe(200);
  expect.soft(draining.status).toBe(202);
  expect.soft(refused.status).toBe(503);
  expect.soft(inFlight === before).toBe(true);
  expect.soft((await gate('hold')).status).toBe(200);
  expect((await saved()) === draft.inquiryRecipient).toBe(true);
  await evictDurableObject(stub());
  expect((await gate('release')).status).toBe(409);
  expect((await save(retry)).status).toBe(503);
  const edit = await stub().beginWrite('client-edit');
  expect(edit).toBeTruthy();
  expect((await gate('hold')).status).toBe(200);
  await stub().finishWrite(edit!);
  const row = (await stub().readRelease(key))!;
  const record = JSON.parse(row.value);
  record.phase = 'block';
  record.opening.state = 'confirmed';
  record.opening.outcome = 'blocked';
  expect(await stub().writeRelease(key, row.version, JSON.stringify(record))).toBe(true);
  for (let n = 0; n < 2; n++) expect((await gate('release')).status).toBe(200);
  expect((await gate('hold')).status).toBe(409);
  expect((await save(retry)).status).toBe(200);
  expect((await saved()) === retry).toBe(true);
  expect(
    await env.DB.prepare(
      "SELECT count(*) n FROM audit_events WHERE action='config.saved' AND outcome='ok'",
    ).first('n'),
  ).toBe(2);
  expect(f.sent).toHaveLength(0);
});

test('the private release summary stored in R2 is readable by Settings and resists stale replacement', async () => {
  const store = verificationStore(env.RECOVERY, 'fixture-recovery');
  await expect(store.read('release/studio/owner')).rejects.toThrow();
  await expect(store.write('release/studio/owner', null, '{}')).rejects.toThrow();
  const deliveryDigest = 'd'.repeat(64);
  const target = { ...env, VERIFICATION_DELIVERY_DIGEST: deliveryDigest };
  const primary = 'connected@example.invalid';
  const profile = await senderProfileId(primary, draft.senderAddress);
  const key = 'verification-delivery/' + deliveryDigest + '/' + profile + '.json';
  const summary = JSON.stringify({
    status: 'passed',
    runId: 'cohort',
    deliveryDigest,
    senderProfileId: profile,
    started: 10,
    summaryCount: 10,
    receivedWithinFiveMinutes: 10,
  });
  expect(await store.write(key, null, summary)).toBe(true);
  const first = (await store.read(key))!;
  expect(first.value).toBe(summary);
  expect(await hasVerificationDeliveryEvidence(target, primary, draft.senderAddress)).toBe(true);
  expect(await hasVerificationDeliveryEvidence(target, primary, 'other@example.invalid')).toBe(
    false,
  );
  expect(await store.write(key, null, '{}')).toBe(false);
  expect(await store.write(key, first.version, summary.replace('cohort', 'later'))).toBe(true);
  expect(await store.write(key, first.version, '{}')).toBe(false);
  expect(await hasVerificationDeliveryEvidence(target, primary, draft.senderAddress)).toBe(true);
});
