import { env } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { SERVICE_CATEGORY_IDS, type Category, type V1Bootstrap } from '@radiant/shared';
import { seedLocalDatabase } from '../src/db/seedData';
import { createApp } from './helpers/app';
import { ownerHeaders } from './helpers/owner';

type Draft = Omit<Category, 'serviceKey'>;
const api = createApp({ now: () => new Date('2026-11-13T12:00:00Z'), fetch });
const path = '/admin/categories';
const draftLabel = 'Studio draft';
const custom = (n: number): Draft => ({
  id: String(100 + n).padStart(26, '0'),
  name: draftLabel + ' ' + n,
  sortOrder: n + 3,
  showInPortfolio: true,
  offerForInquiries: true,
});
let owner: Record<string, string>;
beforeEach(async () => {
  await seedLocalDatabase(env.DB, true);
  owner = await ownerHeaders(env);
});
async function read() {
  const reply = await api.request(path, { headers: owner }, env);
  expect(reply.status).toBe(200);
  const tag = reply.headers.get('etag')!;
  expect(tag).toMatch(/^"[0-9a-f]{32}"$/);
  const rows = await reply.json<Category[]>();
  return { tag, rows };
}
function draft(rows: Category[]): Draft[] {
  return rows.map(({ serviceKey: _key, ...row }) => row);
}
function put(rows: Draft[], tag: string | null, headers = owner) {
  return api.request(
    path,
    {
      method: 'PUT',
      headers: { ...headers, ...(tag !== null && { 'If-Match': tag }) },
      body: JSON.stringify(rows),
    },
    env,
  );
}
async function publication() {
  const response = await api.request('/public/v1/bootstrap', {}, env);
  expect(response.status).toBe(200);
  return response.json<V1Bootstrap>();
}
async function seedCustom() {
  const item = custom(1);
  await env.DB.prepare(
    'INSERT INTO categories(id,name,normalized_name,sort_order,show_in_portfolio,offer_for_inquiries) VALUES(?,?,?,?,1,1)',
  )
    .bind(item.id, item.name, item.name.toLowerCase(), item.sortOrder)
    .run();
  return item;
}
function assignClient(id: string) {
  return api.request(
    '/admin/clients',
    {
      method: 'POST',
      headers: owner,
      body: JSON.stringify({
        firstName: 'Studio',
        lastName: 'Fixture',
        email: 'studio@example.invalid',
        sessionTypeId: id,
      }),
    },
    env,
  );
}
async function failure(reply: Response, status: number) {
  expect(reply.status).toBe(status);
  const id = reply.headers.get('X-Request-Id');
  expect(id).toBeTruthy();
  const { results } = await env.DB.prepare(
    'SELECT action,outcome,request_id,detail FROM audit_events WHERE request_id=?',
  )
    .bind(id)
    .all<{ action: string; outcome: string; request_id: string; detail: string }>();
  expect(results).toHaveLength(1);
  expect(results[0]).toMatchObject({
    action: expect.stringMatching(/categor/i),
    outcome: 'error',
    request_id: id,
  });
  expect(JSON.stringify(results).toLowerCase()).not.toContain(draftLabel.toLowerCase());
  expect(JSON.stringify(results)).not.toContain('studio@example.invalid');
  return (await reply.json<{ error: { code: string; fields?: Record<string, string> } }>()).error;
}
async function success(reply: Response) {
  expect(reply.status).toBe(200);
  expect(
    await env.DB.prepare(
      "SELECT count(*) AS n FROM audit_events WHERE request_id=? AND outcome='ok'",
    )
      .bind(reply.headers.get('X-Request-Id'))
      .first('n'),
  ).toBe(1);
  const rows = await reply.json<Category[]>();
  const current = await read();
  expect(current.rows).toEqual(rows);
  return current;
}

