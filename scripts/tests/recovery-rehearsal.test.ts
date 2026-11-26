import { expect, test } from 'vitest';
import { recoveryConfig } from '../cloudflare-recovery-rehearsal/config';
import proxy from '../cloudflare-recovery-rehearsal/proxy';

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
