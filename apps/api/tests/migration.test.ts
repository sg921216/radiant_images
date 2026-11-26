import { applyD1Migrations, reset } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { imageKeys } from '../src/services/images';
import { SERVICE_CATEGORY_IDS } from '@radiant/shared';

const migrationName = '0004_radiant_v1.sql';
const services = ['maternity', 'newborn', 'family'];
const photoTags = [...services, 'general'];
const timestamp = '2026-11-15T12:00:00.000Z';
const dependentTables = [
  'client_checklist_state',
  'questionnaire_invites',
  'questionnaire_responses',
  'client_emails',
] as const;

function fixtureId(n: number) {
  return String(n).padStart(26, '0');
}

async function seedLegacy(extraLegacyValue = false) {
  // The suite normally opens the latest schema. This journey starts on 001.
  await reset();
  const legacy = env.TEST_MIGRATIONS.filter((m) => /^000[1-3]_/.test(m.name));
  expect(legacy).toHaveLength(3);
  if (extraLegacyValue) {
    // Model a legacy import with a value outside the three convertible services.
    const original = legacy[0]!;
    legacy[0] = {
      ...original,
      queries: original.queries.map((sql) =>
        sql.replaceAll("'newborn','family'", "'newborn','family','retired'"),
      ),
    };
  }
  await applyD1Migrations(env.DB, legacy);
  const db = env.DB;
  await db.batch([
    ...services.map((service, i) =>
      db
        .prepare(
          'INSERT INTO clients (id,first_name,last_name,email,shoot_type,session_date,notes) VALUES (?,?,?,?,?,?,?)',
        )
        .bind(
          fixtureId(i + 1),
          'Example',
          service,
          'fixture@example.invalid',
          service,
          '2026-12-01',
          'Synthetic note',
        ),
    ),
    ...photoTags.map((tag, i) =>
      db
        .prepare(
          'INSERT INTO gallery_images (id,tag,alt_text,sort_order,width,height,original_width,original_height,original_mime,original_bytes) VALUES (?,?,?,?,60,40,120,80,?,100)',
        )
        .bind(fixtureId(i + 10), tag, 'Approved test pattern', 4 - i, 'image/png'),
    ),
    db
      .prepare('INSERT INTO checklist_items (id,label,sort_order) VALUES (?,?,0)')
      .bind(fixtureId(20), 'Prepare'),
    db
      .prepare('INSERT INTO client_checklist_state VALUES (?,?,?)')
      .bind(fixtureId(1), fixtureId(20), timestamp),
    db
      .prepare(
        'INSERT INTO questionnaire_invites (id,client_id,token_hash,questions_snapshot,sent_at,expires_at,submitted_at) VALUES (?,?,?,?,?,?,?)',
      )
      .bind(
        fixtureId(21),
        fixtureId(1),
        'a'.repeat(64),
        '[]',
        timestamp,
        '2026-12-15T12:00:00.000Z',
        timestamp,
      ),
    db
      .prepare('INSERT INTO questionnaire_responses VALUES (?,?,?)')
      .bind(fixtureId(21), '{}', timestamp),
    db
      .prepare(
        'INSERT INTO client_emails (id,client_id,questionnaire_invite_id,subject,body,gmail_message_id,sent_at) VALUES (?,?,?,?,?,?,?)',
      )
      .bind(
        fixtureId(22),
        fixtureId(1),
        fixtureId(21),
        'Example',
        'Synthetic history',
        'fixture-mail',
        timestamp,
      ),
  ]);
  const keys = photoTags.flatMap((_, i) => imageKeys(fixtureId(i + 10)));
  await Promise.all(keys.map((key) => env.MEDIA.put(key, 'synthetic media')));
}

async function rows(sql: string) {
  return (await env.DB.prepare(sql).all()).results;
}

