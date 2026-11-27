import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { v1BootstrapSchema } from '@radiant/shared';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';
import { createApp } from '../src';
import { seedLocalDatabase } from '../src/db/seedData';
import { ownerHeaders } from './helpers/owner';
import { contract } from './helpers/app';
import { assertContract } from './helpers/contracts';

const now = () => new Date('2026-11-13T12:00:00Z');
beforeEach(() => seedLocalDatabase(env.DB, true));

test.each([
  ['/public/bootstrap', 'public'],
  ['/admin/gallery', 'gallery'],
  ['/admin/clients?q=Synthetic', 'clients'],
])('the front Worker delegates %s while preserving the streamed response', async (path, key) => {
  const forward = vi.fn(
    async (_request: Request) =>
      new Response('synthetic streamed result', {
        headers: { 'X-Bulk-Read': 'delegated', 'Cache-Control': 'no-store' },
      }),
  );
  const getByName = vi.fn(() => ({ fetch: forward, publicBootstrap: forward }));
  const namespace = new Proxy(env.BULK_READS, {
    get(target, property) {
      return property === 'getByName' ? getByName : Reflect.get(target, property);
    },
  });
  const app = createApp({ now, fetch }, true);
  const response = await app.request(
    path,
    { headers: await ownerHeaders(env, now()) },
    {
      ...env,
      BULK_READS: namespace,
    },
  );
  expect(response.headers.get('X-Bulk-Read')).toBe('delegated');
  expect(await response.text()).toBe('synthetic streamed result');
  expect(getByName).toHaveBeenCalledWith(key);
  expect(new URL(forward.mock.calls[0]![0]!.url).pathname).toBe(path!.split('?')[0]);
  expect(new URL(forward.mock.calls[0]![0]!.url).search).toBe(
    path!.includes('?') ? '?q=Synthetic' : '',
  );
});

test('missing owner access and restore mode stop reads before delegation', async () => {
  const getByName = vi.fn();
  const namespace = new Proxy(env.BULK_READS, {
    get(target, property) {
      return property === 'getByName' ? getByName : Reflect.get(target, property);
    },
  });
  const target = { ...env, BULK_READS: namespace };
  const app = createApp({ now, fetch }, true);
  expect((await app.request('/admin/clients', {}, target)).status).toBe(401);
  await env.DB.prepare('UPDATE lifecycle_state SET restore_status=1 WHERE id=1').run();
  expect((await app.request('/public/bootstrap', {}, target)).status).toBe(503);
  expect(getByName).not.toHaveBeenCalled();
});

test.each(['/public/bootstrap', '/public/001/bootstrap', '/public/v1/bootstrap'])(
  'the front Worker preserves the shared cache policy only for successful reads of %s',
  async (path) => {
    const app = createApp({ now, fetch }, true);
    for (const method of ['GET', 'HEAD']) {
      const success = await app.request(path, { method }, env);
      expect(success.status).toBe(200);
      expect(success.headers.get('Cache-Control')).toBe(
        'public, max-age=0, s-maxage=20, must-revalidate',
      );
      await success.arrayBuffer();
    }
    await env.DB.prepare('UPDATE lifecycle_state SET restore_status=1 WHERE id=1').run();
    const maintenance = await app.request(path, {}, env);
    expect(maintenance.status).toBe(503);
    expect(maintenance.headers.get('Cache-Control')).toBe('no-store');
  },
);

test('anonymous public reads share only their own representation for at most twenty seconds', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now().getTime());
  onTestFinished(() => clock.mockRestore());
  const app = createApp({ now, fetch }, true);
  const read = (path: string, init?: RequestInit) => app.request(path, init, env);
  const path = '/public/v1/bootstrap';
  const first = await read(path);
  expect(first.status).toBe(200);
  const original = await first.text();
  await env.DB.prepare(
    "UPDATE site_config SET public_contact_email='changed@example.invalid' WHERE id=1",
  ).run();
  clock.mockReturnValue(now().getTime() + 19_999);
  const warm = await read(path);
  expect(warm.headers.get('Cache-Status')).toContain('hit');
  expect(warm.headers.get('Age')).toBe('20');
  expect(warm.headers.get('X-Request-Id')).not.toBe(first.headers.get('X-Request-Id'));
  expect(await warm.text()).toBe(original);
  expect(await (await read('/public/001/bootstrap')).text()).toContain('changed@example.invalid');
  expect(await (await read('/public/bootstrap')).text()).toContain('changed@example.invalid');
  expect(
    (
      await env.BULK_READS.getByName('public').publicBootstrap(
        new Request('https://api.example.invalid/admin/clients'),
      )
    ).status,
  ).toBe(404);
  expect(await (await read(path, { headers: { 'Cache-Control': 'no-store' } })).text()).toContain(
    'changed@example.invalid',
  );
  await env.DB.prepare('UPDATE lifecycle_state SET restore_status=1 WHERE id=1').run();
  expect((await read(path)).status).toBe(503);
  await env.DB.prepare('UPDATE lifecycle_state SET restore_status=0 WHERE id=1').run();
  clock.mockReturnValue(now().getTime() + 20_000);
  const expired = await read(path);
  expect(expired.headers.get('Cache-Status') ?? '').not.toContain('hit');
  expect(await expired.text()).toContain('changed@example.invalid');
});

