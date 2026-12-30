import { expect, test } from 'vitest';
import { createTestHarness, unstable_readConfig } from 'wrangler';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import type { Env } from '../../apps/api/src/env';
import { seedLocalDatabase } from '../../apps/api/src/db/seedData';
import { ownerHeaders } from '../../apps/api/tests/helpers/owner';
import { SERVICE_CATEGORY_IDS } from '../../packages/shared/src';
import { rehearsalConfigs } from '../private-browser/prepare-rehearsal';
import { scopeKey } from '../private-browser/rehearsal-state';
import { apiOrigin, webOrigin } from '../private-browser/gateway';
import { subscribe } from '../private-browser/participant';

test('private inquiry accepts the test widget once, rejects an invalid token and immediately recovers', async () => {
  const recipient = 'inquiries@example.invalid';
  const { api, tester, mailbox } = rehearsalConfigs(
    { target: 'private-candidate', run: 'participant-test' },
    crypto.randomUUID(),
    [recipient],
    webOrigin,
    apiOrigin,
    'on',
  );
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'ri-inquiry-test-'));
  const workers = [];
  const misconfigured = {
    ...api,
    name: 'ri-wrong-target',
    vars: { ...api.vars, REHEARSAL_TARGET: 'cutover-rehearsal' },
  };
  for (const config of [api, tester, mailbox, misconfigured]) {
    const configPath = join(directory, config.name + '.jsonc');
    await writeFile(configPath, JSON.stringify(config));
    workers.push({
      configPath,
      ...(config === api && { vars: { RATE_LIMIT_KEY: 'synthetic-rate-key-only' } }),
    });
  }
  const server = createTestHarness({ root: directory, workers });
  try {
    await server.listen();
    const refused = await server.getWorker(misconfigured.name).fetch('/public/v1/bootstrap');
    expect(refused.status).toBe(503);
    const app = server.getWorker<Env & { REHEARSAL_MAILBOX: Fetcher }>(api.name);
    const observer = server.getWorker(tester.name);
    await app.applyD1Migrations('DB');
    const env = await app.getEnv();
    await seedLocalDatabase(env.DB, true);
    const send = (firstName: string, turnstileToken = 'XXXX.DUMMY.TOKEN.XXXX') =>
      app.fetch('/inquiries', {
        method: 'POST',
        headers: { Origin: webOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName,
          lastName: 'Example',
          email: 'diagnostic@example.invalid',
          contactMethod: 'email',
          sessionTypeId: SERVICE_CATEGORY_IDS.family,
          turnstileToken,
        }),
      });
    let previous: string | undefined;
    const control = (path: string, body: string) =>
      observer.fetch(path, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/json' },
      });
    const open = () =>
      subscribe(async (req) => {
        const path = new URL(req.url).pathname;
        const body = await req.text();
        if (path === '/unsubscribe') previous = body;
        const response = await control(path, body);
        return new Response(response.body as ReadableStream<Uint8Array> | null, {
          status: response.status,
        });
      }, recipient);
    const first = await open();
    expect((await send('First')).status).toBe(202);
    expect((await first.read()).includes('First name: First')).toBe(true);
    const rejected = await open();
    const failure = await send('Second', 'not-the-test-token');
    expect(failure.status).toBe(400);
    expect(await failure.json()).toMatchObject({ error: { code: 'captcha_invalid' } });
    await rejected.close();
    expect(previous).toBeDefined();
    const senderRelease = await env.REHEARSAL_MAILBOX.fetch('https://fixture.invalid/unsubscribe', {
      method: 'POST',
      body: previous!,
      headers: { 'X-Rehearsal-Target': 'private-candidate', 'X-Rehearsal-Run': 'participant-test' },
    });
    expect(senderRelease.status).toBe(404);
    const retry = await open();
    // A delayed release cannot detach the replacement listener.
    expect((await control('/unsubscribe', previous!)).status).toBe(204);
    expect((await send('Second')).status).toBe(202);
    expect((await retry.read()).includes('First name: Second')).toBe(true);
    expect(
      await env.DB.prepare(
        "SELECT count(*) n FROM audit_events WHERE action='inquiry.send' AND outcome='ok'",
      ).first('n'),
    ).toBe(2);
  } finally {
    await server.close();
    await rm(directory, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  }
}, 90000);

