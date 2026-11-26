import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { createApp } from './helpers/app';
import { seedLocalDatabase } from '../src/db/seedData';
import { bootstrapSchema, v1BootstrapSchema } from '@radiant/shared';
import { createApp as createApi } from '../src';
import type { Env } from '../src/env';
import fixture from '../../../e2e/fixtures/recovered-publication.json';

const fixedFamilyId = '01K00000000000000000000003';
const { withdrawn: firstPhoto, approved: secondPhoto } = fixture.photos;
type Publication = {
  gallery: { id: string; tag?: string; categoryId?: string | null }[];
  home: { heroImageId: string | null; homeIntroMd: string; serviceArea: string };
  categories: { id: string; name: string; serviceKey: string | null }[];
  testimonials: unknown[];
  socialLinks: unknown[];
  pageDescriptions: Record<string, string>;
};
function addPhoto(photo: typeof firstPhoto) {
  return env.DB.prepare(
    "INSERT INTO gallery_images (id,category_id,alt_text,sort_order,width,height,original_width,original_height,original_bytes,original_mime) VALUES (?,?,?,?,3,3,3,3,40,'image/webp')",
  ).bind(photo.id, fixedFamilyId, photo.altText, photo.sortOrder);
}
test('the three bootstrap publications retain their own shape on alternating warm reads', async () => {
  await seedLocalDatabase(env.DB, true);
  const api = createApi();
  const paths = ['/public/bootstrap', '/public/001/bootstrap', '/public/v1/bootstrap'];
  for (const withPhoto of [false, true]) {
    if (withPhoto) await addPhoto(firstPhoto).run();
    for (const path of [...paths, ...[...paths].reverse()]) {
      const reply = await api.request(path, {}, env);
      expect(reply.status, path).toBe(200);
      expect(reply.headers.get('Cache-Control')).toBe(
        'public, max-age=0, s-maxage=20, must-revalidate',
      );
      const body = await reply.json<Publication>();
      const expected = withPhoto && path !== paths[0] ? [firstPhoto.id] : [];
      expect(
        body.gallery.map((p) => p.id),
        path,
      ).toEqual(expected);
      if (path !== '/public/v1/bootstrap') {
        expect(bootstrapSchema.safeParse(body).success).toBe(true);
        if (expected.length) expect(body.gallery[0]?.tag).toBe('family');
        continue;
      }
      expect(Object.keys(body).sort()).toEqual(
        [
          'banner',
          'config',
          'pages',
          'faq',
          'pricing',
          'gallery',
          'home',
          'testimonials',
          'categories',
          'socialLinks',
          'pageDescriptions',
        ].sort(),
      );
      expect(body.categories.map((c) => [c.serviceKey, c.id])).toEqual(
        ['maternity', 'newborn', 'family'].map((key, i) => [
          key,
          `01K0000000000000000000000${i + 1}`,
        ]),
      );
      expect(body.home.heroImageId).toBeNull();
      expect(body.home.homeIntroMd.trim().length).toBeGreaterThan(0);
      expect(body.home.serviceArea.trim().length).toBeGreaterThan(0);
      expect(body.testimonials).toEqual([]);
      expect(body.socialLinks).toEqual([]);
      expect(Object.keys(body.pageDescriptions).sort()).toEqual([
        'about',
        'contact',
        'family',
        'faq',
        'home',
        'maternity',
        'newborn',
        'portfolio',
      ]);
      if (expected.length) expect(body.gallery[0]?.categoryId).toBe(fixedFamilyId);
    }
  }
});

test('discovery projects published photographs, category flags and approved quotes in owner order', async () => {
  await seedLocalDatabase(env.DB, true);
  const custom = [
    '01K00000000000000000000071',
    '01K00000000000000000000072',
    '01K00000000000000000000073',
  ];
  await env.DB.batch([
    ...custom.map((id, i) =>
      env.DB.prepare(
        'INSERT INTO categories(id,name,normalized_name,sort_order,show_in_portfolio,offer_for_inquiries) VALUES (?,?,?,?,?,?)',
      ).bind(id, 'Studio ' + i, 'studio ' + i, 10 + i, Number(i === 0), Number(i === 1)),
    ),
    addPhoto(secondPhoto),
    addPhoto(firstPhoto),
    env.DB.prepare('UPDATE gallery_images SET category_id=NULL WHERE id=?').bind(firstPhoto.id),
    env.DB.prepare('UPDATE site_content SET hero_image_id=? WHERE id=1').bind(firstPhoto.id),
    ...Object.values(fixture.testimonials)
      .reverse()
      .map((q) =>
        env.DB.prepare(
          'INSERT INTO testimonials (id,quote,attribution,sort_order,permission_confirmed_at) VALUES (?,?,?,?,?)',
        ).bind(q.id, q.quote, q.attribution, q.sortOrder, '2026-11-26T00:00:00.000Z'),
      ),
  ]);
  await env.MEDIA.put('originals/' + firstPhoto.id + '/source', 'private storage fixture', {
    customMetadata: { permission: 'studio-only fixture metadata' },
  });
  const read = async () => {
    const response = await createApi().request('/public/v1/bootstrap', {}, env);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      'public, max-age=0, s-maxage=20, must-revalidate',
    );
    const wire = await response.json();
    const body = v1BootstrapSchema.parse(wire);
    expect(wire).toEqual(body);
    return body;
  };
  const data = await read();
  expect(data.home.heroImageId).toBe(firstPhoto.id);
  expect(data.gallery.map((p) => p.id)).toEqual([firstPhoto.id, secondPhoto.id]);
  const photo = data.gallery[0]!;
  expect(Object.keys(photo).sort()).toEqual(
    ['id', 'categoryId', 'altText', 'sortOrder', 'width', 'height', 'urls'].sort(),
  );
  expect(photo.categoryId).toBeNull();
  expect(photo.urls).toEqual(
    Object.fromEntries(
      ['full', 'card', 'thumb'].map((v) => [v, env.API_ORIGIN + '/images/' + photo.id + '/' + v]),
    ),
  );
  expect(
    data.categories
      .filter((c) => custom.includes(c.id))
      .map((c) => [c.id, c.showInPortfolio, c.offerForInquiries]),
  ).toEqual([
    [custom[0], true, false],
    [custom[1], false, true],
  ]);
  expect(data.testimonials).toEqual(Object.values(fixture.testimonials));
  await env.DB.batch([
    env.DB.prepare('UPDATE site_content SET hero_image_id=NULL WHERE id=1'),
    env.DB.prepare('DELETE FROM gallery_images WHERE id=?').bind(firstPhoto.id),
    env.DB.prepare('DELETE FROM testimonials WHERE id=?').bind(fixture.testimonials.withdrawn.id),
  ]);
  const after = await read();
  expect(after.home.heroImageId).toBeNull();
  expect(after.gallery.map((p) => p.id)).toEqual([secondPhoto.id]);
  expect(after.testimonials).toEqual([fixture.testimonials.approved]);
});

