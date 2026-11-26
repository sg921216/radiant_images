import { env } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { seedLocalDatabase } from '../src/db/seedData';
import { createBackup, restoreBackup, reopenAfterRestore } from '../src/services/backup';
import { deleteClient, DELETION_HEAD, readDeletionLedger } from '../src/services/clientDeletion';
import { maintain, healthSignal, runScheduled } from '../src/scheduled';
import type { Env } from '../src/env';
import { imageKeys, deleteImage } from '../src/services/images';
import { restoreMedia } from '../src/services/mediaRecovery';
import { createApp } from './helpers/app';
import { sha256 } from '../src/services/crypto';
import {
  recoverySnapshot,
  putRecoverySnapshot,
  recoveryClientId,
  recoveryKey,
  recoveryTime,
  recoveryLifetime,
} from './helpers/recovery-copy';
const now = new Date('2026-11-14T12:00:00Z');
const later = (days: number) => new Date(now.getTime() + days * 86400000);
const ids = [
  '01K00000000000000000000001',
  '01K00000000000000000000002',
  '01K00000000000000000000003',
];
beforeEach(async () => {
  await seedLocalDatabase(env.DB, true);
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO clients(id,first_name,last_name,email,session_type_id) VALUES (?,'Synthetic','Deleted','private@example.invalid','01K00000000000000000000003'),(?,'Synthetic','Retained','retained@example.invalid','01K00000000000000000000003')",
    ).bind(ids[0], ids[1]),
    env.DB.prepare(
      "INSERT INTO questionnaire_invites(id,client_id,token_hash,questions_snapshot,sent_at,expires_at) VALUES (?,?,?,'[]',?,?)",
    ).bind(
      ids[2],
      ids[1],
      await sha256('a'.repeat(43)),
      now.toISOString(),
      later(30).toISOString(),
    ),
    env.DB.prepare(
      "INSERT INTO client_emails(id,client_id,questionnaire_invite_id,subject,body,gmail_message_id,sent_at) VALUES (?,?,?,'Synthetic','[questionnaire link omitted]','synthetic',?)",
    ).bind(ids[0], ids[1], ids[2], now.toISOString()),
    env.DB.prepare(
      'INSERT INTO exchange_codes(code_hash,owner_email,expires_at) VALUES (?,?,?)',
    ).bind('b'.repeat(64), 'owner@example.invalid', later(-1).toISOString()),
    env.DB.prepare('INSERT INTO inquiry_dedupe(hash,expires_at) VALUES (?,?)').bind(
      'c'.repeat(64),
      later(-1).toISOString(),
    ),
  ]);
});
test('private backup excludes transient state and restore replays independent deletion receipts before reopening', async () => {
  const key = await createBackup(env, now);
  const object = await env.RECOVERY.get(key);
  expect(object).not.toBeNull();
  const text = await object!.text();
  expect(text.includes('exchange_codes')).toBe(false);
  expect(text.includes('inquiry_dedupe')).toBe(false);
  expect(text.includes('a'.repeat(43))).toBe(false);
  expect(text).toContain('[questionnaire link omitted]');
  await deleteClient(env, ids[0]!, now, 'owner@example.invalid', 'synthetic');
  await env.DB.prepare("UPDATE clients SET notes='After backup'").run();
  await restoreBackup(env, key, later(1));
  expect((await createApp().request('/public/bootstrap', {}, env)).status).toBe(503);
  expect(await env.DB.prepare('SELECT id FROM clients WHERE id=?').bind(ids[0]).first()).toBeNull();
  expect(await env.DB.prepare('SELECT notes FROM clients WHERE id=?').bind(ids[1]).first()).toEqual(
    { notes: '' },
  );
  expect(
    await env.DB.prepare('SELECT body,questionnaire_invite_id FROM client_emails').first(),
  ).toEqual({ body: '[questionnaire link omitted]', questionnaire_invite_id: ids[2] });
  expect((await readDeletionLedger(env)).receipts).toHaveLength(1);
  await reopenAfterRestore(env);
  expect((await createApp().request('/public/bootstrap', {}, env)).status).toBe(200);
});