test('synthetic rehearsal targets reject the production database before generating bindings', () => {
  const production = unstable_readConfig({ config: 'apps/api/wrangler.acceptance.toml' });
  const id = production.d1_databases.find(
    (row: { binding: string }) => row.binding === 'DB',
  )!.database_id!;
  for (const target of ['private-candidate', 'cutover-rehearsal', 'disposable-recovery'])
    expect
      .soft(() =>
        rehearsalConfigs(
          { target, run: 'isolated' },
          id.toUpperCase(),
          ['fixture@example.invalid'],
          'https://web.example.invalid',
          'https://api.example.invalid',
        ),
      )
      .toThrow(/isolated/i);
});

test('the private candidate web build reads its paired API through a private binding', () => {
  const env = rehearsalConfigs(
    { target: 'private-candidate', run: 'discovery' },
    crypto.randomUUID(),
    ['fixture@example.invalid'],
    'https://web.example.invalid',
    'https://api.example.invalid',
  );
  expect(env).toHaveProperty('web.services', [{ binding: 'API', service: env.api.name }]);
  expect(env).toHaveProperty('web.workers_dev', false);
  expect(env).toHaveProperty('web.preview_urls', false);
  expect(env).toHaveProperty('web.routes', []);
  expect(env.api.vars).toHaveProperty('SESSION_SHARING_ENABLED', 'false');
  const participant = rehearsalConfigs(
    { target: 'private-candidate', run: 'walkthrough' },
    crypto.randomUUID(),
    ['fixture@example.invalid'],
    'https://web.example.invalid',
    'https://api.example.invalid',
    'on',
  );
  expect(participant.api.vars).toHaveProperty('SESSION_SHARING_ENABLED', 'true');
  expect(participant.api.services).toEqual([
    { binding: 'REHEARSAL_MAILBOX', service: participant.mailbox.name },
  ]);
  expect(participant.web.vars).not.toHaveProperty('SESSION_SHARING_ENABLED');
});

