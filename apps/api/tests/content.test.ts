import { env } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import type { PublicBootstrap } from '@radiant/shared';
import { createApp as createApi } from '../src';
import { createApp } from './helpers/app';
import { seedLocalDatabase } from '../src/db/seedData';
import { ownerHeaders } from './helpers/owner';
const now = () => new Date('2026-11-13T12:00:00.000Z');
beforeEach(() => seedLocalDatabase(env.DB, true));
const app = () => createApp({ now, fetch: async () => new Response('', { status: 503 }) });
const copyPages = ['about', 'maternity', 'newborn', 'family'] as const;
const editorialSections = ['pricing', 'faq', ...copyPages] as const;
type Section = (typeof editorialSections)[number];
const editPath = (section: Section) =>
  copyPages.some((page) => page === section) ? '/admin/pages/' + section : '/admin/' + section;
const publication = async () =>
  (await app().request('/public/bootstrap', {}, env)).json<PublicBootstrap>();
function readSection(data: PublicBootstrap, section: Section) {
  if (section === 'pricing') return data.pricing;
  if (section === 'faq') return data.faq;
  return data.pages.find((p) => p.page === section)!;
}
function editedSection(data: PublicBootstrap, section: Section, marker: string) {
  if (section === 'pricing')
    return { packages: data.pricing.packages.map((p) => ({ ...p, name: marker })) };
  if (section === 'faq') return data.faq.map((f) => ({ ...f, answer: marker }));
  return { ...data.pages.find((p) => p.page === section)!, introMd: marker };
}
test.each(editorialSections)(
  '%s rejects unsupported edit tag syntax with a 400 and one sanitized outcome',
  async (section) => {
    const owner = await ownerHeaders(env);
    const instance = createApi({ now, fetch });
    const path = editPath(section);
    const before = await instance.request(path, { headers: owner }, env);
    const previousTag = before.headers.get('ETag');
    const body = await before.json();
    const reply = await instance.request(
      path,
      {
        method: 'PUT',
        headers: { ...owner, 'If-Match': 'W/' + previousTag },
        body: JSON.stringify(
          editedSection(await publication(), section, 'Unpublished draft marker'),
        ),
      },
      env,
    );
    expect(reply.status).toBe(400);
    const after = await instance.request(path, { headers: owner }, env);
    expect(after.headers.get('ETag')).toBe(previousTag);
    expect(await after.json()).toEqual(body);
    const events = await env.DB.prepare(
      'SELECT action,outcome,detail FROM audit_events WHERE request_id=?',
    )
      .bind(reply.headers.get('X-Request-Id'))
      .all();
    expect(events.results).toHaveLength(1);
    expect(events.results[0]?.outcome).toBe('error');
    expect(JSON.stringify(events.results)).not.toContain('Unpublished draft marker');
  },
);
test.each(
  editorialSections.flatMap((section) =>
    ([412, 428] as const).map((status) => ({ section, status })),
  ),
)(
  'authorized $section refusal $status preserves the publication and records one redacted outcome',
  async ({ section, status }) => {
    const instance = createApi({ now, fetch });
    const owner = await ownerHeaders(env);
    const path = editPath(section);
    const original = await publication();
    const originalValue = readSection(original, section);
    const before = await instance.request(path, { headers: owner }, env);
    const originalTag = before.headers.get('ETag');
    const stale = '"' + 'f'.repeat(32) + '"';
    const supplied = stale === originalTag ? '"' + '0'.repeat(32) + '"' : stale;
    const marker = 'Draft contact fixture@example.invalid';
    const auditCount = () =>
      env.DB.prepare("SELECT count(*) AS n FROM audit_events WHERE outcome='ok'").first<number>(
        'n',
      );
    const previous = await auditCount();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const reply = await instance.request(
        path,
        {
          method: 'PUT',
          headers: status === 428 ? owner : { ...owner, 'If-Match': supplied },
          body: JSON.stringify(editedSection(original, section, marker)),
        },
        env,
      );
      expect(reply.status).toBe(status);
      const { error } = await reply.json<{ error: { code: string; message: string } }>();
      const reason = status === 428 ? 'edit_version_required' : 'stale_edit';
      expect(error.code).toBe(reason);
      if (status === 428)
        for (const instruction of [/keep.*(open|draft)/i, /new tab/i, /review/i, /sav|apply/i])
          expect(error.message).toMatch(instruction);
      const id = reply.headers.get('X-Request-Id');
      expect(id).toBeTruthy();
      const audit = (
        await env.DB.prepare(
          "SELECT action,outcome,detail,request_id FROM audit_events WHERE request_id=? AND outcome='error'",
        )
          .bind(id)
          .all()
      ).results;
      const fallback = errors.mock.calls.flatMap(([line]) => {
        try {
          const event = JSON.parse(String(line));
          return event.requestId === id && event.outcome === 'error' ? [event] : [];
        } catch {
          return [];
        }
      });
      const events = [...audit, ...fallback];
      expect(events).toHaveLength(1);
      const text = JSON.stringify(events[0]);
      expect(text).toContain(reason);
      expect(text).toMatch(section === 'pricing' ? /pric/ : section === 'faq' ? /faq/ : /page/);
      expect(
        text.includes(marker) ||
          text.includes('fixture@example.invalid') ||
          text.includes(supplied.slice(1, -1)),
      ).toBe(false);
      expect(originalTag && !text.includes(originalTag.slice(1, -1))).toBe(true);
      expect(await auditCount()).toBe(previous);
      expect(readSection(await publication(), section)).toEqual(originalValue);
      const after = await instance.request(path, { headers: owner }, env);
      expect(after.status).toBe(200);
      expect(after.headers.get('etag') === originalTag).toBe(true);
    } finally {
      errors.mockRestore();
    }
  },
);

