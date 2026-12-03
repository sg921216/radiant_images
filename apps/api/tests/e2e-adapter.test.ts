import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { resetSynthetic } from '../../../e2e/adapter';
import { SERVICE_CATEGORY_IDS } from '@radiant/shared';
import { seedPerformanceData } from '../../../e2e/performance-data';
import { createApp } from './helpers/app';
import { createSyntheticHarness } from '../../../e2e/worker';
import { createApp as productionApp } from '../src';
import { createBackup, restoreBackup } from '../src/services/backup';
import {
  recoverySnapshot,
  putRecoverySnapshot,
  recoveryKey,
  recoveryTime,
} from './helpers/recovery-copy';
test('browser reset seeds synthetic data, removes previous state and refuses a remote origin', async () => {
  await expect(
    resetSynthetic({ ...env, WEB_ORIGIN: 'https://production.invalid' }),
  ).rejects.toThrow();
  await resetSynthetic(env);
  expect(await env.DB.prepare('SELECT id FROM site_config WHERE id=1').first()).not.toBeNull();
  await env.DB.prepare('INSERT INTO inquiry_dedupe (hash,expires_at) VALUES (?,?)')
    .bind('a'.repeat(64), '2030-01-01T00:00:00.000Z')
    .run();
  await env.MEDIA.put('synthetic-stale', 'data');
  await resetSynthetic(env);
  expect((await env.DB.prepare('SELECT * FROM inquiry_dedupe').all()).results).toHaveLength(0);
  expect(await env.MEDIA.get('synthetic-stale')).toBeNull();
  expect((await env.DB.prepare('SELECT * FROM pricing_publication').all()).results).toHaveLength(1);
});

test('reset removes custom publications and repopulates the same three fixed services with fresh edit tags', async () => {
  await resetSynthetic(env);
  const custom = '01K00000000000000000000071';
  const original = await env.DB.prepare('SELECT home_revision FROM site_content WHERE id=1').first(
    'home_revision',
  );
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO categories(id,name,normalized_name,sort_order,show_in_portfolio,offer_for_inquiries) VALUES (?,'Studio','studio',3,1,1)",
    ).bind(custom),
    env.DB.prepare(
      "INSERT INTO testimonials(id,quote,attribution,sort_order,permission_confirmed_at) VALUES (?,'Fixture','Studio',0,?)",
    ).bind(custom, recoveryTime.toISOString()),
    env.DB.prepare("UPDATE site_content SET service_area='synthetic changed area' WHERE id=1"),
  ]);
  await resetSynthetic(env);
  const services = await env.DB.prepare(
    'SELECT id,service_key FROM categories ORDER BY sort_order',
  ).all<{ id: string; service_key: string }>();
  expect(services.results.map((row) => row.id)).toEqual(Object.values(SERVICE_CATEGORY_IDS));
  expect((await env.DB.prepare('SELECT id FROM testimonials').all()).results.length).toBe(0);
  const defaults = await env.DB.prepare(
    'SELECT service_area,home_revision,hero_image_id FROM site_content WHERE id=1',
  ).first();
  expect(defaults?.service_area).toBe('Connecticut');
  expect(defaults?.hero_image_id).toBeNull();
  expect(defaults?.home_revision).not.toBe(original);
});