test.each([1, 2] as const)(
  'restores an independently written v%i copy on its last eligible millisecond',
  async (version) => {
    const copy = await recoverySnapshot(version);
    expect(Object.keys(copy.tables)).toHaveLength(version === 1 ? 17 : 21);
    await putRecoverySnapshot(copy);
    const deadline = recoveryTime.getTime() + recoveryLifetime;
    await restoreBackup(env, recoveryKey, new Date(deadline - 1));
    expect(
      await env.DB.prepare('SELECT notes FROM clients WHERE id=?')
        .bind(recoveryClientId)
        .first('notes'),
    ).toBe('Saved at capture');
    if (version === 2) {
      expect(
        await env.DB.prepare('SELECT client_message FROM client_session_details WHERE client_id=?')
          .bind(recoveryClientId)
          .first('client_message'),
      ).toBe('Saved private session details');
      expect(
        await env.DB.prepare('SELECT home_intro_md FROM site_content WHERE id=1').first(
          'home_intro_md',
        ),
      ).toBe('Independently captured introduction.');
    }
    await reopenAfterRestore(env);
    await expect(restoreBackup(env, recoveryKey, new Date(deadline))).rejects.toThrow(
      'backup_expired',
    );
    await expect(reopenAfterRestore(env)).rejects.toThrow('restore_not_verified');
  },
);

for (const version of [1, 2] as const) {
  test.each([
    ['wrong ledger', 'backup_ledger_mismatch'],
    ['future generation', 'backup_ledger_mismatch'],
    ['missing manifest entry', 'backup_tables_invalid'],
    ['transient manifest entry', 'backup_tables_invalid'],
    ['unknown column', 'backup_columns_invalid'],
    ['bad checksum', 'backup_checksum_failed'],
  ] as const)(
    `refuses %s in v${version} before replacing durable records`,
    async (change, reason) => {
      const copy = await recoverySnapshot(version);
      switch (change) {
        case 'wrong ledger':
          copy.ledgerId = copy.ledgerId === '1'.repeat(32) ? '2'.repeat(32) : '1'.repeat(32);
          break;
        case 'future generation':
          copy.generation += 1;
          break;
        case 'missing manifest entry':
          delete copy.tables.faq_entries;
          break;
        case 'transient manifest entry':
          copy.tables.client_session_grants = [];
          break;
        case 'unknown column':
          copy.tables.clients![0]!.unexpected = 1;
          break;
      }
      await putRecoverySnapshot(copy);
      if (change === 'bad checksum') {
        const saved = (await env.RECOVERY.get(recoveryKey))!;
        const envelope = await saved.json<{ sha256: string; snapshot: unknown }>();
        await env.RECOVERY.put(
          recoveryKey,
          JSON.stringify({ ...envelope, sha256: '0'.repeat(64) }),
        );
      }
      await expect(restoreBackup(env, recoveryKey, later(1))).rejects.toThrow(reason);
      expect(
        await env.DB.prepare('SELECT notes FROM clients WHERE id=?')
          .bind(recoveryClientId)
          .first('notes'),
      ).toBe('');
      await expect(reopenAfterRestore(env)).rejects.toThrow('restore_not_verified');
      expect((await createApp().request('/public/bootstrap', {}, env)).status).toBe(503);
    },
  );
}