test.each(copyPages)('owner reads %s copy and its own strong tag', async (page) => {
  const reply = await app().request(editPath(page), { headers: await ownerHeaders(env) }, env);
  expect(reply.status).toBe(200);
  expect(/^"[0-9a-f]{32}"$/.test(reply.headers.get('etag') ?? '')).toBe(true);
  expect(await reply.json()).toEqual(readSection(await publication(), page));
});
test('owner authorization precedes the field error for an unsupported copy page', async () => {
  const instance = createApi({ now, fetch });
  const path = '/admin/pages/unsupported';
  const denied = await ownerHeaders(env);
  expect((await instance.request(path, {}, env)).status).toBe(401);
  expect(
    (
      await instance.request(
        path,
        { headers: denied },
        { ...env, OWNER_ALLOWLIST: 'other@example.invalid' },
      )
    ).status,
  ).toBe(403);
  const reply = await instance.request(path, { headers: await ownerHeaders(env) }, env);
  expect(reply.status).toBe(400);
  const body = await reply.json<{ error: { code: string; fields: { page: string } } }>();
  expect(Object.keys(body)).toEqual(['error']);
  expect(body.error.code).toBe('validation_failed');
  expect(body.error.fields.page.trim().length).toBeGreaterThan(0);
  expect(reply.headers.get('etag')).toBeNull();
});

