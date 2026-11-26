import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { app, id, put, refused, setup, visible } from './helpers/ownerPublication';
import type { V1Bootstrap } from '@radiant/shared';
let owner: Record<string, string>;
beforeEach(async () => {
  owner = await setup();
});
const action = 'content.testimonials_saved';
const row = (i: number) => ({
  id: id(i),
  quote: 'Studio quote ' + i,
  attribution: 'Approved name',
  sortOrder: i,
  permissionConfirmed: true,
});
const save = (rows: unknown, tag: string | null, headers = owner) =>
  put('testimonials', rows, tag, headers);
async function read() {
  const r = await app.request('/admin/testimonials', { headers: owner }, env);
  expect(r.status).toBe(200);
  const tag = r.headers.get('etag')!;
  expect(tag).toMatch(/^"[a-f0-9]{32}"$/);
  return { tag, rows: await r.json<V1Bootstrap['testimonials']>() };
}
test('the full list publishes in position order and a reorder preserves private approval time', async () => {
  const before = await read(),
    rows = Array.from({ length: 12 }, (_, i) => row(i));
  rows[0]!.quote = 'x'.repeat(600);
  rows[0]!.attribution = 'y'.repeat(80);
  rows[1]!.quote = 'x';
  rows[1]!.attribution = 'y';
  expect((await save([...rows].reverse(), before.tag)).status).toBe(200);
  const current = await read();
  expect(current.tag).not.toBe(before.tag);
  expect(current.rows).toEqual(rows.map(({ permissionConfirmed: _p, ...r }) => r));
  expect((await visible()).testimonials).toEqual(current.rows);
  await env.DB.exec("UPDATE testimonials SET permission_confirmed_at='2026-01-01T00:00:00Z'");
  expect(
    (
      await save(
        current.rows.map((r) => ({ ...r, sortOrder: 11 - r.sortOrder })),
        current.tag,
      )
    ).status,
  ).toBe(200);
  expect((await read()).rows[0]?.id).toBe(id(11));
  expect(
    await env.DB.prepare(
      "SELECT count(*) AS n FROM testimonials WHERE permission_confirmed_at='2026-01-01T00:00:00Z'",
    ).first('n'),
  ).toBe(12);
});
test('new or edited words and attribution need fresh permission and a stale reorder cannot resurrect removal', async () => {
  const start = await read(),
    a = row(1),
    b = row(2);
  await refused(await save([{ ...a, permissionConfirmed: false }], start.tag), 400, action);
  expect((await save([a, b], start.tag)).status).toBe(200);
  const current = await read();
  for (const edit of [{ quote: 'New exact words' }, { attribution: 'Different name' }]) {
    expect(
      Object.keys(
        await refused(await save([{ ...current.rows[0], ...edit }], current.tag), 400, action),
      ),
    ).toContain('0.permissionConfirmed');
    expect(await read()).toEqual(current);
  }
  const changed = { ...a, quote: 'New exact words', attribution: 'Different name' };
  const results = await Promise.all([save([changed], current.tag), save([changed], current.tag)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 412]);
  await refused(
    results.find((r) => r.status === 412)!,
    412,
    action,
  );
  await refused(await save([b, a], current.tag), 412, action);
  expect((await visible()).testimonials).toEqual([
    { id: a.id, sortOrder: 1, quote: changed.quote, attribution: changed.attribution },
  ]);
});
test('invalid lists, positions, IDs and text reject the complete draft with field errors', async () => {
  const before = await read(),
    a = row(0),
    b = row(1);
  for (const [rows, field] of [
    [Array.from({ length: 13 }, (_, i) => row(i)), 'form'],
    [[a, { ...b, id: a.id }], '1.id'],
    [[a, { ...b, sortOrder: 0 }], '1.sortOrder'],
    ...['', '   ', 'x'.repeat(601)].map((quote) => [[{ ...a, quote }], '0.quote'] as const),
    ...['', '   ', 'x'.repeat(81)].map(
      (attribution) => [[{ ...a, attribution }], '0.attribution'] as const,
    ),
  ] as const) {
    expect(Object.keys(await refused(await save(rows, before.tag), 400, action))).toContain(field);
    expect(await read()).toEqual(before);
  }
});
test('partial write failure and success audit failure roll back the publication', async () => {
  const before = await read();
  for (const table of ['testimonials', 'audit_events']) {
    await env.DB.exec(
      'CREATE TRIGGER fail BEFORE INSERT ON ' +
        table +
        ' WHEN ' +
        (table === 'testimonials' ? 'NEW.sort_order=2' : "NEW.outcome='ok'") +
        " BEGIN SELECT RAISE(ABORT,'fixture'); END;",
    );
    await refused(await save([row(1), row(2)], before.tag), 500, action);
    expect(await read()).toEqual(before);
    await env.DB.exec('DROP TRIGGER fail');
  }
});
