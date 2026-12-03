import { expect, test } from 'vitest';
import { createTestHarness } from 'wrangler';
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
});

test('the rehearsal API delivers once through its private binding and only the runner sets the proof clock', async () => {
  const scope = { target: 'private-candidate', run: 'binding-test' };
  const recipient = 'portrait@example.invalid';
  const web = 'https://web.example.invalid';
  const configs = rehearsalConfigs(
    scope,
    crypto.randomUUID(),
    [recipient],
    web,
    'https://api.example.invalid',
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
