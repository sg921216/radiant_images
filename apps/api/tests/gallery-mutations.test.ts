import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { createApp } from '../src/index';
import { ownerHeaders } from './helpers/owner';

test('front Worker authenticates before forwarding a streaming gallery mutation', async () => {
  const app = createApp(undefined, true);
  expect(
    (await app.request('/admin/gallery', { method: 'POST', body: new FormData() }, env)).status,
  ).toBe(401);
  const headers = await ownerHeaders(env, new Date());
  let forwarded = false;
  const namespace = new Proxy(env.GALLERY_MUTATIONS, {
    get(target, key) {
      if (key === 'getByName')
        return () => ({
          fetch: async (request: Request) => {
            forwarded = true;
            expect(request.bodyUsed).toBe(false);
            return new Response(null, { status: 204 });
          },
        });
      return Reflect.get(target, key);
    },
  });
  const response = await app.request(
    '/admin/gallery',
    { method: 'POST', headers, body: 'synthetic-body' },
    { ...env, GALLERY_MUTATIONS: namespace },
  );
  expect(response.status).toBe(204);
  expect(forwarded).toBe(true);
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
});

test('gallery coordinator bounds concurrent mutations and still enforces owner authorization', async () => {
  const coordinator = env.GALLERY_MUTATIONS.getByName('synthetic-portfolio');
  expect(
    (
      await coordinator.fetch('https://api.rehearsal.invalid/admin/gallery', {
        method: 'POST',
        body: new FormData(),
      })
    ).status,
  ).toBe(401);
  let release!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      release = () => controller.close();
    },
  });
  const pending = coordinator.fetch('https://api.rehearsal.invalid/admin/gallery', {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'multipart/form-data; boundary=synthetic' },
  });
  const second = await coordinator.fetch('https://api.rehearsal.invalid/admin/gallery', {
    method: 'POST',
    body: new FormData(),
  });
  expect(second.status).toBe(429);
  expect(second.headers.get('Retry-After')).toBe('2');
  release();
  expect((await pending).status).toBe(401);
  expect(
    (
      await coordinator.fetch('https://api.rehearsal.invalid/admin/gallery', {
        method: 'POST',
        body: new FormData(),
      })
    ).status,
  ).toBe(401);
});

test('a hero selection shares the removal coordinator and rejects an overlapping delete', async () => {
  const coordinator = env.GALLERY_MUTATIONS.getByName('hero-race');
  const headers = await ownerHeaders(env, new Date());
  const id = '01K00000000000000000000071';
  await env.DB.prepare(
    "INSERT INTO gallery_images(id,category_id,alt_text,sort_order,width,height,original_width,original_height,original_mime,original_bytes) VALUES (?,NULL,'Studio portrait',0,3,3,3,3,'image/webp',40)",
  )
    .bind(id)
    .run();
  const tag = await env.DB.prepare(
    'SELECT home_revision FROM site_content WHERE id=1',
  ).first<string>('home_revision');
  const selection = new TextEncoder().encode(
    JSON.stringify({
      heroImageId: id,
      homeIntroMd: 'Studio introduction',
      serviceArea: 'Studio area',
    }),
  );
  let release!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      release = () => {
        c.enqueue(selection);
        c.close();
      };
    },
  });
  const pending = coordinator.fetch('https://api.rehearsal.invalid/admin/home', {
    method: 'PUT',
    headers: { ...headers, 'If-Match': '"' + tag + '"' },
    body,
  });
  try {
    const refused = await coordinator.fetch('https://api.rehearsal.invalid/admin/gallery/' + id, {
      method: 'DELETE',
      headers,
    });
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('2');
  } finally {
    release();
    expect((await pending).status).toBe(200);
  }
  expect(
    await env.DB.prepare('SELECT hero_image_id FROM site_content WHERE id=1').first(
      'hero_image_id',
    ),
  ).toBe(id);
  expect(
    (
      await coordinator.fetch('https://api.rehearsal.invalid/admin/gallery/' + id, {
        method: 'DELETE',
        headers,
      })
    ).status,
  ).toBe(409);
});

test('the front Worker returns the request ID of the audited coordinated Home save and its busy refusal', async () => {
  const app = createApp(undefined, true),
    headers = await ownerHeaders(env, new Date());
  const read = await app.request('/admin/site-content', { headers }, env);
  const site = await read.json<{ home: unknown; editTags: { home: string } }>();
  const save = (tag: string) =>
    app.request(
      '/admin/home',
      { method: 'PUT', headers: { ...headers, 'If-Match': tag }, body: JSON.stringify(site.home) },
      env,
    );
  const audit = async (r: Response, outcome: string) => {
    expect(
      await env.DB.prepare('SELECT action,outcome FROM audit_events WHERE request_id=?')
        .bind(r.headers.get('X-Request-Id'))
        .all()
        .then((q) => q.results),
    ).toEqual([{ action: 'content.home_saved', outcome }]);
  };
  const saved = await save(site.editTags.home);
  expect(saved.status).toBe(200);
  await audit(saved, 'ok');
  const stale = await save(site.editTags.home);
  expect(stale.status).toBe(412);
  await audit(stale, 'error');
  let release!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      release = () => c.close();
    },
  });
  const pending = env.GALLERY_MUTATIONS.getByName('portfolio').fetch(
    'https://api.rehearsal.invalid/admin/gallery',
    { method: 'POST', body },
  );
  try {
    const busy = await save(saved.headers.get('etag')!);
    expect(busy.status).toBe(429);
    expect(busy.headers.get('retry-after')).toBe('2');
    await audit(busy, 'error');
  } finally {
    release();
    await pending;
  }
});