test('owner reads the three fixed services in published order with a strong edit tag', async () => {
  const { rows } = await read();
  expect(rows.map((r) => r.id)).toEqual(Object.values(SERVICE_CATEGORY_IDS));
  expect(rows).toEqual((await publication()).categories);
});
test('twenty rows, trimmed one- and forty-character names, and an atomic name and position swap', async () => {
  const before = await read();
  const additions = Array.from({ length: 17 }, (_, i) => custom(i));
  additions[0]!.name = ' A ';
  additions[1]!.name = '  ' + 'x'.repeat(40) + '  ';
  const first = await success(await put([...draft(before.rows), ...additions], before.tag));
  expect(first.tag).not.toBe(before.tag);
  expect(first.rows).toHaveLength(20);
  expect(first.rows[3]?.name).toBe('A');
  expect(first.rows[4]?.name).toBe('x'.repeat(40));
  await failure(await put([...draft(first.rows), custom(18)], first.tag), 400);
  expect(await read()).toEqual(first);
  const swap = draft(first.rows);
  const [left, right] = [swap[3]!, swap[4]!];
  [left.name, right.name] = [right.name, left.name];
  [left.sortOrder, right.sortOrder] = [right.sortOrder, left.sortOrder];
  const after = await success(await put(swap.reverse(), first.tag));
  expect(after.rows.map((r) => r.sortOrder)).toEqual(first.rows.map((r) => r.sortOrder));
  expect(after.rows.slice(3, 5).map((r) => [r.id, r.name])).toEqual([
    [right.id, 'A'],
    [left.id, 'x'.repeat(40)],
  ]);
});
test.each([
  ['overlong name', 'name'],
  ['blank name', 'name'],
  ['reserved new name', 'name'],
  ['reserved custom rename', 'name'],
  ['reserved fixed rename', 'name'],
  ['duplicate ID', 'id'],
  ['duplicate position', 'sortOrder'],
  ['case-insensitive duplicate', 'name'],
] as const)(
  '%s is a field error and preserves the exact published revision',
  async (kind, field) => {
    const existing = await seedCustom();
    const before = await read(),
      rows = draft(before.rows),
      added = custom(2);
    rows.push(added);
    if (kind === 'overlong name') added.name = '  ' + 'x'.repeat(41) + ' ';
    if (kind === 'blank name') added.name = '   ';
    if (kind === 'reserved new name') added.name = ' gEnErAl ';
    if (kind === 'reserved custom rename')
      rows.find((r) => r.id === existing.id)!.name = ' geNERAL ';
    if (kind === 'reserved fixed rename') rows[0]!.name = ' GeNeRaL ';
    if (kind === 'duplicate ID') added.id = existing.id;
    if (kind === 'duplicate position') added.sortOrder = existing.sortOrder;
    if (kind === 'case-insensitive duplicate')
      added.name = '  ' + existing.name.toUpperCase() + '  ';
    const error = await failure(await put(rows, before.tag), 400);
    expect(Object.keys(error.fields ?? {}).some((key) => key.split('.').at(-1) === field)).toBe(
      true,
    );
    expect(await read()).toEqual(before);
  },
);
test.each(Object.entries(SERVICE_CATEGORY_IDS))(
  '%s retains its page, pricing binding and required flags on rename',
  async (key, id) => {
    await seedCustom();
    const original = await read(),
      before = await publication(),
      rows = draft(original.rows);
    const row = rows.find((r) => r.id === id)!;
    row.name = 'Updated ' + key;
    const changed = await success(await put(rows, original.tag));
    expect(changed.rows.find((r) => r.id === id)).toMatchObject({
      id,
      serviceKey: key,
      name: row.name,
    });
    const after = await publication();
    expect(after.categories.find((r) => r.id === id)?.name).toBe(row.name);
    expect(before.pages.some((p) => p.page === key)).toBe(true);
    expect(after.pages).toEqual(before.pages);
    expect(before.pricing.packages.some((p) => p.shootType === key)).toBe(true);
    expect(after.pricing).toEqual(before.pricing);
    for (const flag of ['showInPortfolio', 'offerForInquiries'] as const) {
      const error = await failure(
        await put(
          rows.map((r) => (r.id === id ? { ...r, [flag]: false } : r)),
          changed.tag,
        ),
        400,
      );
      expect(Object.keys(error.fields ?? {})).not.toHaveLength(0);
      expect(await read()).toEqual(changed);
    }
    const conflict = await failure(
      await put(
        rows.filter((r) => r.id !== id),
        changed.tag,
      ),
      409,
    );
    expect(conflict.code).toBe('category_in_use');
    expect(conflict.fields?.[id]).toMatch(/page/i);
    expect(conflict.fields?.[id]).toMatch(/pric/i);
    expect(await read()).toEqual(changed);
  },
);
test('a category shared by a published photo and client can be withdrawn and re-offered without losing either assignment', async () => {
  const item = await seedCustom();
  const created = await assignClient(item.id);
  expect(created.status).toBe(201);
  const { id: clientId } = await created.json<{ id: string }>();
  const photo = '01K00000000000000000000940';
  await env.DB.prepare(
    "INSERT INTO gallery_images(id,category_id,alt_text,sort_order,width,height,original_width,original_height,original_bytes,original_mime) VALUES(?,?,'Studio portrait',0,3,3,3,3,40,'image/webp')",
  )
    .bind(photo, item.id)
    .run();
  let current = await read();
  for (const [showInPortfolio, offerForInquiries] of [
    [false, true],
    [true, false],
    [false, false],
    [true, true],
  ] as const) {
    const rows = draft(current.rows).map((r) =>
      r.id === item.id ? { ...r, showInPortfolio, offerForInquiries } : r,
    );
    current = await success(await put(rows, current.tag));
    const visible = await publication();
    const offered = visible.categories.find((r) => r.id === item.id);
    if (showInPortfolio || offerForInquiries)
      expect(offered).toMatchObject({ showInPortfolio, offerForInquiries });
    else expect(offered).toBeUndefined();
    expect(visible.gallery.find((p) => p.id === photo)?.categoryId).toBe(item.id);
    expect(
      await env.DB.prepare('SELECT session_type_id FROM clients WHERE id=?')
        .bind(clientId)
        .first('session_type_id'),
    ).toBe(item.id);
  }
  const conflict = await failure(
    await put(
      draft(current.rows).filter((r) => r.id !== item.id),
      current.tag,
    ),
    409,
  );
  expect(conflict.code).toBe('category_in_use');
  expect(conflict.fields?.[item.id]).toMatch(/photo|image/i);
  expect(conflict.fields?.[item.id]).toMatch(/client/i);
  expect(await read()).toEqual(current);
});
test('two saves of the same reviewed revision yield one publication and a stale retry', async () => {
  const before = await read();
  const edits = ['East', 'West'].map((s) =>
    draft(before.rows).map((r, i) => (i ? r : { ...r, name: draftLabel + ' ' + s })),
  );
  const replies = await Promise.all(edits.map((rows) => put(rows, before.tag)));
  expect(replies.map((r) => r.status).sort()).toEqual([200, 412]);
  const winner = replies.findIndex((r) => r.status === 200),
    loser = 1 - winner;
  const selected = await success(replies[winner]!);
  expect(draft(selected.rows)).toEqual(edits[winner]);
  await failure(replies[loser]!, 412);
  await failure(await put(edits[loser]!, before.tag), 412);
  expect(await read()).toEqual(selected);
});
test('concurrent assignment and removal agree on the surviving category and client', async () => {
  const item = await seedCustom(),
    before = await read();
  const [removed, assigned] = await Promise.all([
    put(
      draft(before.rows).filter((r) => r.id !== item.id),
      before.tag,
    ),
    assignClient(item.id),
  ]);
  const count = await env.DB.prepare('SELECT count(*) AS n FROM clients WHERE session_type_id=?')
    .bind(item.id)
    .first('n');
  if (assigned.status === 201) {
    const error = await failure(removed, 409);
    expect(error.fields?.[item.id]).toMatch(/client/i);
    expect(await read()).toEqual(before);
    expect(count).toBe(1);
  } else {
    expect(assigned.status).toBe(400);
    expect((await success(removed)).rows.some((r) => r.id === item.id)).toBe(false);
    expect(count).toBe(0);
  }
});
test.each(['absent', 'non-owner', 'expired'] as const)(
  '%s session cannot read or publish a category change',
  async (mode) => {
    const before = await read();
    const deny = async () => {
      owner = await ownerHeaders(env);
      if (mode === 'non-owner')
        await env.DB.prepare("UPDATE sessions SET owner_email='other@example.invalid'").run();
      if (mode === 'expired')
        await env.DB.prepare(
          "UPDATE sessions SET absolute_expires_at='2026-11-12T00:00:00Z'",
        ).run();
      return mode === 'absent' ? { 'Content-Type': 'application/json' } : owner;
    };
    const code = mode === 'non-owner' ? 403 : 401;
    expect((await api.request(path, { headers: await deny() }, env)).status).toBe(code);
    await failure(await put([...draft(before.rows), custom(1)], before.tag, await deny()), code);
    owner = await ownerHeaders(env);
    expect(await read()).toEqual(before);
  },
);
test('a failed category transaction preserves all rows, the edit tag and success audit count', async () => {
  const before = await read();
  await env.DB.exec(
    "CREATE TRIGGER fail_category_write BEFORE INSERT ON categories WHEN NEW.name='Studio draft 2' BEGIN SELECT RAISE(ABORT,'fixture'); END;",
  );
  await failure(await put([...draft(before.rows), custom(1), custom(2)], before.tag), 500);
  expect(await read()).toEqual(before);
});