test('the cutover rehearsal counts a held save and delivers only through its private mailbox', async () => {
  const scope = { target: 'cutover-rehearsal', run: 'binding-test' };
  const recipient = 'portrait@example.invalid';
  const web = 'https://web.example.invalid';
  const configs = rehearsalConfigs(
    scope,
    crypto.randomUUID(),
    [recipient],
    web,
    'https://api.example.invalid',
    'on',
  );
  const parent = await realpath(tmpdir());
  const directory = await mkdtemp(join(parent, 'ri-binding-test-'));
  const assets = join(directory, 'assets');
  await mkdir(assets);
  await writeFile(
    join(assets, 'index.html'),
    '<html><head><title>Studio</title><meta name="description" content=""><link rel="canonical" href="/"><script type="application/ld+json">{}</script><script id="studio-publication" type="application/json">null</script></head><body><header></header><main></main><footer></footer></body></html>',
  );
  await writeFile(
    join(assets, '_headers'),
    "/*\n  Content-Security-Policy: default-src 'self'; script-src 'self'\n",
  );
  configs.web.assets.directory = assets;
  const workers = [];
  const unbound = { ...configs.api, name: 'ri-unbound-api', services: [] };
  for (const [key, config] of Object.entries({ ...configs, unbound })) {
    const configPath = join(directory, key + '.jsonc');
    await writeFile(configPath, JSON.stringify(config));
    workers.push({
      configPath,
      ...(key === 'api'
        ? {
            vars: {
              OWNER_ALLOWLIST: 'owner@example.invalid',
              RATE_LIMIT_KEY: 'synthetic-rate-key-only',
            },
          }
        : {}),
    });
  }
  const server = createTestHarness({ root: directory, workers });
  try {
    await server.listen();
    const unavailable = await server
      .getWorker(unbound.name)
      .fetch('/admin/clients/fixture/emails', { method: 'POST' });
    expect(unavailable.status).toBe(503);
    const api = server.getWorker<Env & { REHEARSAL_MAILBOX: Fetcher }>(configs.api.name);
    const tester = server.getWorker(configs.tester.name);
    const mailbox = server.getWorker(configs.mailbox.name);
    const env = await api.getEnv();
    const status = () =>
      env.SCHEDULED_OPERATIONS.getByName('recovery').control(
        configs.api.name,
        'schedules/status',
        true,
        null,
      );
    const scoped = { 'X-Rehearsal-Run': scope.run, 'X-Rehearsal-Target': scope.target };
    const clock = 'https://fixture.invalid/clock';
    expect((await tester.fetch('/clock')).status).toBe(503);
    const at = '2031-05-02T08:00:00.000Z';
    expect(
      (await tester.fetch('/clock', { method: 'POST', body: JSON.stringify({ at }) })).status,
    ).toBe(200);
    expect(
      (await env.REHEARSAL_MAILBOX.fetch(clock, { method: 'POST', headers: scoped })).status,
    ).toBe(404);
    expect(
      (
        await env.REHEARSAL_MAILBOX.fetch(clock, {
          headers: { ...scoped, 'X-Rehearsal-Run': 'other' },
        })
      ).status,
    ).toBe(503);
    await mailbox.evictDurableObject('Inbox', { name: scopeKey(scope) });
    expect(await (await env.REHEARSAL_MAILBOX.fetch(clock, { headers: scoped })).json()).toEqual({
      at,
    });
    await api.applyD1Migrations('DB');
    await seedLocalDatabase(env.DB, true);
    await env.DB.prepare('UPDATE site_content SET home_intro_md=? WHERE id=1')
      .bind('Private candidate studio publication.')
      .run();
    const document = await server.getWorker(configs.web.name).fetch('/');
    expect(document.status).toBe(200);
    expect(await document.text()).toContain('<p>Private candidate studio publication.</p>');
    const headers = await ownerHeaders(env, new Date());
    const created = await api.fetch('/admin/clients', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        firstName: 'Fixture',
        lastName: 'Portrait',
        email: recipient,
        sessionTypeId: SERVICE_CATEGORY_IDS.family,
      }),
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const operationId = crypto.randomUUID();
    const barrier = (action: string) =>
      tester.fetch('/write-barrier/' + action, {
        method: 'POST',
        body: JSON.stringify({ operationId }),
      });
    const arm = await barrier('hold');
    const clientPath = '/admin/clients/' + id;
    const detail = (await (await api.fetch(clientPath, { headers })).json()) as {
      sharingRevision: string;
    };
    let saved = false;
    const editing = api
      .fetch(clientPath, {
        method: 'PUT',
        headers: { ...headers, 'X-Rehearsal-Operation': operationId },
        body: JSON.stringify({
          firstName: 'Fixture',
          lastName: 'Portrait',
          email: recipient,
          sessionTypeId: SERVICE_CATEGORY_IDS.family,
          expectedRevision: detail.sharingRevision,
          sessionDate: '2027-01-03',
        }),
      })
      .then((reply) => {
        saved = reply.ok;
        return reply;
      });
    try {
      await expect.poll(async () => saved || (await barrier('held')).status === 204).toBe(true);
      expect(
        (
          (await (await api.fetch(clientPath, { headers })).json()) as {
            sessionDate: string | null;
          }
        ).sessionDate,
      ).toBeNull();
      expect(arm.status).toBe(204);
      expect.soft(await status()).toMatchObject({ status: 200, body: { writes: { active: 1 } } });
      expect(
        (
          await env.REHEARSAL_MAILBOX.fetch('https://fixture.invalid/write-barrier/release', {
            method: 'POST',
            headers: scoped,
            body: JSON.stringify({ operationId }),
          })
        ).status,
      ).toBe(404);
    } finally {
      await barrier('release');
    }
    expect((await editing).status).toBe(200);
    expect(await status()).toMatchObject({ status: 200, body: { writes: { active: 0 } } });
    expect(env.RELEASE_TARGET).toBe(configs.api.name);
    expect(configs.api).toHaveProperty('version_metadata.binding', 'RELEASE_VERSION');
    expect(
      await (await api.fetch(clientPath + '/session-share', { headers })).json(),
    ).toMatchObject({
      sharingEnabled: true,
    });
    expect((await barrier('release')).status).toBe(409);
    const message = { subject: 'Fixture', body: 'Synthetic delivery' };
    const deliver = () =>
      api.fetch('/admin/clients/' + id + '/emails', {
        method: 'POST',
        headers,
        body: JSON.stringify(message),
      });
    expect((await deliver()).status).toBe(502);
    const subscription = await tester.fetch('/subscribe', {
      method: 'POST',
      body: JSON.stringify({ recipient }),
    });
    expect(subscription.status).toBe(200);
    const reader = subscription.body!.getReader();
    try {
      expect(new TextDecoder().decode((await reader.read()).value)).toBe('\n');
      expect((await deliver()).status).toBe(201);
      let payload = '';
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        payload += decoder.decode(value, { stream: true });
      }
      const mail = JSON.parse(payload + decoder.decode());
      expect(mail.to === recipient && mail.body === message.body).toBe(true);
    } finally {
      await reader.cancel();
    }
    expect((await deliver()).status).toBe(502);
  } finally {
    await server.close();
    const owned = await realpath(directory);
    assert(
      dirname(owned) === parent && basename(owned).startsWith('ri-binding-test-'),
      'Unexpected test directory.',
    );
    await rm(owned, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  }
}, 90000);
