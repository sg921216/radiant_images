import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { createApp } from './helpers/app';
import { seedLocalDatabase } from '../src/db/seedData';
import { ownerHeaders } from './helpers/owner';
import type { PricingRevision, PublicBootstrap } from '@radiant/shared';
const now = () => new Date('2026-11-13T12:00:00.000Z');
beforeEach(() => seedLocalDatabase(env.DB, true));
const app = () => createApp({ now, fetch: async () => new Response('', { status: 503 }) });
async function pricingHeaders() {
  const owner = await ownerHeaders(env);
  const current = await app().request('/admin/pricing', { headers: owner }, env);
  expect(current.status).toBe(200);
  // The 001 reader omits the tag. Use one shared, valid tag to exercise its writer.
  return { ...owner, 'If-Match': current.headers.get('etag') ?? `"${'1'.repeat(32)}"` };
}
const draft = (name: string) => ({
  packages: (['maternity', 'newborn', 'family'] as const).map((shootType) => ({
    shootType,
    sortOrder: 0,
    name: `${name} ${shootType}`,
    priceCents: 32500,
    description: 'Synthetic package',
    inclusions: ['A planning conversation'],
  })),
});
test('publication assigns IDs to an ID-free draft and shares one complete revision with bootstrap and admin', async () => {
  const headers = await pricingHeaders();
  const response = await app().request(
    '/admin/pricing',
    { method: 'PUT', headers, body: JSON.stringify(draft('New')) },
    env,
  );
  expect(response.status).toBe(200);
  const saved = (await response.json()) as PricingRevision;
  expect(saved.packages).toHaveLength(3);
  expect(new Set(saved.packages.map((p) => p.id)).size).toBe(3);
  for (const p of saved.packages) expect(p.id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  const publicResponse = await app().request('/pricing', {}, env);
  expect(publicResponse.status).toBe(200);
  expect(await publicResponse.json()).toEqual(saved);
  expect(
    ((await (await app().request('/public/bootstrap', {}, env)).json()) as PublicBootstrap).pricing,
  ).toEqual(saved);
  expect(await (await app().request('/admin/pricing', { headers }, env)).json()).toEqual(saved);
  expect((await env.DB.prepare('SELECT * FROM pricing_revisions').all()).results).toHaveLength(2);
});
test('missing shoot type, negative price and duplicate sort order are rejected without changing publication', async () => {
  const headers = await pricingHeaders();
  const before = await env.DB.prepare('SELECT * FROM pricing_publication').first();
  for (const packages of [
    draft('Missing').packages.slice(1),
    draft('Invalid').packages.map((p) => ({ ...p, priceCents: -1 })),
    [
      ...draft('Duplicate').packages,
      { ...draft('Duplicate').packages[0]!, name: 'Another package' },
    ],
  ])
    expect(
      (
        await app().request(
          '/admin/pricing',
          { method: 'PUT', headers, body: JSON.stringify({ packages }) },
          env,
        )
      ).status,
    ).toBe(400);
  expect(await env.DB.prepare('SELECT * FROM pricing_publication').first()).toEqual(before);
});
test('two equal-time pricing saves with the same reviewed tag publish exactly one complete revision', async () => {
  const headers = await pricingHeaders();
  const instance = app();
  const responses = await Promise.all(
    ['First', 'Second'].map((name) =>
      instance.request(
        '/admin/pricing',
        { method: 'PUT', headers, body: JSON.stringify(draft(name)) },
        env,
      ),
    ),
  );
  expect(responses.map((r) => r.status).sort()).toEqual([200, 412]);
  const winningIndex = responses.findIndex((r) => r.status === 200);
  const saved = (await responses[winningIndex]!.json()) as PricingRevision;
  const candidates = ['First', 'Second'];
  expect(saved.packages.map(({ id: _id, ...fields }) => fields)).toEqual(
    draft(candidates[winningIndex]!).packages,
  );
  const current = (await (await instance.request('/pricing', {}, env)).json()) as PricingRevision;
  expect(current).toEqual(saved);
  expect(
    await env.DB.prepare('SELECT current_revision_id FROM pricing_publication').first(
      'current_revision_id',
    ),
  ).toBe(saved.revisionId);
  expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM pricing_revisions').first('n')).toBe(2);
  const successCount = () =>
    env.DB.prepare(
      "SELECT COUNT(*) AS n FROM audit_events WHERE action='pricing.published' AND outcome='ok'",
    ).first('n');
  expect(await successCount()).toBe(1);
  const reviewed = await instance.request('/admin/pricing', { headers }, env);
  expect(await reviewed.json()).toEqual(saved);
  const freshTag = reviewed.headers.get('etag');
  expect(freshTag).toMatch(/^"[0-9a-f]{32}"$/);
  expect(freshTag).not.toBe(headers['If-Match']);
  const retry = await instance.request(
    '/admin/pricing',
    {
      method: 'PUT',
      headers: { ...headers, 'If-Match': freshTag! },
      body: JSON.stringify(draft(candidates[1 - winningIndex]!)),
    },
    env,
  );
  expect(retry.status).toBe(200);
  expect(await successCount()).toBe(2);
});
test('pointer update failure rolls back the revision and every package', async () => {
  const headers = await pricingHeaders();
  const before = await env.DB.prepare('SELECT * FROM pricing_publication').first();
  await env.DB.exec(
    "CREATE TRIGGER fail_publication BEFORE UPDATE ON pricing_publication BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;",
  );
  expect(
    (
      await app().request(
        '/admin/pricing',
        { method: 'PUT', headers, body: JSON.stringify(draft('Failure')) },
        env,
      )
    ).status,
  ).toBe(500);
  expect(await env.DB.prepare('SELECT * FROM pricing_publication').first()).toEqual(before);
  expect((await env.DB.prepare('SELECT * FROM pricing_revisions').all()).results).toHaveLength(1);
  expect((await env.DB.prepare('SELECT * FROM pricing_packages').all()).results).toHaveLength(3);
});

test('duplicate positions within a service are a field error and preserve the reviewed publication', async () => {
  const headers = await pricingHeaders();
  const instance = app();
  const get = () => instance.request('/admin/pricing', { headers }, env);
  const before = await get();
  const old = await before.json();
  const input = draft('Studio');
  const put = (packages: typeof input.packages) =>
    instance.request(
      '/admin/pricing',
      { method: 'PUT', headers, body: JSON.stringify({ packages }) },
      env,
    );
  const response = await put([...input.packages, { ...input.packages[0]!, name: 'Second option' }]);
  expect(response.status).toBe(400);
  const { error } = await response.json<{ error: { fields: Record<string, string> } }>();
  expect(Object.keys(error.fields ?? {}).some((key) => key.startsWith('packages'))).toBe(true);
  const next = await get();
  expect(next.headers.get('etag') === before.headers.get('etag')).toBe(true);
  expect(await next.json()).toEqual(old);
  expect(
    await env.DB.prepare(
      "SELECT count(*) AS n FROM audit_events WHERE action='pricing.published' AND outcome='ok'",
    ).first('n'),
  ).toBe(0);
  expect((await put(input.packages)).status).toBe(200);
});