test('only the local harness exposes the synthetic mailbox and clock', async () => {
  let persisted: string | undefined;
  const restart = () =>
    createSyntheticHarness(persisted, async (instant) => {
      persisted = instant;
    });
  const harness = restart();
  const local = {
    ...env,
    WEB_ORIGIN: 'http://127.0.0.1:4173',
    API_ORIGIN: 'http://127.0.0.1:8787',
  };
  const probe = (endpoint: string, authorized: boolean, body?: object) =>
    new Request(local.API_ORIGIN + '/__test/' + endpoint, {
      method: body ? 'POST' : 'GET',
      headers: {
        ...(authorized ? { 'X-Synthetic-Test': 'local-only' } : {}),
        'Content-Type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const instant = '2028-05-12T08:00:00.000Z';
  for (const req of [
    probe('messages', false),
    probe('clock', false),
    probe('control', false, { now: instant }),
  ])
    expect((await harness.fetch(req, local)).status).toBe(403);
  for (const req of [
    probe('messages', true),
    probe('clock', true),
    probe('control', true, { now: instant }),
  ])
    expect((await productionApp().fetch(req, local)).status).toBe(404);
  expect((await harness.fetch(probe('control', true, { now: instant }), local)).status).toBe(200);
  const mailbox = await harness.fetch(probe('messages', true), local);
  expect(mailbox.status).toBe(200);
  expect(await mailbox.json()).toMatchObject({ attempts: 0, count: 0 });
  const observed = await harness.fetch(probe('clock', true), local);
  expect(observed.status).toBe(200);
  expect(await observed.json()).toMatchObject({ now: instant });
  expect(await (await restart().fetch(probe('clock', true), local)).json()).toMatchObject({
    now: instant,
  });
});

test('the local discovery fixture publishes and withdraws real category photographs', async () => {
  const harness = createSyntheticHarness();
  const local = {
    ...env,
    WEB_ORIGIN: 'http://127.0.0.1:5173',
    API_ORIGIN: 'http://127.0.0.1:8787',
  };
  await resetSynthetic(local);
  const change = (action: string) =>
    harness.fetch(
      new Request(local.API_ORIGIN + '/__test/discovery', {
        method: 'POST',
        headers: { 'X-Synthetic-Test': 'local-only', 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, surface: 'family' }),
      }),
      local,
    );
  expect((await change('seed')).status).toBe(200);
  const read = () =>
    harness
      .fetch(new Request(local.API_ORIGIN + '/public/v1/bootstrap'), local)
      .then((r) => r.json<{ gallery: { altText: string }[] }>());
  expect((await read()).gallery.some((p) => p.altText === 'Family featured fixture')).toBe(true);
  expect((await change('withdraw')).status).toBe(200);
  const after = await read();
  expect(after.gallery.some((p) => p.altText === 'Family featured fixture')).toBe(false);
  expect(after.gallery.some((p) => p.altText === 'Family control fixture')).toBe(true);
});

test('a private link introduced during expansion never reaches the mailbox or sent history', async () => {
  await resetSynthetic(env);
  const { clientId, ownerToken } = await seedPerformanceData(env, recoveryTime);
  await env.DB.prepare('UPDATE clients SET first_name=? WHERE id=?')
    .bind('/s/' + 'ab'.repeat(32), clientId)
    .run();
  let sent = 0;
  const app = productionApp({
    now: () => recoveryTime,
    fetch: async (url) => {
      if (String(url).endsWith('/token')) return Response.json({ access_token: 'synthetic' });
      if (String(url).endsWith('/messages/send')) return Response.json({ id: String(++sent) });
      throw new Error('Unexpected synthetic provider request');
    },
  });
  const reply = await app.request(
    '/admin/clients/' + clientId + '/emails',
    {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + ownerToken, 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: 'Studio details', body: 'Welcome {{firstName}}' }),
    },
    env,
  );
  expect.soft(reply.status).toBe(400);
  expect.soft(sent).toBe(0);
  expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM client_emails').first('n')).toBe(0);
});

test.each(['write', 'restore'])(
  'backup %s refuses private session links in historical mail',
  async (operation) => {
    await resetSynthetic(env);
    const { clientId } = await seedPerformanceData(env, recoveryTime);
    const path = '/s/' + 'ab'.repeat(32);
    const row = {
      id: '01K00000000000000000000018',
      client_id: clientId,
      questionnaire_invite_id: null,
      subject: 'Fixture',
      body: path,
      gmail_message_id: 'synthetic',
      sent_at: recoveryTime.toISOString(),
    };
    if (operation === 'write') {
      await env.DB.prepare(
        'INSERT INTO client_emails(id,client_id,questionnaire_invite_id,subject,body,gmail_message_id,sent_at) VALUES (?,?,?,?,?,?,?)',
      )
        .bind(...Object.values(row))
        .run();
      await expect(createBackup(env, recoveryTime)).rejects.toThrow(/sensitive_history/);
      expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(0);
    } else {
      const snapshot = await recoverySnapshot(1);
      snapshot.tables.client_emails = [
        { ...row, template_id: null, client_id: snapshot.tables.clients![0]!.id! },
      ];
      await putRecoverySnapshot(snapshot);
      await expect(restoreBackup(env, recoveryKey, recoveryTime)).rejects.toThrow(
        /sensitive_history/,
      );
      expect(await env.DB.prepare('SELECT COUNT(*) FROM client_emails').first('COUNT(*)')).toBe(0);
    }
  },
);
test('performance content uses 200 clients, complete pricing, an active banner and immutable ten-question invitation', async () => {
  await resetSynthetic(env);
  const now = new Date('2026-11-13T12:00:00Z');
  const result = await seedPerformanceData(env, now);
  expect((await env.DB.prepare('SELECT id FROM clients').all()).results).toHaveLength(200);
  // Stateful latency samples require independently addressable clients from this reset.
  expect(new Set(result.clientIds)).toEqual(
    new Set(
      (await env.DB.prepare('SELECT id FROM clients').all<{ id: string }>()).results.map(
        ({ id }) => id,
      ),
    ),
  );
  expect((await env.DB.prepare('SELECT id FROM pricing_packages').all()).results).toHaveLength(9);
  expect(
    (await env.DB.prepare('SELECT id FROM questionnaire_questions').all()).results,
  ).toHaveLength(10);
  expect(
    (
      await env.DB.prepare('SELECT id FROM banners WHERE starts_at<=? AND ends_at>?')
        .bind(now.toISOString(), now.toISOString())
        .all()
    ).results,
  ).toHaveLength(1);
  expect(result.ownerToken.length === 43 && result.questionnaireToken.length === 43).toBe(true);
  const state = await env.DB.prepare('SELECT questions_snapshot FROM questionnaire_invites').first<{
    questions_snapshot: string;
  }>();
  expect(JSON.parse(state!.questions_snapshot)).toHaveLength(10);
  expect(
    (
      await createApp({
        now: () => now,
        fetch: async () => new Response('', { status: 503 }),
      }).request('/public/bootstrap', {}, env)
    ).status,
  ).toBe(200);
});