test.each(['faq', ...copyPages] as const)(
  '%s keeps the winning publication on a stale save',
  async (section) => {
    const owner = await ownerHeaders(env),
      path = editPath(section);
    const instance = createApi({ now, fetch });
    const original = await publication();
    const read = await instance.request(path, { headers: owner }, env);
    expect(read.status).toBe(200);
    const tag = read.headers.get('etag');
    expect(/^"[0-9a-f]{32}"$/.test(tag ?? '')).toBe(true);
    const save = (draft: unknown) =>
      instance.request(
        path,
        { method: 'PUT', headers: { ...owner, 'If-Match': tag! }, body: JSON.stringify(draft) },
        env,
      );
    const first = editedSection(original, section, 'Winning studio copy');
    const second = editedSection(original, section, 'Obsolete studio copy');
    expect((await save(first)).status).toBe(200);
    expect((await save(second)).status).toBe(412);
    const latest = await instance.request(path, { headers: owner }, env);
    expect(latest.headers.get('etag') !== tag).toBe(true);
    expect(await latest.json()).toEqual(first);
    const published = await publication();
    expect(readSection(published, section)).toEqual(first);
    for (const sibling of editorialSections.filter((s) => s !== section))
      expect(readSection(published, sibling)).toEqual(readSection(original, sibling));
    expect(
      await env.DB.prepare(
        "SELECT count(*) AS n FROM audit_events WHERE outcome='ok' AND action IN ('content.faq_saved','content.page_saved')",
      ).first('n'),
    ).toBe(1);
  },
);
test('changes to independently reviewed Newborn and Family pages can both publish', async () => {
  const owner = await ownerHeaders(env);
  const original = await publication();
  const instance = createApi({ now, fetch });
  const drafts = await Promise.all(
    (['newborn', 'family'] as const).map(async (page) => {
      const path = editPath(page);
      const reply = await instance.request(path, { headers: owner }, env);
      expect(reply.status).toBe(200);
      const tag = reply.headers.get('etag');
      expect(/^"[0-9a-f]{32}"$/.test(tag ?? '')).toBe(true);
      return { path, tag: tag!, page, body: editedSection(original, page, 'Saved ' + page) };
    }),
  );
  expect(drafts[0]!.tag !== drafts[1]!.tag).toBe(true);
  const saves = await Promise.all(
    drafts.map((d) =>
      instance.request(
        d.path,
        { method: 'PUT', headers: { ...owner, 'If-Match': d.tag }, body: JSON.stringify(d.body) },
        env,
      ),
    ),
  );
  expect(saves.map((r) => r.status)).toEqual([200, 200]);
  const result = await publication();
  for (const draft of drafts) expect(readSection(result, draft.page)).toEqual(draft.body);
});
test('owner can atomically edit a page and unsafe content or mismatched path leaves it unchanged', async () => {
  const owner = await ownerHeaders(env);
  const headers = {
    ...owner,
    'If-Match': (await app().request('/admin/pages/about', { headers: owner }, env)).headers.get(
      'etag',
    )!,
  };
  const page = { page: 'about', introMd: 'A new **welcome**.', howItWorks: [] };
  expect(
    (
      await app().request(
        '/admin/pages/about',
        { method: 'PUT', headers, body: JSON.stringify(page) },
        env,
      )
    ).status,
  ).toBe(200);
  for (const input of [
    { ...page, introMd: '<script>alert(1)</script>' },
    { ...page, page: 'family' },
    { ...page, introMd: '[click](javascript:alert(1))' },
  ])
    expect(
      (
        await app().request(
          '/admin/pages/about',
          { method: 'PUT', headers, body: JSON.stringify(input) },
          env,
        )
      ).status,
    ).toBe(400);
  expect(
    (
      await env.DB.prepare("SELECT intro_md FROM page_content WHERE page='about'").first<{
        intro_md: string;
      }>()
    )?.intro_md,
  ).toBe(page.introMd);
});
test('FAQ replacement preserves required topics and rolls back all rows on failure', async () => {
  const headers = await ownerHeaders(env);
  const rows = (
    await env.DB.prepare(
      'SELECT id,question,answer,sort_order AS sortOrder FROM faq_entries ORDER BY sort_order',
    ).all()
  ).results;
  const request = async (body: unknown) => {
    const current = await app().request('/admin/faq', { headers }, env);
    return app().request(
      '/admin/faq',
      {
        method: 'PUT',
        headers: { ...headers, 'If-Match': current.headers.get('etag')! },
        body: JSON.stringify(body),
      },
      env,
    );
  };
  expect((await request(rows.map((r) => ({ ...r, answer: 'A revised answer.' })))).status).toBe(
    200,
  );
  expect((await request(rows.slice(1))).status).toBe(400);
  expect((await request(rows.map((r) => ({ ...r, question: 'Unrelated topic' })))).status).toBe(
    400,
  );
  await env.DB.exec(
    "CREATE TRIGGER fail_faq BEFORE INSERT ON faq_entries BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;",
  );
  expect((await request(rows)).status).toBe(500);
  expect(
    (
      await env.DB.prepare('SELECT answer FROM faq_entries').all<{ answer: string }>()
    ).results.every((r) => r.answer === 'A revised answer.'),
  ).toBe(true);
});
test('content operations require a current allowed owner', async () => {
  const headers = await ownerHeaders(env);
  for (const path of ['/admin/pages/about', '/admin/faq']) {
    expect((await app().request(path, { method: 'PUT', body: '{}' }, env)).status).toBe(401);
    expect(
      (
        await app().request(
          path,
          { method: 'PUT', headers, body: '{}' },
          { ...env, OWNER_ALLOWLIST: 'another@example.invalid' },
        )
      ).status,
    ).toBe(403);
    await ownerHeaders(env);
  }
});
