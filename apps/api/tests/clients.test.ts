import { clientValidationCases } from '../../../e2e/fixtures/client-validation';
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { createApp } from './helpers/app';
import { createApp as createApi } from '../src';
import { ownerHeaders } from './helpers/owner';
import { seedLocalDatabase } from '../src/db/seedData';
import type { Env } from '../src/env';
import { readDeletionLedger, DELETION_HEAD } from '../src/services/clientDeletion';
const now = () => new Date('2026-11-13T12:00:00Z');
const app = () => createApp({ now, fetch: async () => new Response('', { status: 503 }) });
let headers: Record<string, string>;
beforeEach(async () => {
  await seedLocalDatabase(env.DB, true);
  headers = await ownerHeaders(env);
});
const client = {
  firstName: 'Avery',
  lastName: 'Example',
  email: 'avery@example.invalid',
  sessionTypeId: '01K00000000000000000000003',
  notes: 'Synthetic manual entry',
};
const call = (path: string, method = 'GET', body?: unknown, bindings: Env = env) =>
  app().request(
    path,
    { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    bindings,
  );
const ids = [
  '01K00000000000000000000001',
  '01K00000000000000000000002',
  '01K00000000000000000000003',
];
const familyType = '01K00000000000000000000003';
const currentInput = {
  firstName: 'Studio',
  lastName: 'Fixture',
  email: 'studio@example.invalid',
  phone: null,
  sessionDate: null,
  notes: 'Initial studio notes',
  sessionTypeId: familyType,
};
const clientEdits = () =>
  env.DB.prepare(
    "SELECT count(*) AS n FROM audit_events WHERE action='client.edited' AND outcome='ok'",
  ).first<number>('n');
test('a withdrawn client type keeps its assignment and sent mail retains the label used at dispatch', async () => {
  let sent = 0;
  const instance = createApi({
    now,
    fetch: async (url) => {
      if (String(url).endsWith('/token')) return Response.json({ access_token: 'synthetic' });
      if (String(url).endsWith('/messages/send')) return Response.json({ id: 'fixture-' + ++sent });
      throw new Error('Unexpected provider request');
    },
  });
  expect((await instance.request('/public/v1/bootstrap', {}, env)).status).toBe(200);
  const type = '01K00000000000000000000072';
  await env.DB.prepare(
    "INSERT INTO categories (id,name,normalized_name,service_key,sort_order,show_in_portfolio,offer_for_inquiries) VALUES (?,'Studio','studio',NULL,3,1,1)",
  )
    .bind(type)
    .run();
  const input = { ...currentInput, sessionTypeId: type };
  const created = await call('/admin/clients', 'POST', input);
  expect(created.status).toBe(201);
  const path = '/admin/clients/' + (await created.json<{ id: string }>()).id;
  const send = () =>
    instance.request(
      path + '/emails',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          subject: 'Your {{shootType}} session',
          body: 'Preparing for {{shootType}}',
        }),
      },
      env,
    );
  expect((await send()).status).toBe(201);
  await env.DB.prepare(
    "UPDATE categories SET name='Extended Family',normalized_name='extended family',offer_for_inquiries=0 WHERE id=?",
  )
    .bind(type)
    .run();
  const detail = await (
    await call(path)
  ).json<{ sessionTypeName: string; sharingRevision: string }>();
  expect(detail.sessionTypeName).toBe('Extended Family');
  expect(
    (
      await call(path, 'PUT', {
        ...input,
        notes: 'Changed unrelated field',
        expectedRevision: detail.sharingRevision,
      })
    ).status,
  ).toBe(200);
  expect((await call('/admin/clients', 'POST', input)).status).toBe(400);
  expect((await send()).status).toBe(201);
  const history = (
    await env.DB.prepare('SELECT subject,body FROM client_emails ORDER BY gmail_message_id').all()
  ).results;
  expect(history).toEqual(
    ['Studio', 'Extended Family'].map((label) => ({
      subject: 'Your ' + label + ' session',
      body: 'Preparing for ' + label,
    })),
  );
  expect(sent).toBe(2);
});
test.each([
  ['firstName', 'Changed'],
  ['lastName', 'Changed'],
  ['email', 'changed@example.invalid'],
  ['phone', '555-0100'],
  ['sessionDate', '2027-03-01'],
  ['notes', 'Reviewed change'],
  ['sessionTypeId', '01K00000000000000000000002'],
])(
  'only a current material %s edit advances the ordinary client revision',
  async (field, value) => {
    const created = await call('/admin/clients', 'POST', currentInput);
    expect(created.status).toBe(201);
    const path = '/admin/clients/' + (await created.json<{ id: string }>()).id;
    const read = async () =>
      (await call(path)).json<{ sharingRevision: string; [key: string]: unknown }>();
    const before = await read();
    expect(/^[0-9a-f]{32}$/.test(before.sharingRevision)).toBe(true);
    const draft = { ...currentInput, expectedRevision: before.sharingRevision };
    expect((await call(path, 'PUT', draft)).status).toBe(200);
    expect((await read()).sharingRevision === before.sharingRevision).toBe(true);
    expect(await clientEdits()).toBe(0);
    expect((await call(path, 'PUT', { ...draft, [field!]: value })).status).toBe(200);
    const updated = await read();
    expect(
      /^[0-9a-f]{32}$/.test(updated.sharingRevision) &&
        updated.sharingRevision !== before.sharingRevision,
    ).toBe(true);
    expect(updated[field!]).toBe(value);
    const refused = await call(path, 'PUT', { ...draft, notes: 'Outdated draft' });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: 'session_share_changed' } });
    expect(JSON.stringify(await read()) === JSON.stringify(updated)).toBe(true);
    expect(await clientEdits()).toBe(1);
  },
);

