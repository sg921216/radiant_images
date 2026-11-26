import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { seedLocalDatabase } from '../src/db/seedData';
import { retireSessionGeneration } from '../src/services/sessionShare';
import {
  checkFixtureRetirement,
  inspectFixtureShares,
  type RecoveredSessionResponses,
} from '../../../scripts/session-rotation-fixture';

const at = new Date('2026-11-13T12:04:03.456Z');

async function seedShare(id: string, generation: string) {
  const db = env.DB;
  await db.batch([
    db
      .prepare(
        "INSERT INTO clients (id,first_name,last_name,email,session_type_id) VALUES (?,'Studio','Fixture','studio@example.invalid','01K00000000000000000000003')",
      )
      .bind(id),
    db
      .prepare(
        "INSERT INTO client_session_details(client_id,client_message) VALUES (?,'Retain the session message')",
      )
      .bind(id),
    db
      .prepare(
        'INSERT INTO client_session_links(id,client_id,generation_id,token_hash,recipient_hash) VALUES(?,?,?,lower(hex(randomblob(32))),lower(hex(randomblob(32))))',
      )
      .bind(id, id, generation),
    db
      .prepare(
        "INSERT INTO client_session_codes(link_id,issuance_id,code_hash,requested_at,expires_at) VALUES(?,?,lower(hex(randomblob(32))),'2026-11-13T12:00:00.000Z','2026-11-13T12:15:00.000Z')",
      )
      .bind(id, id),
    db
      .prepare(
        "INSERT INTO client_session_grants(link_id,grant_hash,created_at,expires_at) VALUES(?,lower(hex(randomblob(32))),'2026-11-13T12:00:00.000Z','2026-12-13T12:00:00.000Z')",
      )
      .bind(id),
  ]);
}
function states() {
  return env.DB.prepare(
    `SELECT l.id, c.sharing_revision AS revision, l.retired_at AS retired,
    (token_hash IS NOT NULL OR recipient_hash IS NOT NULL) AS identifiable,
    (d.client_message='Retain the session message') AS retained,
    (SELECT count(*) FROM client_session_codes WHERE link_id=l.id AND used_at IS NULL AND expires_at>?) AS codes,
    (SELECT count(*) FROM client_session_grants WHERE link_id=l.id AND expires_at>?) AS grants
    FROM client_session_links l JOIN clients c ON c.id=l.client_id
    JOIN client_session_details d ON d.client_id=c.id ORDER BY l.id`,
  )
    .bind(at.toISOString(), at.toISOString())
    .all<{
      id: string;
      revision: string;
      retired: string | null;
      identifiable: number;
      retained: number;
      codes: number;
      grants: number;
    }>()
    .then((r) => r.results);
}
beforeEach(async () => {
  await seedLocalDatabase(env.DB, true);
  await seedShare('a', 'outgoing');
  await seedShare('b', 'outgoing');
  await seedShare('c', 'current');
});
test('retirement closes every outgoing share atomically and a retry preserves revisions', async () => {
  const before = await states();
  expect(before.map((r) => [r.codes, r.grants])).toEqual([
    [1, 1],
    [1, 1],
    [1, 1],
  ]);
  expect(await retireSessionGeneration(env.DB, 'outgoing', at)).toBe(2);
  const after = await states();
  expect(
    after
      .slice(0, 2)
      .every(
        (r, i) =>
          r.retired === at.toISOString() &&
          !r.identifiable &&
          r.retained === 1 &&
          r.codes === 0 &&
          r.grants === 0 &&
          r.revision !== before[i]!.revision,
      ),
  ).toBe(true);
  expect(after[2]).toEqual(before[2]);
  expect(await retireSessionGeneration(env.DB, 'outgoing', new Date(+at + 1000))).toBe(0);
  expect(await states()).toEqual(after);
});
test('an interrupted retirement leaves both shares and their revisions intact for retry', async () => {
  const before = await states();
  await env.DB.exec(
    "CREATE TRIGGER interrupted_retirement BEFORE UPDATE OF retired_at ON client_session_links WHEN OLD.id='b' BEGIN SELECT RAISE(ABORT,'fixture interruption'); END;",
  );
  try {
    await expect(retireSessionGeneration(env.DB, 'outgoing', at)).rejects.toThrow();
    expect(await states()).toEqual(before);
  } finally {
    await env.DB.exec('DROP TRIGGER interrupted_retirement');
  }
  expect(await retireSessionGeneration(env.DB, 'outgoing', at)).toBe(2);
  expect((await states()).map((r) => r.codes + r.grants)).toEqual([0, 0, 2]);
});

test('rollback evidence requires two distinct live shares, live proofs and permanent retirement markers', async () => {
  const inspect = (ids: readonly [string, string], time = at) =>
    inspectFixtureShares(env.DB, ids, time);
  await expect(inspect(['a', 'a'])).rejects.toThrow('distinct');
  await expect(inspect(['a', 'c'])).rejects.toThrow('outgoing generation');
  await expect(inspect(['a', 'b'], new Date('2026-11-13T12:15:00.000Z'))).rejects.toThrow(
    'unexpired',
  );
  const evidence = await inspect(['a', 'b']);
  expect(evidence.earliestDeadline).toBe(Date.parse('2026-11-13T12:15:00.000Z'));
  await expect(checkFixtureRetirement(env.DB, evidence.generation, 2)).rejects.toThrow(
    'incomplete',
  );
  await env.DB.prepare("UPDATE client_session_codes SET used_at=? WHERE link_id='b'")
    .bind(at.toISOString())
    .run();
  await expect(inspect(['a', 'b'])).rejects.toThrow('unexpired');
  await retireSessionGeneration(env.DB, evidence.generation, at);
  await checkFixtureRetirement(env.DB, evidence.generation, 2);
  await env.DB.prepare("DELETE FROM client_session_links WHERE id='a'").run();
  await expect(checkFixtureRetirement(env.DB, evidence.generation, 2)).rejects.toThrow(
    'incomplete',
  );
});

test('recovered access evidence requires both neutral responses and current retirement rows', async () => {
  const neutral = {
    status: 404,
    body: { error: { code: 'not_available', message: 'This page is not available.' } },
  };
  const missingRoute = { status: 404, body: { error: { code: 'not_found' } } };
  const responses = { rememberedView: neutral, verification: neutral };
  const check = (observed: RecoveredSessionResponses) =>
    checkFixtureRetirement(env.DB, 'outgoing', 2, observed);

  await retireSessionGeneration(env.DB, 'outgoing', at);
  await expect(check({ ...responses, verification: { ...neutral, status: 400 } })).rejects.toThrow(
    'verification',
  );
  await expect(check({ ...responses, rememberedView: missingRoute })).rejects.toThrow('view');
  await expect(
    check({ ...responses, verification: { ...neutral, body: { ...neutral.body, summary: {} } } }),
  ).rejects.toThrow('verification');
  await expect(check(responses)).resolves.toBeUndefined();

  await env.DB.prepare(
    `INSERT INTO client_session_codes(link_id,issuance_id,code_hash,requested_at,expires_at)
     VALUES ('b','evidence-control',lower(hex(randomblob(32))),?,?)`,
  )
    .bind(at.toISOString(), new Date(+at + 60000).toISOString())
    .run();
  await expect(check(responses)).rejects.toThrow('retirement is incomplete');
});
