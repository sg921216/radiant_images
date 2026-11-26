import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import type { V1Bootstrap } from '@radiant/shared';
import { ownerHeaders } from './helpers/owner';
import { app, id, put, refused, setup, visible } from './helpers/ownerPublication';
type Site = Pick<V1Bootstrap, 'home' | 'pageDescriptions' | 'socialLinks'> & {
  editTags: Record<'home' | 'pageDescriptions' | 'socialLinks', string>;
};
let owner: Record<string, string>;
beforeEach(async () => {
  owner = await setup();
});
async function read() {
  const r = await app.request('/admin/site-content', { headers: owner }, env);
  expect(r.status).toBe(200);
  const site = await r.json<Site>();
  for (const tag of Object.values(site.editTags)) expect(tag).toMatch(/^"[a-f0-9]{32}"$/);
  return site;
}
const profile = (i: number) => ({
  id: id(i),
  label: 'Studio ' + i,
  url: 'https://studio.example.invalid/@josé',
});
const sections = [
  ['home', 'home', 'content.home_saved'],
  ['pageDescriptions', 'page-descriptions', 'content.descriptions_saved'],
  ['socialLinks', 'social-links', 'content.social_saved'],
] as const;
test('three disjoint writes can publish concurrently and a stale retry cannot replace any section', async () => {
  const before = await read(),
    fields = {
      home: { heroImageId: null, homeIntroMd: 'x'.repeat(1200), serviceArea: 'y'.repeat(200) },
      pageDescriptions: {
        ...before.pageDescriptions,
        home: 'h'.repeat(50),
        about: 'a'.repeat(160),
      },
      socialLinks: Array.from({ length: 8 }, (_, i) => ({
        ...profile(i),
        label: i === 0 ? 'x'.repeat(40) : 'y',
      })).reverse(),
    };
  const results = await Promise.all(
    sections.map(([key, path]) => put(path, fields[key], before.editTags[key], owner)),
  );
  expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
  const saved = await read(),
    visitor = await visible();
  for (const [i, [key, path, action]] of sections.entries()) {
    expect(await results[i]!.json()).toEqual(saved[key]);
    expect(saved[key]).toEqual(visitor[key]);
    expect(saved.editTags[key]).not.toBe(before.editTags[key]);
    await refused(await put(path, fields[key], before.editTags[key], owner), 412, action);
  }
  expect(saved.socialLinks.map((p) => p.id)).toEqual(fields.socialLinks.map((p) => p.id));
  expect(saved.socialLinks[0]?.url).toBe('https://studio.example.invalid/@jos%C3%A9');
  expect(await read()).toEqual(saved);
});
test('Home copy, hero selection and limits are validated as one section', async () => {
  const before = await read();
  for (const [field, value] of [
    ['homeIntroMd', ''],
    ['homeIntroMd', '  '],
    ['homeIntroMd', 'x'.repeat(1201)],
    ['homeIntroMd', '<b>Studio</b>'],
    ['serviceArea', ' '],
    ['serviceArea', 'x'.repeat(201)],
    ['heroImageId', id(99)],
  ]) {
    const body = { ...before.home, serviceArea: 'Changed area', [field!]: value };
    expect(
      Object.keys(
        await refused(
          await put('home', body, before.editTags.home, owner),
          400,
          'content.home_saved',
        ),
      ),
    ).toContain(field);
    expect(await read()).toEqual(before);
  }
  expect(
    (
      await put(
        'home',
        { ...before.home, homeIntroMd: 'x', serviceArea: 'y' },
        before.editTags.home,
        owner,
      )
    ).status,
  ).toBe(200);
});
test('description validation includes defaults and saved overrides and reports every colliding key', async () => {
  let before = await read();
  const phrase = 'É'.repeat(55);
  const saved = { ...before.pageDescriptions, about: phrase };
  expect(
    (await put('page-descriptions', saved, before.editTags.pageDescriptions, owner)).status,
  ).toBe(200);
  before = await read();
  for (const value of [phrase + ' ', phrase.toLowerCase(), phrase.normalize('NFD')]) {
    const fields = await refused(
      await put(
        'page-descriptions',
        { ...saved, home: value, faq: value },
        before.editTags.pageDescriptions,
        owner,
      ),
      400,
      'content.descriptions_saved',
    );
    expect(Object.keys(fields).sort()).toEqual(['about', 'faq', 'home']);
  }
  const defaultFamily =
    'Browse family portraits and learn about session preparation, family photography packages and how to inquire with Rebekah.';
  const fields = await refused(
    await put(
      'page-descriptions',
      { ...saved, faq: defaultFamily },
      before.editTags.pageDescriptions,
      owner,
    ),
    400,
    'content.descriptions_saved',
  );
  expect(Object.keys(fields).sort()).toEqual(['family', 'faq']);
  for (const home of ['x'.repeat(49), 'x'.repeat(161)])
    await refused(
      await put('page-descriptions', { ...saved, home }, before.editTags.pageDescriptions, owner),
      400,
      'content.descriptions_saved',
    );
  expect(await read()).toEqual(before);
});
test('social link input applies the URL contract and preserves the published footer on errors', async () => {
  let before = await read();
  let p = profile(1);
  for (const url of [
    'https://studio.example.invalid:65535/p',
    'https://studio.example.invalid:8443/p?x=@a#work',
    'https://[2001:db8::1]/p',
    p.url,
  ]) {
    p = { ...p, url };
    expect((await put('social-links', [p], before.editTags.socialLinks, owner)).status).toBe(200);
    before = await read();
    expect(before.socialLinks[0]?.url).toBe(new URL(url).href);
  }
  for (const [list, field] of [
    ...[
      'https://u@studio.invalid/p',
      'https://u:p@studio.invalid/p',
      'https://@studio.invalid/p',
      'https:///p',
      'https://:443/p',
      'http://studio.invalid/p',
      'https://studio.invalid:65536/p',
    ].map((url) => [[{ ...p, url }], '0.url'] as const),
    ...['', ' ', 'x'.repeat(41)].map((label) => [[{ ...p, label }], '0.label'] as const),
    [[p, p], '1.id'],
    [Array.from({ length: 9 }, (_, i) => profile(i)), 'form'],
  ] as const) {
    expect(
      Object.keys(
        await refused(
          await put('social-links', list, before.editTags.socialLinks, owner),
          400,
          'content.social_saved',
        ),
      ),
    ).toContain(field);
    expect(await read()).toEqual(before);
  }
});
test.each([...sections, ['testimonials', 'testimonials', 'content.testimonials_saved'] as const])(
  '%s guards revisions, sessions and audit failure',
  async (key, path, action) => {
    const before = await read(),
      testimonial = key === 'testimonials';
    const readPath = '/admin/' + (testimonial ? 'testimonials' : 'site-content');
    const readTag = async () =>
      (await app.request('/admin/testimonials', { headers: owner }, env)).headers.get('etag')!;
    const tag = testimonial ? await readTag() : before.editTags[key];
    const body = testimonial
      ? [
          {
            id: id(1),
            quote: 'Studio quote',
            attribution: 'Approved name',
            permissionConfirmed: true,
            sortOrder: 0,
          },
        ]
      : before[key];
    for (const [bad, status] of [
      [null, 428],
      ['W/' + tag, 400],
      ['"' + 'f'.repeat(32) + '"', 412],
    ] as const)
      await refused(await put(path, body, bad, owner), status, action);
    for (const mode of ['absent', 'expired', 'nonowner']) {
      const headers = mode === 'absent' ? {} : await ownerHeaders(env);
      if (mode === 'expired')
        await env.DB.exec("UPDATE sessions SET absolute_expires_at='2026-01-01T00:00:00Z'");
      if (mode === 'nonowner')
        await env.DB.exec("UPDATE sessions SET owner_email='other@example.invalid'");
      const status = mode === 'nonowner' ? 403 : 401;
      expect((await app.request(readPath, { headers }, env)).status).toBe(status);
      if (mode === 'nonowner') {
        await ownerHeaders(env);
        await env.DB.exec("UPDATE sessions SET owner_email='other@example.invalid'");
      }
      await refused(await put(path, body, tag, headers), status, action);
    }
    owner = await ownerHeaders(env);
    await env.DB.exec(
      "CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events WHEN NEW.outcome='ok' BEGIN SELECT RAISE(ABORT,'fixture'); END;",
    );
    await refused(await put(path, body, tag, owner), 500, action);
    expect(await read()).toEqual(before);
    if (testimonial) expect(await readTag()).toBe(tag);
  },
);