test.each(clientValidationCases)('client endpoints enforce %s', async (_, fields, accepted) => {
  const created = await call('/admin/clients', 'POST', currentInput);
  expect(created.status).toBe(201);
  const { id } = await created.json<{ id: string }>();
  const path = '/admin/clients/' + id;
  const initial = await (await call(path)).json<{ sharingRevision: string }>();
  const snapshot = async () =>
    Promise.all([
      env.DB.prepare('SELECT * FROM clients ORDER BY id')
        .all()
        .then((r) => r.results),
      env.DB.prepare("SELECT id FROM audit_events WHERE outcome='ok' ORDER BY id")
        .all()
        .then((r) => r.results),
    ]);
  const before = await snapshot();
  const input = { ...currentInput, ...fields };
  expect((await call('/admin/clients', 'POST', input)).status).toBe(accepted ? 201 : 400);
  expect(
    (await call(path, 'PUT', { ...input, expectedRevision: initial.sharingRevision })).status,
  ).toBe(accepted ? 200 : 400);
  if (!accepted) expect(await snapshot()).toEqual(before);
});

test('older client editor retains its instructions after a newer full edit', async () => {
  const instance = createApi({ now, fetch });
  const { sessionTypeId: _id, ...oldFields } = client;
  const legacy = { ...oldFields, shootType: 'family', phone: null, sessionDate: null };
  // Use the deployed create shape on either schema to reach the old-tab scenario.
  const cols = (await env.DB.prepare('PRAGMA table_info(clients)').all<{ name: string }>()).results;
  const isLegacy = cols.some((c) => c.name === 'shoot_type');
  const { shootType: _type, ...ordinary } = legacy;
  const input = isLegacy ? legacy : { ...ordinary, sessionTypeId: familyType };
  const created = await call('/admin/clients', 'POST', input);
  expect(created.status).toBe(201);
  const path = '/admin/clients/' + (await created.json<{ id: string }>()).id;
  const read = async () =>
    (await instance.request(path, { headers }, env)).json<{
      sharingRevision?: string;
      lastName: string;
    }>();
  const initial = await read();
  const put = (data: unknown, auth: HeadersInit = {}, bindings: Env = env) =>
    instance.request(path, { method: 'PUT', headers: auth, body: JSON.stringify(data) }, bindings);
  const winning = {
    ...input,
    lastName: 'Current family name',
    ...(initial.sharingRevision ? { expectedRevision: initial.sharingRevision } : {}),
  };
  expect((await put(winning, headers)).status).toBe(200);
  const prior = await read();
  const successes = await clientEdits();
  expect((await put(legacy)).status).toBe(401);
  expect(
    (await put(legacy, headers, { ...env, OWNER_ALLOWLIST: 'other@example.invalid' })).status,
  ).toBe(403);
  headers = await ownerHeaders(env);
  const old = await put({ ...legacy, notes: 'Previous tab notes' }, headers);
  expect(old.status).toBe(400);
  expect(await old.json()).toMatchObject({
    error: {
      code: 'client_form_updated',
      message:
        'Your changes were not saved. Keep this tab open. Open the current client record in a new tab, review its details and copy only the edits you want to save.',
    },
  });
  const missing = await put({ ...ordinary, sessionTypeId: familyType }, headers);
  expect(missing.status).toBe(400);
  expect(await missing.json()).toMatchObject({ error: { code: 'validation_failed' } });
  expect(JSON.stringify(await read()) === JSON.stringify(prior)).toBe(true);
  expect(await clientEdits()).toBe(successes);
});
async function existing() {
  await env.DB.batch(
    ids
      .slice(0, 2)
      .map((id, index) =>
        env.DB.prepare(
          "INSERT INTO clients (id,first_name,last_name,email,session_type_id) VALUES (?,'Synthetic',?,'synthetic@example.invalid','01K00000000000000000000003')",
        ).bind(id, String(index)),
      ),
  );
}
test('manual client create/search/edit returns explicit empty activity and validates input', async () => {
  const response = await call('/admin/clients', 'POST', client);
  expect(response.status).toBe(201);
  const created = (await response.json()) as { id: string };
  const detail = await call(`/admin/clients/${created.id}`);
  const record = await detail.json<{ sharingRevision: string }>();
  expect(record).toMatchObject({
    ...client,
    phone: null,
    sessionDate: null,
    emails: [],
    checklist: [],
    questionnaires: [],
  });
  expect((await (await call('/admin/clients?q=avery')).json()) as unknown[]).toHaveLength(1);
  expect(await (await call('/admin/clients?q=%27%20OR%201%3D1--')).json()).toEqual([]);
  expect(
    (
      await call(`/admin/clients/${created.id}`, 'PUT', {
        ...client,
        notes: 'Updated manually',
        expectedRevision: record.sharingRevision,
        phone: '+1 555 123 4567',
      })
    ).status,
  ).toBe(200);
  expect((await call('/admin/clients', 'POST', { ...client, email: 'bad' })).status).toBe(400);
  expect(
    (await call('/admin/clients', 'POST', { ...client, importInquiryId: 'forbidden' })).status,
  ).toBe(400);
});