test('the real read object rechecks auth/restore state and returns fresh contract-valid data', async () => {
  const stub = env.BULK_READS.getByName('real-read-checks');
  const read = async (path: string, headers?: HeadersInit) => {
    const response = await stub.fetch('https://api.rehearsal.invalid' + path, {
      headers: headers ?? {},
    });
    await assertContract(contract, path, 'get', response);
    return response;
  };
  expect((await read('/admin/gallery')).status).toBe(401);
  const headers = await ownerHeaders(env, new Date());
  expect(await (await read('/admin/gallery', headers)).json()).toEqual([]);
  expect(await (await read('/admin/clients', headers)).json()).toEqual([]);
  const first = await (
    await read('/public/bootstrap')
  ).json<{ config: { publicContactEmail: string } }>();
  expect(first.config.publicContactEmail).toBe('hello@example.invalid');
  await env.DB.prepare(
    "UPDATE site_config SET public_contact_email='fresh@example.invalid' WHERE id=1",
  ).run();
  const next = await (
    await read('/public/bootstrap')
  ).json<{ config: { publicContactEmail: string } }>();
  expect(next.config.publicContactEmail).toBe('fresh@example.invalid');
  await env.DB.prepare("UPDATE sessions SET owner_email='removed@example.invalid'").run();
  expect((await read('/admin/clients', headers)).status).toBe(403);
  const head = await stub.fetch('https://api.rehearsal.invalid/public/bootstrap', {
    method: 'HEAD',
  });
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  expect(
    (await stub.fetch('https://api.rehearsal.invalid/admin/gallery', { method: 'POST' })).status,
  ).toBe(404);
  expect((await stub.fetch('https://api.rehearsal.invalid/pricing')).status).toBe(404);
  await env.DB.prepare('UPDATE lifecycle_state SET restore_status=1 WHERE id=1').run();
  expect((await read('/public/bootstrap')).status).toBe(503);
});

test('the bounded public read object observes an ordered publication and its withdrawal', async () => {
  const id = '01K00000000000000000000077';
  await env.DB.prepare(
    "INSERT INTO testimonials(id,quote,attribution,sort_order,permission_confirmed_at) VALUES (?,'Synthetic review','Studio trial',0,?)",
  )
    .bind(id, now().toISOString())
    .run();
  const reader = env.BULK_READS.getByName('discovery-reads');
  for (const published of [true, false]) {
    if (!published) await env.DB.prepare('DELETE FROM testimonials WHERE id=?').bind(id).run();
    const response = await reader.fetch('https://api.rehearsal.invalid/public/v1/bootstrap');
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      'public, max-age=0, s-maxage=20, must-revalidate',
    );
    const body = v1BootstrapSchema.parse(await response.json());
    expect(body.testimonials.map((q) => q.id)).toEqual(published ? [id] : []);
  }
});

test('eight in-flight reads allow the five-request profile, reject excess work, and recover after failures', async () => {
  await runInDurableObject(env.BULK_READS.getByName('admission-check'), async (instance) => {
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    Reflect.set(instance, 'execute', async () => {
      await barrier;
      throw new Error('synthetic_read_failure');
    });
    const request = () => new Request('https://api.rehearsal.invalid/public/bootstrap');
    const pending = Promise.allSettled(Array.from({ length: 8 }, () => instance.fetch(request())));
    const busy = await instance.fetch(request());
    expect(busy.status).toBe(503);
    expect(busy.headers.get('Retry-After')).toBe('2');
    await assertContract(contract, '/public/bootstrap', 'get', busy);
    release();
    expect((await pending).every((result) => result.status === 'rejected')).toBe(true);
    Reflect.set(instance, 'execute', async () => new Response('recovered'));
    expect(await (await instance.fetch(request())).text()).toBe('recovered');
  });
});