test('a 16 MiB envelope verifies and one extra byte preserves the last copy and signals failure', async () => {
  const rowCount = 512;
  // Measure serialized overhead using the actual writer before adding ASCII body bytes.
  await env.DB.prepare(
    `WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<?)
     INSERT INTO client_emails(id,client_id,subject,body,gmail_message_id,sent_at)
     SELECT printf('01S%023d',i),?,'Synthetic capacity fixture','',printf('capacity-%d',i),? FROM seq`,
  )
    .bind(rowCount, recoveryClientId, now.toISOString())
    .run();
  const baseline = await createBackup(env, now);
  const initial = await env.RECOVERY.head(baseline);
  expect(initial).not.toBeNull();
  const maximum = 16 * 1024 ** 2;
  const remaining = maximum - initial!.size;
  await env.DB.prepare(
    `UPDATE client_emails SET body = printf('%.*c', ? + (CAST(substr(id,4) AS INTEGER) <= ?), 'x')
     WHERE subject='Synthetic capacity fixture'`,
  )
    .bind(Math.floor(remaining / rowCount), remaining % rowCount)
    .run();
  const key = await createBackup(env, now);
  const verified = await env.RECOVERY.head(key);
  expect(verified?.size).toBe(maximum);
  await env.DB.prepare(
    "UPDATE client_emails SET body=body || 'x' WHERE gmail_message_id='capacity-1'",
  ).run();
  const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
  const provider = vi.fn<typeof fetch>().mockRejectedValue(new Error('Unexpected provider call'));
  try {
    await expect(
      runScheduled('0 3 * * *', env, { now: () => now, fetch: provider }),
    ).rejects.toThrow('maintenance_failed');
    expect(provider).not.toHaveBeenCalled();
    const status = await env.RECOVERY.get('operations/backup.json');
    expect(await status?.json()).toMatchObject({ status: 'error' });
    const signals = errorLog.mock.calls.map(
      ([line]) => JSON.parse(String(line)) as Record<string, unknown>,
    );
    expect(signals).toContainEqual(
      expect.objectContaining({ action: 'operations.failed', outcome: 'error' }),
    );
    for (const signal of signals) {
      expect(Object.keys(signal).sort()).toEqual(['action', 'code', 'outcome', 'requestId']);
      expect(JSON.stringify(signal)).not.toMatch(/@|Synthetic|backups\/|capacity-1/);
    }
  } finally {
    errorLog.mockRestore();
  }
  const objects = (await env.RECOVERY.list({ prefix: 'backups/' })).objects;
  expect(objects.map((object) => object.key).sort()).toEqual([baseline, key].sort());
  expect((await env.RECOVERY.head(key))?.etag).toBe(verified!.etag);
}, 30_000);

const acceptedIssuance = '01K00000000000000000000061';
const uncertainIssuance = '01K00000000000000000000062';
const deletedIssuance = '01K00000000000000000000063';
const acceptanceTime = new Date(now.getTime() - 3_000).toISOString();
type HistoryRow = {
  id: string;
  client_id: string;
  template_id: string | null;
  questionnaire_invite_id: string | null;
  subject: string;
  body: string;
  gmail_message_id: string;
  sent_at: string;
};

async function seedReceipts() {
  // Supply committed provider evidence on the old schema, before the new reader/writer exists.
  // On migrated runs the receipts must use the table installed by the application migration.
  if (
    !(await env.DB.prepare(
      "SELECT name FROM d1_migrations WHERE name='0004_radiant_v1.sql'",
    ).first())
  )
    await env.DB.exec(
      'CREATE TABLE verification_history_receipts (issuance_id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id) ON DELETE CASCADE, reserved_at TEXT NOT NULL, gmail_message_id TEXT, accepted_at TEXT)',
    );
  const insert = env.DB.prepare(
    'INSERT INTO verification_history_receipts (issuance_id,client_id,reserved_at,gmail_message_id,accepted_at) VALUES (?,?,?,?,?)',
  );
  const reservedAt = new Date(now.getTime() - 5_000).toISOString();
  await env.DB.batch([
    insert.bind(
      acceptedIssuance,
      recoveryClientId,
      reservedAt,
      'synthetic-accepted',
      acceptanceTime,
    ),
    insert.bind(uncertainIssuance, recoveryClientId, reservedAt, null, null),
    insert.bind(deletedIssuance, ids[0], reservedAt, 'synthetic-deleted', acceptanceTime),
  ]);
}

async function readHistoryCopy(key: string) {
  const saved = await env.RECOVERY.get(key);
  expect(saved).not.toBeNull();
  const text = await saved!.text();
  const envelope = JSON.parse(text) as {
    snapshot: { version: number; tables: { client_emails: HistoryRow[] } };
  };
  expect.soft(envelope.snapshot.version).toBe(2);
  expect.soft(text.includes('verification_history_receipts')).toBe(false);
  expect.soft(text.includes(uncertainIssuance)).toBe(false);
  const history = envelope.snapshot.tables.client_emails;
  expect.soft(history.filter((r) => r.id === uncertainIssuance)).toHaveLength(0);
  for (const [id, client, provider] of [
    [acceptedIssuance, recoveryClientId, 'synthetic-accepted'],
    [deletedIssuance, ids[0], 'synthetic-deleted'],
  ]) {
    const matches = history.filter((r) => r.id === id);
    expect.soft(matches.length, 'one ordinary row per accepted issuance').toBe(1);
    const row = matches[0];
    if (row) {
      expect(
        row.client_id === client &&
          row.gmail_message_id === provider &&
          row.sent_at === acceptanceTime,
      ).toBe(true);
      expect(row.template_id).toBeNull();
      expect(row.questionnaire_invite_id).toBeNull();
      expect(row.body.includes('[access code omitted]')).toBe(true);
    }
  }
  return history;
}