test('long and wildcard-looking client searches stay literal within the accepted 200-character limit', async () => {
  const name = 'A'.repeat(80);
  const created = await call('/admin/clients', 'POST', {
    ...client,
    firstName: name,
    lastName: 'Literal_%!',
  });
  expect(created.status).toBe(201);
  for (const query of [name.toLowerCase(), 'Literal_%!', '_%!']) {
    const result = await call('/admin/clients?q=' + encodeURIComponent(query));
    expect(result.status).toBe(200);
    expect(await result.json()).toHaveLength(1);
  }
  const absent = await call('/admin/clients?q=' + encodeURIComponent('B'.repeat(200)));
  expect(absent.status).toBe(200);
  expect(await absent.json()).toEqual([]);
});
test('checklist master propagates atomically while preserving each client state through rename, reorder and repeated saves', async () => {
  await existing();
  const first = [
    { id: ids[0], label: 'Planning', sortOrder: 0 },
    { id: ids[1], label: 'Session', sortOrder: 1 },
  ];
  expect((await call('/admin/checklist', 'PUT', first)).status).toBe(200);
  expect(
    (await call(`/admin/clients/${ids[0]}/checklist/${ids[0]}`, 'PUT', { completed: true })).status,
  ).toBe(200);
  const next = [
    { id: ids[2], label: 'Delivery', sortOrder: 0 },
    { id: ids[0], label: 'Plan together', sortOrder: 1 },
  ];
  for (let repeat = 0; repeat < 2; repeat++)
    expect((await call('/admin/checklist', 'PUT', next)).status).toBe(200);
  for (const [index, id] of ids.slice(0, 2).entries()) {
    const detail = (await (await call(`/admin/clients/${id}`)).json()) as {
      checklist: { itemId: string; label: string; completedAt: string | null }[];
    };
    expect(detail.checklist).toEqual([
      { itemId: ids[2], label: 'Delivery', completedAt: null },
      {
        itemId: ids[0],
        label: 'Plan together',
        completedAt: index === 0 ? now().toISOString() : null,
      },
    ]);
  }
  expect((await env.DB.prepare('SELECT * FROM client_checklist_state').all()).results).toHaveLength(
    4,
  );
  const created = await call('/admin/clients', 'POST', client);
  expect(created.status).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  expect(
    (
      (await (await call(`/admin/clients/${id}`)).json()) as {
        checklist: { completedAt: string | null }[];
      }
    ).checklist.map((item) => item.completedAt),
  ).toEqual([null, null]);
});
test('a failed master propagation restores the master and every client state', async () => {
  await existing();
  const original = [{ id: ids[0], label: 'Planning', sortOrder: 0 }];
  expect((await call('/admin/checklist', 'PUT', original)).status).toBe(200);
  await call(`/admin/clients/${ids[0]}/checklist/${ids[0]}`, 'PUT', { completed: true });
  const before = (
    await env.DB.prepare('SELECT * FROM client_checklist_state ORDER BY client_id').all()
  ).results;
  await env.DB.exec(
    "CREATE TRIGGER fail_checklist_state BEFORE INSERT ON client_checklist_state WHEN NEW.item_id='01K00000000000000000000002' BEGIN SELECT RAISE(ABORT,'synthetic propagation failure'); END;",
  );
  expect(
    (
      await call('/admin/checklist', 'PUT', [
        ...original,
        { id: ids[1], label: 'Delivery', sortOrder: 1 },
      ])
    ).status,
  ).toBe(500);
  expect(await (await call('/admin/checklist')).json()).toEqual(original);
  expect(
    (await env.DB.prepare('SELECT * FROM client_checklist_state ORDER BY client_id').all()).results,
  ).toEqual(before);
});
test('client deletion requires a durable ID/time-only receipt, cascades and is safely retryable after interruption', async () => {
  const response = await call('/admin/clients', 'POST', client);
  expect(response.status).toBe(201);
  const { id } = (await response.json()) as { id: string };
  await call('/admin/checklist', 'PUT', [{ id: ids[0], label: 'Planning', sortOrder: 0 }]);
  const broken = new Proxy(env.RECOVERY, {
    get(target, key) {
      if (key === 'put')
        return () => {
          throw new Error('synthetic receipt failure');
        };
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  expect(
    (await call(`/admin/clients/${id}`, 'DELETE', undefined, { ...env, RECOVERY: broken })).status,
  ).toBe(500);
  expect((await call(`/admin/clients/${id}`)).status).toBe(200);
  await env.DB.exec(
    "CREATE TRIGGER fail_client_delete BEFORE DELETE ON clients BEGIN SELECT RAISE(ABORT,'synthetic interruption'); END;",
  );
  expect((await call(`/admin/clients/${id}`, 'DELETE')).status).toBe(500);
  const receipt = await env.RECOVERY.get(`client-deletions/${id}.json`);
  expect(receipt).not.toBeNull();
  expect(await receipt!.json()).toEqual({ clientId: id, deletedAt: now().toISOString() });
  await env.DB.exec('DROP TRIGGER fail_client_delete');
  expect((await call(`/admin/clients/${id}`, 'DELETE')).status).toBe(204);
  expect((await call(`/admin/clients/${id}`)).status).toBe(404);
  expect((await env.DB.prepare('SELECT * FROM client_checklist_state').all()).results).toHaveLength(
    0,
  );
  expect((await call(`/admin/clients/${id}`, 'DELETE')).status).toBe(204);
});
test('template replacements preserve retained references and reject unknown placeholders or pasted questionnaire URLs', async () => {
  const template = {
    id: ids[0],
    name: 'Welcome',
    subject: 'Hello {{firstName}}',
    body: 'Your {{shootType}} session: {{questionnaireLink}}',
    sortOrder: 0,
  };
  expect((await call('/admin/templates', 'PUT', [template])).status).toBe(200);
  expect(await (await call('/admin/templates')).json()).toEqual([template]);
  for (const changes of [
    { subject: '{{unknown}}' },
    { body: `Open ${env.WEB_ORIGIN}/q/${'a'.repeat(43)}` },
  ])
    expect((await call('/admin/templates', 'PUT', [{ ...template, ...changes }])).status).toBe(400);
  expect(await (await call('/admin/templates')).json()).toEqual([template]);
  expect((await call('/admin/templates', 'PUT', [])).status).toBe(200);
  expect(await (await call('/admin/templates')).json()).toEqual([]);
});
test('concurrent deletions preserve both ledger entries; missing receipts or ledger fail closed', async () => {
  const first = (await (await call('/admin/clients', 'POST', client)).json()) as { id: string };
  const second = (await (
    await call('/admin/clients', 'POST', { ...client, firstName: 'Blake' })
  ).json()) as { id: string };
  const responses = await Promise.all([
    call(`/admin/clients/${first.id}`, 'DELETE'),
    call(`/admin/clients/${second.id}`, 'DELETE'),
  ]);
  expect(responses.map((response) => response.status)).toEqual([204, 204]);
  const ledger = await readDeletionLedger(env);
  expect(ledger.receipts.map((receipt) => receipt.clientId).sort()).toEqual(
    [first.id, second.id].sort(),
  );
  await env.RECOVERY.delete(`client-deletions/${first.id}.json`);
  await expect(readDeletionLedger(env)).rejects.toThrow();
  await env.RECOVERY.delete(DELETION_HEAD);
  expect((await call('/admin/clients', 'POST', client)).status).toBe(500);
  expect(await env.RECOVERY.head(DELETION_HEAD)).toBeNull();
});
test('retained template IDs keep sent-email associations through name swaps', async () => {
  await existing();
  const a = { id: ids[0], name: 'First', subject: 'One', body: 'Synthetic message', sortOrder: 0 },
    b = { ...a, id: ids[1], name: 'Second', sortOrder: 1 };
  expect((await call('/admin/templates', 'PUT', [a, b])).status).toBe(200);
  await env.DB.prepare(
    "INSERT INTO client_emails (id,client_id,template_id,subject,body,gmail_message_id,sent_at) VALUES (?,?,?,'Synthetic subject','Synthetic body','synthetic',?)",
  )
    .bind(ids[2], ids[0], ids[0], now().toISOString())
    .run();
  expect(
    (
      await call('/admin/templates', 'PUT', [
        { ...a, name: 'Second' },
        { ...b, name: 'First' },
      ])
    ).status,
  ).toBe(200);
  expect(
    (await env.DB.prepare('SELECT template_id FROM client_emails').first<{ template_id: string }>())
      ?.template_id,
  ).toBe(ids[0]);
  expect((await call('/admin/templates', 'PUT', [b])).status).toBe(200);
  expect(
    (
      await env.DB.prepare('SELECT template_id FROM client_emails').first<{
        template_id: string | null;
      }>()
    )?.template_id,
  ).toBeNull();
});