test.each(['read before commit', 'read after commit'] as const)(
  'one D1 publication snapshot survives a simultaneous hero replacement (%s)',
  async (ordering) => {
    await seedLocalDatabase(env.DB, true);
    const api = createApi();
    const path = '/public/v1/bootstrap';
    expect((await api.request(path, {}, env)).status).toBe(200);
    await env.DB.batch([
      addPhoto(firstPhoto),
      addPhoto(secondPhoto),
      env.DB.prepare('UPDATE site_content SET hero_image_id=? WHERE id=1').bind(firstPhoto.id),
    ]);
    let batches = 0;
    let start!: () => void;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const delayed = new Proxy(env.DB, {
      get(target, property) {
        if (property === 'batch')
          return async (statements: D1PreparedStatement[]) => {
            batches++;
            const early =
              ordering === 'read before commit' ? await target.batch(statements) : undefined;
            start();
            await released;
            return early ?? target.batch(statements);
          };
        const member = Reflect.get(target, property);
        return typeof member === 'function' ? member.bind(target) : member;
      },
    });
    const request = api.request(path, {}, { ...env, DB: delayed } satisfies Env);
    try {
      expect(
        await Promise.race([started.then(() => true), Promise.resolve(request).then(() => false)]),
      ).toBe(true);
      await env.DB.batch([
        env.DB.prepare('UPDATE site_content SET hero_image_id=? WHERE id=1').bind(secondPhoto.id),
        env.DB.prepare('DELETE FROM gallery_images WHERE id=?').bind(firstPhoto.id),
      ]);
    } finally {
      release();
    }
    const response = await request;
    expect(response.status).toBe(200);
    const data = await response.json<Publication>();
    const before = ordering === 'read before commit';
    expect(data.home.heroImageId).toBe(before ? firstPhoto.id : secondPhoto.id);
    expect(data.gallery.map((p) => p.id)).toEqual(
      before ? [firstPhoto.id, secondPhoto.id] : [secondPhoto.id],
    );
    expect(batches).toBe(1);
  },
);
test('bootstrap projects only public settings and one current pricing revision', async () => {
  await seedLocalDatabase(env.DB, true);
  const response = await createApp().request('/public/bootstrap', {}, env);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(bootstrapSchema.safeParse(body).success).toBe(true);
  const text = JSON.stringify(body);
  expect(text).toContain('hello@example.invalid');
  expect(text).not.toContain('inquiries@example.invalid');
  expect(text).not.toContain('owner@example.invalid');
  expect(response.headers.get('Cache-Control')).toBe(
    'public, max-age=0, s-maxage=20, must-revalidate',
  );
});
test('only published image variants can be read, never originals or recovery objects', async () => {
  await seedLocalDatabase(env.DB, true);
  const id = '01K00000000000000000000001';
  const variants = ['full', 'card', 'thumb'] as const;
  for (const variant of variants) {
    await env.MEDIA.put(`images/${id}/${variant}.webp`, `synthetic-${variant}`);
  }
  await env.MEDIA.put(`originals/${id}/source`, 'synthetic-private');
  const app = createApp();
  expect((await app.request(`/images/${id}/full`, {}, env)).status).toBe(404);
  await env.DB.prepare(
    "INSERT INTO gallery_images (id,category_id,alt_text,sort_order,width,height,original_mime,original_bytes,original_width,original_height) VALUES (?,'01K00000000000000000000003','A synthetic family portrait',0,1,1,'image/png',1,1,1)",
  )
    .bind(id)
    .run();
  const bootstrap = await app.request('/public/001/bootstrap', {}, env);
  expect(bootstrap.status).toBe(200);
  const { gallery } = bootstrapSchema.parse(await bootstrap.json());
  const photo = gallery.find((entry) => entry.id === id);
  expect(photo).toBeDefined();
  for (const variant of variants) {
    const url = photo!.urls[variant];
    expect(url).toBe(`${env.API_ORIGIN}/images/${id}/${variant}`);
    const image = await app.request(url, {}, env);
    expect(image.status).toBe(200);
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(
      new TextEncoder().encode(`synthetic-${variant}`),
    );
    expect(image.headers.get('Content-Type')).toBe('image/webp');
  }
  expect((await app.request(`/images/${id}/original`, {}, env)).status).toBe(400);
  await env.DB.prepare('DELETE FROM gallery_images WHERE id=?').bind(id).run();
  expect((await app.request(`/images/${id}/full`, {}, env)).status).toBe(404);
});