test.each(['pending repair', 'concurrent repair', 'identical row'] as const)(
  'a backup during %s recovers each confirmed issuance once and respects later deletion',
  async (state) => {
    await seedReceipts();
    const provider = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected external request'));
    try {
      if (state === 'identical row') {
        const initial = await readHistoryCopy(await createBackup(env, now));
        const row = initial.find((r) => r.id === acceptedIssuance);
        expect(row !== undefined).toBe(true);
        await env.DB.prepare(
          'INSERT INTO client_emails (id,client_id,template_id,questionnaire_invite_id,subject,body,gmail_message_id,sent_at) VALUES (?,?,?,?,?,?,?,?)',
        )
          .bind(
            row!.id,
            row!.client_id,
            row!.template_id,
            row!.questionnaire_invite_id,
            row!.subject,
            row!.body,
            row!.gmail_message_id,
            row!.sent_at,
          )
          .run();
      }
      const [key] = await Promise.all([
        createBackup(env, now),
        state === 'concurrent repair'
          ? maintain(env, { now: () => now, fetch: provider })
          : Promise.resolve(),
      ]);
      const history = await readHistoryCopy(key);
      if (state === 'concurrent repair') {
        expect
          .soft(
            await env.DB.prepare('SELECT count(*) AS n FROM client_emails WHERE id=?')
              .bind(acceptedIssuance)
              .first('n'),
            'concurrent repair committed',
          )
          .toBe(1);
      }
      await deleteClient(env, ids[0]!, later(1), 'owner@example.invalid', 'recovery-delete');
      await restoreBackup(env, key, later(1));
      await reopenAfterRestore(env);
      const rows = (
        await env.DB.prepare('SELECT * FROM client_emails WHERE id IN (?,?,?) ORDER BY id')
          .bind(acceptedIssuance, uncertainIssuance, deletedIssuance)
          .all<HistoryRow>()
      ).results;
      expect(rows.map((r) => r.id)).toEqual([acceptedIssuance]);
      expect(
        rows[0]?.sent_at === acceptanceTime && rows[0].body.includes('[access code omitted]'),
      ).toBe(true);
      expect(rows[0]?.body === history.find((r) => r.id === acceptedIssuance)?.body).toBe(true);
      expect(
        await env.DB.prepare('SELECT count(*) AS n FROM client_emails WHERE client_id=?')
          .bind(ids[0])
          .first('n'),
      ).toBe(0);
      expect(provider).not.toHaveBeenCalled();
    } finally {
      provider.mockRestore();
    }
  },
);

test('contradictory accepted history prevents a new recovery copy and reports a sanitized failure', async () => {
  const key = await createBackup(env, now);
  const previous = (await env.RECOVERY.head(key))!.etag;
  await seedReceipts();
  await env.DB.prepare(
    'INSERT INTO client_emails (id,client_id,subject,body,gmail_message_id,sent_at) VALUES (?,?,?,?,?,?)',
  )
    .bind(
      acceptedIssuance,
      recoveryClientId,
      'Session verification',
      '[access code omitted]',
      'synthetic-conflicting-provider',
      acceptanceTime,
    )
    .run();
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const provider = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 503 }));
  try {
    await expect(
      runScheduled('0 3 * * *', env, { now: () => now, fetch: provider }),
    ).rejects.toThrow('maintenance_failed');
    expect(await (await env.RECOVERY.get('operations/backup.json'))?.json()).toMatchObject({
      status: 'error',
    });
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/synthetic-|@|backups\/|01K000/);
    expect(provider).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
  expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects.map((o) => o.key)).toEqual([
    key,
  ]);
  expect((await env.RECOVERY.head(key))?.etag).toBe(previous);
});

