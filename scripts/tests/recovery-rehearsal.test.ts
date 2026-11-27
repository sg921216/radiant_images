import { expect, test } from 'vitest';
import { recoveryConfig, questionnaireConfig } from '../cloudflare-recovery-rehearsal/config';
import proxy from '../cloudflare-recovery-rehearsal/proxy';

test('the standalone questionnaire observer binds only the selected disposable D1 over loopback', () => {
  const run = '20261126-aa0001';
  const base = recoveryConfig(run, '11111111-1111-4111-8111-111111111111');
  const observed = questionnaireConfig(base, '/private/matched-questionnaire.ts');
  expect(observed).toMatchObject({
    main: '/private/matched-questionnaire.ts',
    workers_dev: false,
    preview_urls: false,
    routes: [],
    d1_databases: [{ binding: 'DB', database_id: base.d1_databases[0]!.database_id, remote: true }],
    dev: { ip: '127.0.0.1', port: 8797 },
    vars: {
      REHEARSAL_TARGET: 'disposable-recovery',
      REHEARSAL_RUN: run,
      OWNER_ALLOWLIST: 'owner@example.invalid',
    },
    observability: { enabled: false },
  });
  for (const binding of ['r2_buckets', 'triggers', 'durable_objects', 'services']) {
    expect(Object.hasOwn(observed, binding)).toBe(false);
  }
});

test('the local capacity observer counts media, manifests, outstanding deletion receipts and envelope bytes once per stored object', async () => {
  const bucket = (objects: { key: string; size: number }[]) => ({
    list: async ({ cursor }: { cursor?: string }) =>
      cursor
        ? { objects: objects.slice(1), truncated: false }
        : { objects: objects.slice(0, 1), cursor: 'next', truncated: true },
  });
  const env = {
    MEDIA: bucket([
      { key: 'originals/fixture/source', size: 2 },
      { key: 'images/fixture/card.webp', size: 3 },
    ]),
    RECOVERY: bucket([
      { key: 'backups/fixture.json', size: 100 },
      { key: 'media-recovery/fixture/full.webp', size: 4 },
      { key: 'media-recovery/fixture/manifest.json', size: 7 },
      { key: 'client-deletions/fixture.json', size: 11 },
      { key: 'deletion-ledger/head.json', size: 13 },
    ]),
  } as unknown as Parameters<typeof proxy.fetch>[1];
  const res = await proxy.fetch(new Request('http://127.0.0.1/footprint'), env);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    objects: 7,
    bytes: 140,
    liveMedia: 5,
    envelopes: 100,
    privateMedia: 4,
    manifests: 7,
    receipts: 11,
    other: 13,
  });
});

test('recovery rehearsal isolates its private resources and accelerated cron from production', () => {
  const config = recoveryConfig('20261114-abc123', '11111111-1111-4111-8111-111111111111');
  expect(config).toMatchObject({
    name: 'radiant-recovery-20261114-abc123',
    main: expect.stringMatching(/cloudflare-recovery-rehearsal[\\/]worker\.ts$/),
    workers_dev: false,
    preview_urls: false,
    routes: [],
    triggers: { crons: ['* * * * *'] },
    r2_buckets: [
      { binding: 'MEDIA', bucket_name: 'radiant-recovery-20261114-abc123-media' },
      { binding: 'RECOVERY', bucket_name: 'radiant-recovery-20261114-abc123-recovery' },
    ],
  });
  expect(() => recoveryConfig('production', '11111111-1111-4111-8111-111111111111')).toThrow();
  expect(() => recoveryConfig('20261114-abc123', '------------------------------------')).toThrow();
});

test('a post-migration rehearsal carries its own clock scope and forwards the named bookmark through the loopback proxy', async () => {
  const config = recoveryConfig('20261126-aa0001', '11111111-1111-4111-8111-111111111111');
  expect
    .soft(config.vars)
    .toMatchObject({ REHEARSAL_TARGET: 'disposable-recovery', REHEARSAL_RUN: '20261126-aa0001' });
  let observed: unknown;
  const request = new Request('http://127.0.0.1:8797/v1-bookmark', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Rehearsal-Run': '20261126-aa0001' },
    body: JSON.stringify({ action: 'prepare', bookmark: 'synthetic-point' }),
  });
  const bindings = {
    TARGET: {
      fetch: async (r: Request) => {
        observed = [r.headers.get('X-Rehearsal-Run'), await r.json()];
        return Response.json({ ok: true });
      },
    },
  } as unknown as Parameters<typeof proxy.fetch>[1];
  expect.soft((await proxy.fetch(request, bindings)).status).toBe(200);
  expect(observed).toEqual(['20261126-aa0001', { action: 'prepare', bookmark: 'synthetic-point' }]);
});

test('the loopback observer forwards the private questionnaire case only by POST', async () => {
  const origin = 'http://127.0.0.1:8797';
  const run = '20261126-aa0001';
  const seen: string[] = [];
  const bindings = {
    TARGET: {
      fetch: async (request: Request) => {
        seen.push(new URL(request.url).pathname);
        expect(request.headers.get('X-Rehearsal-Run')).toBe(run);
        expect(request.headers.get('Authorization')).toBe('Bearer synthetic-owner');
        expect(await request.json()).toEqual({ caseId: 'submitted' });
        return Response.json({ ok: true, caseId: 'submitted' });
      },
    },
  } as unknown as Parameters<typeof proxy.fetch>[1];
  for (const path of [
    '/questionnaire/private-token',
    '/admin/clients/private-id',
    '/questionnaire-check',
  ]) {
    expect((await proxy.fetch(new Request(origin + path), bindings)).status).toBe(404);
  }
  const response = await proxy.fetch(
    new Request(origin + '/questionnaire-check', {
      method: 'POST',
      headers: { 'X-Rehearsal-Run': run, Authorization: 'Bearer synthetic-owner' },
      body: JSON.stringify({ caseId: 'submitted' }),
    }),
    bindings,
  );
  expect(response.status).toBe(200);
  expect(seen).toEqual(['/questionnaire-check']);
});