test.each([
  [null, 428],
  ['*', 400],
  ['"ffffffffffffffffffffffffffffffff"', 412],
] as const)(
  'a missing, unsupported or obsolete edit tag (%s) preserves the list',
  async (tag, status) => {
    const before = await read();
    await failure(await put([...draft(before.rows), custom(1)], tag), status);
    expect(await read()).toEqual(before);
  },
);
test('failure to write the success audit rolls back the category publication', async () => {
  const before = await read();
  await env.DB.exec(
    "CREATE TRIGGER fail_category_audit BEFORE INSERT ON audit_events WHEN NEW.outcome='ok' BEGIN SELECT RAISE(ABORT,'fixture'); END;",
  );
  await failure(await put([...draft(before.rows), custom(1)], before.tag), 500);
  expect(await read()).toEqual(before);
});
test('under recovery closure a refused category edit emits only a sanitized diagnostic and leaves D1 untouched', async () => {
  const before = await read();
  await env.DB.prepare('UPDATE lifecycle_state SET restore_status=1 WHERE id=1').run();
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const reply = await put([...draft(before.rows), custom(1)], before.tag);
    expect(reply.status).toBe(503);
    const id = reply.headers.get('X-Request-Id');
    expect(errors.mock.calls.map(([message]) => JSON.parse(String(message)))).toEqual([
      {
        action: expect.stringMatching(/categor/i),
        outcome: 'error',
        requestId: id,
        code: 'maintenance',
      },
    ]);
    expect(
      await env.DB.prepare('SELECT count(*) AS n FROM audit_events WHERE request_id=?')
        .bind(id)
        .first('n'),
    ).toBe(0);
  } finally {
    errors.mockRestore();
  }
  await env.DB.prepare('UPDATE lifecycle_state SET restore_status=0 WHERE id=1').run();
  expect(await read()).toEqual(before);
});