test('new backups stop when combined media and recovery storage has no safe headroom', async () => {
  const media = new Proxy(env.MEDIA, {
    get: (target, key) =>
      key === 'list'
        ? async () => ({ objects: [{ size: 5 * 1024 ** 3 }], truncated: false })
        : typeof Reflect.get(target, key) === 'function'
          ? Reflect.get(target, key).bind(target)
          : Reflect.get(target, key),
  });
  const recovery = new Proxy(env.RECOVERY, {
    get: (target, key) =>
      key === 'list'
        ? async (options?: R2ListOptions) =>
            options?.prefix
              ? target.list(options)
              : { objects: [{ size: 1024 ** 3 }], truncated: false }
        : typeof Reflect.get(target, key) === 'function'
          ? Reflect.get(target, key).bind(target)
          : Reflect.get(target, key),
  });
  await expect(createBackup({ ...env, MEDIA: media, RECOVERY: recovery }, now)).rejects.toThrow(
    'storage_capacity_unavailable',
  );
  expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(0);
});
test('missing or incomplete independent ledger blocks restore and public access', async () => {
  const key = await createBackup(env, now);
  await deleteClient(env, ids[0]!, now, 'owner@example.invalid', 'synthetic');
  await env.RECOVERY.delete(`client-deletions/${ids[0]}.json`);
  await expect(restoreBackup(env, key, later(1))).rejects.toThrow();
  await expect(reopenAfterRestore(env)).rejects.toThrow();
  expect((await createApp().request('/public/bootstrap', {}, env)).status).toBe(503);
  await env.RECOVERY.delete(DELETION_HEAD);
  await expect(createBackup(env, later(1))).rejects.toThrow();
});
test('expired or corrupted copies cannot be restored and a failed import stays offline', async () => {
  const key = await createBackup(env, now);
  await expect(restoreBackup(env, key, later(30))).rejects.toThrow();
  expect((await createApp().request('/public/bootstrap', {}, env)).status).toBe(503);
  // The original private copy is untouched by a rejected restore.
  expect(await env.RECOVERY.head(key)).not.toBeNull();
});
test('maintenance removes expired transient state and recovery copies while retaining receipts for 31 days', async () => {
  const key = await createBackup(env, now);
  await deleteClient(env, ids[0]!, now, 'owner@example.invalid', 'synthetic');
  await restoreBackup(env, key, now);
  await reopenAfterRestore(env);
  expect((await env.RECOVERY.list({ prefix: 'restore-sources/' })).objects.length).toBe(2);
  const runtime = { now: () => later(28), fetch: async () => new Response('', { status: 503 }) };
  await maintain(env, runtime);
  expect(await env.RECOVERY.head(key)).toBeNull();
  expect((await env.RECOVERY.list({ prefix: 'restore-sources/' })).objects).toHaveLength(0);
  expect((await env.DB.prepare('SELECT * FROM exchange_codes').all()).results).toHaveLength(0);
  expect((await env.DB.prepare('SELECT * FROM inquiry_dedupe').all()).results).toHaveLength(0);
  expect((await readDeletionLedger(env)).receipts).toHaveLength(1);
  await maintain(env, { ...runtime, now: () => later(31) });
  expect((await readDeletionLedger(env)).receipts).toHaveLength(0);
  expect(await env.RECOVERY.head(`client-deletions/${ids[0]}.json`)).toBeNull();
});
test('backups reject token-bearing email history before writing any recovery copy', async () => {
  await env.DB.prepare('UPDATE client_emails SET body=?')
    .bind(`Open ${env.WEB_ORIGIN}/q/${'x'.repeat(43)}`)
    .run();
  await expect(createBackup(env, now)).rejects.toThrow('backup_sensitive_history');
  expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(0);
});
test('corrupt backups and failed atomic imports preserve existing rows and keep access closed', async () => {
  const key = await createBackup(env, now);
  const object = await env.RECOVERY.get(key);
  const original = await object!.text();
  const data = JSON.parse(original) as { sha256: string };
  data.sha256 = '0'.repeat(64);
  await env.RECOVERY.put(key, JSON.stringify(data));
  await expect(restoreBackup(env, key, later(1))).rejects.toThrow('backup_checksum_failed');
  await expect(reopenAfterRestore(env)).rejects.toThrow('restore_not_verified');
  await env.RECOVERY.put(key, original);
  await env.DB.prepare("UPDATE clients SET notes='Preserve on failure'").run();
  await env.DB.exec(
    "CREATE TRIGGER fail_import BEFORE INSERT ON clients BEGIN SELECT RAISE(ABORT,'synthetic import failure'); END;",
  );
  await expect(restoreBackup(env, key, later(1))).rejects.toThrow();
  expect((await env.DB.prepare('SELECT DISTINCT notes FROM clients').all()).results).toEqual([
    { notes: 'Preserve on failure' },
  ]);
  await expect(reopenAfterRestore(env)).rejects.toThrow();
});
test('cleanup storage failure preserves deletion receipts and retries safely', async () => {
  const key = await createBackup(env, now);
  await deleteClient(env, ids[0]!, now, 'owner@example.invalid', 'synthetic');
  const broken = new Proxy(env.RECOVERY, {
    get(target, key) {
      if (key === 'delete')
        return async () => {
          throw new Error('synthetic outage');
        };
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const runtime = { now: () => later(31), fetch: async () => new Response('', { status: 503 }) };
  for (const day of [30, 31]) {
    await expect(
      maintain({ ...env, RECOVERY: broken } as Env, { ...runtime, now: () => later(day) }),
    ).rejects.toThrow();
    expect(await env.RECOVERY.head(key)).not.toBeNull();
    expect((await readDeletionLedger(env)).receipts).toHaveLength(1);
  }
  await maintain(env, runtime);
  expect((await readDeletionLedger(env)).receipts).toHaveLength(0);
});
test('original and all three variants recover privately; staged orphans and expired copies are removed', async () => {
  const id = ids[2]!;
  await env.DB.prepare(
    "INSERT INTO gallery_images(id,category_id,alt_text,sort_order,width,height,original_mime,original_bytes,original_width,original_height) VALUES (?,NULL,'Synthetic recovery fixture',0,1,1,'image/png',3,1,1)",
  )
    .bind(id)
    .run();
  for (const [index, key] of imageKeys(id).entries())
    await env.MEDIA.put(key, new Uint8Array([1, 2, index]), {
      httpMetadata: { contentType: index ? 'image/webp' : 'image/png' },
      customMetadata: { createdAt: now.toISOString() },
    });
  const backup = await createBackup(env, now);
  const runtime = { now: () => now, fetch: async () => new Response('', { status: 503 }) };
  await deleteImage(env, runtime, id, 'owner@example.invalid', 'synthetic');
  expect((await env.MEDIA.list()).objects).toHaveLength(0);
  await restoreBackup(env, backup, later(1));
  for (const [index, key] of imageKeys(id).entries()) {
    expect(await env.MEDIA.head(key)).toBeNull();
    const privateKey =
      'media-recovery/' + id + '/' + (index === 0 ? 'original' : key.split('/').at(-1));
    expect(
      Array.from(new Uint8Array(await (await env.RECOVERY.get(privateKey))!.arrayBuffer())),
    ).toEqual([1, 2, index]);
  }
  await reopenAfterRestore(env);
  await env.MEDIA.put(`images/${ids[0]}/full.webp`, 'synthetic orphan', {
    customMetadata: { createdAt: now.toISOString() },
  });
  await maintain(env, { ...runtime, now: () => later(28) });
  expect((await env.RECOVERY.list({ prefix: 'media-recovery/' })).objects).toHaveLength(0);
  expect((await env.MEDIA.list()).objects).toHaveLength(0);
  await env.MEDIA.delete(imageKeys(id));
  await expect(restoreMedia(env, id, later(28))).rejects.toThrow();
});
test('health signal reports only bounded status and failure counts without contacting mail-send', async () => {
  await env.DB.prepare(
    "INSERT INTO audit_events(id,actor,action,outcome,request_id,detail,at) VALUES (?,'private@example.invalid','inquiry.failed','error','synthetic','{}',?)",
  )
    .bind(ids[0], now.toISOString())
    .run();
  const endpoints: string[] = [];
  const result = await healthSignal(env, {
    now: () => now,
    fetch: async (input) => {
      const url = String(input);
      endpoints.push(url);
      return Response.json(
        url.includes('oauth2')
          ? { access_token: 'synthetic' }
          : { sendAs: [{ sendAsEmail: 'owner@example.invalid', isPrimary: true }] },
      );
    },
  });
  expect(result).toEqual({
    at: now.toISOString(),
    gmail: 'verified',
    failures: { inquiry: 1, auth: 0, image: 0, sharing: 0, verification: 0, delivery: 0 },
  });
  expect(endpoints.every((url) => !url.includes('messages/send'))).toBe(true);
  expect(JSON.stringify(result).includes('@')).toBe(false);
});