async function snapshot() {
  return {
    photos: await rows('SELECT * FROM gallery_images ORDER BY sort_order'),
    clients: await rows('SELECT * FROM clients ORDER BY id'),
    dependants: await Promise.all(
      dependentTables.map((table) => rows(`SELECT * FROM ${table} ORDER BY 1,2`)),
    ),
    indexes: await rows(
      "SELECT name FROM sqlite_master WHERE type='index' AND sql IS NOT NULL ORDER BY name",
    ),
    journal: await rows('SELECT name FROM d1_migrations ORDER BY id'),
    media: (await env.MEDIA.list()).objects.map(({ key, etag }) => ({ key, etag })),
  };
}

const migrate = () =>
  applyD1Migrations(
    env.DB,
    env.TEST_MIGRATIONS.filter((m) => m.name === migrationName),
  );

test('the populated 001 graph moves to stable service IDs and General without losing data', async () => {
  await seedLegacy();
  const before = await snapshot();
  await migrate();
  const after = await snapshot();
  expect(after.journal).toEqual([...before.journal, { name: migrationName }]);
  expect(after.dependants).toEqual(before.dependants);
  expect(after.indexes).toEqual(expect.arrayContaining(before.indexes));
  expect(after.media).toEqual(before.media);
  const categories = await rows(
    'SELECT id, service_key FROM categories WHERE service_key IS NOT NULL',
  );
  expect(categories.map((row) => row.service_key).sort()).toEqual([...services].sort());
  for (const { id } of categories) expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  const categoryFor = new Map(categories.map((row) => [row.service_key, row.id]));
  expect(Object.fromEntries(categoryFor)).toEqual(SERVICE_CATEGORY_IDS);
  const [site] = await rows('SELECT * FROM site_content WHERE id=1');
  const revisions = Object.entries(site!)
    .filter(([column]) => column.endsWith('_revision'))
    .map(([, value]) => value);
  expect(revisions).toHaveLength(11);
  expect(new Set(revisions).size).toBe(11);
  for (const revision of revisions) expect(revision).toMatch(/^[0-9a-f]{32}$/);
  expect(
    (await rows("SELECT name FROM sqlite_master WHERE type='table'")).map((row) => row.name),
  ).toEqual(
    expect.arrayContaining([
      'testimonials',
      'client_session_details',
      'client_session_links',
      'client_session_codes',
      'client_session_grants',
      'verification_history_receipts',
    ]),
  );
  expect(after.photos).toEqual(
    before.photos.map(({ tag, ...rest }) => ({
      ...rest,
      category_id: tag === 'general' ? null : categoryFor.get(tag),
    })),
  );
  expect(after.clients).toEqual(
    before.clients.map(({ shoot_type, ...rest }) => ({
      ...rest,
      session_type_id: categoryFor.get(shoot_type),
      sharing_revision: expect.stringMatching(/^[a-f0-9]{32}$/),
    })),
  );
  expect(await rows('PRAGMA foreign_key_check')).toEqual([]);
  await expect(
    env.DB.prepare('UPDATE client_emails SET client_id=? WHERE id=?')
      .bind(fixtureId(2), fixtureId(22))
      .run(),
  ).rejects.toThrow();
  await migrate();
  expect(await snapshot()).toEqual(after);
});

test.each([
  ['gallery_images', 'tag', fixtureId(10)],
  ['clients', 'shoot_type', fixtureId(1)],
])('an unmapped %s value leaves the legacy graph and journal intact', async (table, column, id) => {
  await seedLegacy(true);
  await env.DB.prepare(`UPDATE ${table} SET ${column}='retired' WHERE id=?`).bind(id).run();
  const before = await snapshot();
  await expect(migrate()).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});

test('a late constraint failure rolls back the whole migration before a clean retry', async () => {
  await seedLegacy();
  const before = await snapshot();
  const migration = env.TEST_MIGRATIONS.find((m) => m.name === migrationName);
  const failed = {
    name: migrationName,
    queries: [...(migration?.queries ?? []), 'INSERT INTO lifecycle_state (id) VALUES (2)'],
  };
  await expect(applyD1Migrations(env.DB, [failed])).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  await migrate();
  expect(await rows('SELECT name FROM d1_migrations ORDER BY id')).toEqual([
    ...before.journal,
    { name: migrationName },
  ]);
  expect(await rows('PRAGMA foreign_key_check')).toEqual([]);
});
