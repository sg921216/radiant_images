import type { Env } from '../env';
import {
  manifest,
  databaseVersion,
  validateManifest,
  convertLegacy,
  revisionColumns,
  type Row,
  type Tables,
  type Version,
} from './backupFormat';
import {
  beginRecovery,
  readRecoveryState,
  allowedPublication,
  pinRecovery,
  readRecoveryHead,
  reconcileInvitations,
  type RecoveryHead,
} from './recoveryEvidence';
import { ulid } from 'ulid';
import { z } from 'zod';
import { hasPrivateAppUrl } from '@radiant/shared';

import { sha256 } from './crypto';
import { ensureDeletionLedger, readDeletionLedger, reconcileDeletions } from './clientDeletion';
import { restoreMedia } from './mediaRecovery';
import {
  confirmedHistorySql,
  mergeConfirmedHistory,
  historyRepairStatements,
} from './verificationHistory';
import { requireStorageCapacity } from './storageCapacity';
import { scheduledPut } from './scheduledEffects';
const DAY = 86400000;
export const BACKUP_MAX_BYTES = 16 * 1024 * 1024;
const transient = [
  'sessions',
  'oauth_states',
  'exchange_codes',
  'inquiry_dedupe',
  'rate_limit_windows',
];
const cell = z.union([z.string(), z.number().finite(), z.null()]);
const documentSchema = z.strictObject({
  version: z.union([z.literal(1), z.literal(2)]),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  ledgerId: z.string().regex(/^[a-f0-9]{32}$/),
  generation: z.number().int().nonnegative(),
  tables: z.record(z.string(), z.array(z.record(z.string(), cell))),
});
const envelopeSchema = z.strictObject({
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  snapshot: documentSchema,
});
export async function restoreStatus(env: Env) {
  const row = await env.DB.prepare(
    'SELECT restore_status AS status FROM lifecycle_state WHERE id=1',
  ).first<{ status: number }>();
  if (!row) throw new Error('lifecycle_state_missing');
  return row.status;
}
export async function createBackup(env: Env, now: Date, runId?: string): Promise<string> {
  if (runId !== undefined && !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(runId))
    throw new Error('invalid_backup_run');
  if (await restoreStatus(env)) throw new Error('restore_in_progress');
  await requireStorageCapacity(env, BACKUP_MAX_BYTES);
  await ensureDeletionLedger(env);
  const ledger = await reconcileDeletions(env);
  const version = await databaseVersion(env.DB);
  const tables = manifest(version);
  const queries = tables.map((table) =>
    env.DB.prepare(
      `SELECT ${table.columns.map((column) => `"${column}"`).join(',')} FROM "${table.name}"`,
    ),
  );
  if (version === 2) queries.push(env.DB.prepare(confirmedHistorySql));
  const values = await env.DB.batch<Row>(queries);
  const latest = await readDeletionLedger(env);
  if (latest.generation !== ledger.generation) throw new Error('deletion_during_backup');
  const snapshot = {
    version,
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 28 * DAY).toISOString(),
    ledgerId: ledger.ledgerId,
    generation: ledger.generation,
    tables: Object.fromEntries(tables.map((table, index) => [table.name, values[index]!.results])),
  };
  if (version === 2)
    snapshot.tables.client_emails = mergeConfirmedHistory(
      snapshot.tables.client_emails!,
      values[tables.length]!.results,
    );
  for (const row of snapshot.tables.client_emails ?? [])
    if (
      [row.subject, row.body].some(
        (value) => typeof value === 'string' && hasPrivateAppUrl(value, env.WEB_ORIGIN),
      )
    )
      throw new Error('backup_sensitive_history');
  const serialized = JSON.stringify(snapshot);
  const text = JSON.stringify({ sha256: await sha256(serialized), snapshot });
  if (new TextEncoder().encode(text).length > BACKUP_MAX_BYTES) throw new Error('backup_too_large');
  const key = `backups/${runId ?? ulid(now.getTime())}.json`;
  const written = await scheduledPut(env, 'RECOVERY', key, text, {
    onlyIf: { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json' },
    customMetadata: {
      createdAt: snapshot.createdAt,
      expiresAt: snapshot.expiresAt,
      ...(runId && { runId }),
    },
  });
  if (!written) throw new Error('backup_collision');
  const saved = await env.RECOVERY.get(key);
  if (!saved || (await saved.text()) !== text) throw new Error('backup_verification_failed');
  return key;
}
export async function verifiedBackup(env: Env, runId: string, capturedVersion?: 1 | 2) {
  if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(runId)) return false;
  const object = await env.RECOVERY.get(`backups/${runId}.json`);
  if (!object || object.size > BACKUP_MAX_BYTES || object.customMetadata?.runId !== runId)
    return false;
  const raw = await object.json<{ snapshot: unknown }>();
  const { snapshot, sha256: checksum } = envelopeSchema.parse(raw);
  validateManifest(snapshot.tables, snapshot.version);
  return snapshot.version === (capturedVersion ?? (await databaseVersion(env.DB))) &&
    snapshot.createdAt === object.customMetadata.createdAt &&
    snapshot.expiresAt === object.customMetadata.expiresAt &&
    (await sha256(JSON.stringify(raw.snapshot))) === checksum
    ? {
        checksum,
        generation: snapshot.generation,
        ledgerId: snapshot.ledgerId,
        expiresAt: snapshot.expiresAt,
      }
    : false;
}
export async function verifyScheduledBackup(env: Env, runId: string) {
  return Boolean(await verifiedBackup(env, runId));
}
export async function restoreBackup(
  env: Env,
  key: string,
  now: Date,
  authoritative = true,
): Promise<void> {
  // Keep public ingress detached during the operator-controlled restore.
  const [previous] = await env.DB.batch<{ status: number }>([
    env.DB.prepare('SELECT restore_status AS status FROM lifecycle_state WHERE id=1'),
    env.DB.prepare('UPDATE lifecycle_state SET restore_status=1 WHERE id=1'),
  ]);
  const fresh = previous?.results[0]?.status === 0;
  if (fresh) await beginRecovery(env, now);
  if (!/^backups\/[0-9A-HJKMNP-TV-Z]{26}\.json$/.test(key)) throw new Error('invalid_backup_key');
  const object = await env.RECOVERY.get(key);
  if (!object || object.size > BACKUP_MAX_BYTES) throw new Error('backup_unavailable');
  const raw = await object.json<{ snapshot: unknown }>();
  const envelope = envelopeSchema.parse(raw);
  const snapshot = envelope.snapshot;
  if ((await sha256(JSON.stringify(raw.snapshot))) !== envelope.sha256)
    throw new Error('backup_checksum_failed');
  const created = Date.parse(snapshot.createdAt),
    expires = Date.parse(snapshot.expiresAt);
  if (created > now.getTime() || expires !== created + 28 * DAY || now.getTime() >= expires)
    throw new Error('backup_expired');
  const ledger = await readDeletionLedger(env);
  if (ledger.ledgerId !== snapshot.ledgerId || ledger.generation < snapshot.generation)
    throw new Error('backup_ledger_mismatch');
  const target = await databaseVersion(env.DB);
  validateManifest(snapshot.tables, snapshot.version);
  if (snapshot.version === 2 && target === 1) throw new Error('backup_target_version');
  if (snapshot.version === 1 && target === 2)
    snapshot.tables = convertLegacy(snapshot.tables, snapshot.createdAt);
  validateManifest(snapshot.tables, target);
  const tables = manifest(target);
  for (const row of snapshot.tables.client_emails ?? [])
    if (
      [row.subject, row.body].some(
        (value) => typeof value === 'string' && hasPrivateAppUrl(value, env.WEB_ORIGIN),
      )
    )
      throw new Error('backup_sensitive_history');
  const deleted = new Set([...ledger.receipts, ...ledger.retiring].map((row) => row.clientId));
  snapshot.tables.clients = snapshot.tables.clients!.filter((row) => !deleted.has(String(row.id)));
  for (const name of [
    'client_emails',
    'client_checklist_state',
    'questionnaire_invites',
    ...(target === 2 ? ['client_session_details'] : []),
  ])
    snapshot.tables[name] = snapshot.tables[name]!.filter(
      (row) => !deleted.has(String(row.client_id)),
    );
  const invites = new Set(snapshot.tables.questionnaire_invites!.map((row) => row.id));
  snapshot.tables.questionnaire_responses = snapshot.tables.questionnaire_responses!.filter((row) =>
    invites.has(row.invite_id),
  );
  const identity = await sha256(
    JSON.stringify([env.API_ORIGIN, ledger.ledgerId, key, envelope.sha256]),
  );
  const state = await readRecoveryState(env);
  if (!state) throw new Error('recovery_closure_missing');
  const head =
    'attempt' in state
      ? state
      : await pinRecovery(env, identity, new Date(state.closure), target, fresh && authoritative);
  if (head.identity !== identity) throw new Error('recovery_attempt_mismatch');
  await allowedPublication(env, head, snapshot.tables);
  await reconcileInvitations(env, head, snapshot.tables);
  for (const row of snapshot.tables.gallery_images!) await restoreMedia(env, String(row.id), now);
  const commands = [
    ...transient,
    ...(target === 2
      ? [
          'client_session_grants',
          'client_session_codes',
          'client_session_links',
          'verification_history_receipts',
        ]
      : []),
    ...[...tables].reverse().map((table) => table.name),
  ].map((name) => env.DB.prepare(`DELETE FROM "${name}"`));
  for (const table of tables)
    for (const row of snapshot.tables[table.name]!)
      commands.push(
        env.DB.prepare(
          `INSERT INTO "${table.name}" (${table.columns.map((column) => `"${column}"`).join(',')}) VALUES (${table.columns.map(() => '?').join(',')})`,
        ).bind(...table.columns.map((column) => row[column])),
      );
  await env.DB.batch([...commands, ...renewRevisions(env, target)]);
  await reconcileDeletions(env);
  await env.DB.prepare('UPDATE lifecycle_state SET restore_status=2 WHERE id=1').run();
}
function renewRevisions(env: Env, target: Version) {
  return target === 1
    ? []
    : [
        env.DB.prepare(
          'UPDATE site_content SET ' +
            revisionColumns.map((col) => col + '=lower(hex(randomblob(16)))').join(',') +
            ' WHERE id=1',
        ),
        env.DB.prepare('UPDATE clients SET sharing_revision=lower(hex(randomblob(16)))'),
      ];
}
async function publicationRemovals(
  env: Env,
  head: RecoveryHead,
  target: Version,
  recoverAt?: Date,
) {
  const tables: Tables = {
    gallery_images: (await env.DB.prepare('SELECT id FROM gallery_images').all<Row>()).results,
  };
  if (target === 2)
    tables.testimonials = (
      await env.DB.prepare('SELECT id,quote,attribution FROM testimonials').all<Row>()
    ).results;
  const photos = tables.gallery_images!,
    quotes = tables.testimonials ?? [];
  await allowedPublication(env, head, tables, Boolean(recoverAt));
  if (recoverAt)
    for (const photo of tables.gallery_images!)
      await restoreMedia(env, String(photo.id), recoverAt);
  const commands: D1PreparedStatement[] = [];
  for (const row of photos.filter((row) => !tables.gallery_images!.includes(row))) {
    if (target === 2)
      commands.push(
        env.DB.prepare('UPDATE site_content SET hero_image_id=NULL WHERE hero_image_id=?').bind(
          row.id,
        ),
      );
    commands.push(env.DB.prepare('DELETE FROM gallery_images WHERE id=?').bind(row.id));
  }
  for (const row of quotes.filter((row) => !tables.testimonials!.includes(row)))
    commands.push(env.DB.prepare('DELETE FROM testimonials WHERE id=?').bind(row.id));
  return commands;
}
// The operator pins the authoritative source before rewinding D1. The head stays outside D1.
export async function prepareBookmark(
  env: Env,
  bookmark: string,
  closure: Date,
  authoritative = true,
) {
  const ledger = await readDeletionLedger(env);
  const identity = await sha256(
    JSON.stringify([env.API_ORIGIN, ledger.ledgerId, 'bookmark', bookmark]),
  );
  const closed = await env.DB.prepare(
    'UPDATE lifecycle_state SET restore_status=1 WHERE id=1 AND restore_status=0',
  ).run();
  if (!closed.meta.changes) {
    const head = await readRecoveryHead(env);
    if (!head || head.identity !== identity) throw new Error('recovery_attempt_mismatch');
    return head;
  }
  await beginRecovery(env, closure);
  return pinRecovery(env, identity, closure, await databaseVersion(env.DB), authoritative);
}
export async function reconcileBookmark(env: Env, bookmark: string) {
  await env.DB.prepare('UPDATE lifecycle_state SET restore_status=1 WHERE id=1').run();
  // Native Time Travel can rewind the local ledger marker. Verify independent identity first.
  const ledger = await readDeletionLedger(env);
  const head = await readRecoveryHead(env);
  if (
    !head ||
    head.identity !==
      (await sha256(JSON.stringify([env.API_ORIGIN, ledger.ledgerId, 'bookmark', bookmark])))
  )
    throw new Error('recovery_attempt_mismatch');
  await reconcileDeletions(env);
  const target = await databaseVersion(env.DB);
  const [invites, responses] = await env.DB.batch<Row>(
    ['questionnaire_invites', 'questionnaire_responses'].map((name) =>
      env.DB.prepare('SELECT * FROM ' + name),
    ),
  );
  const tables: Tables = {
    questionnaire_invites: invites!.results,
    questionnaire_responses: responses!.results,
  };
  await reconcileInvitations(env, head, tables);
  const commands = [
    ...(await publicationRemovals(env, head, target, new Date())),
    ...transient.map((name) => env.DB.prepare('DELETE FROM ' + name)),
  ];
  if (target === 2)
    commands.push(
      ...historyRepairStatements(env.DB),
      ...['verification_history_receipts', 'client_session_links'].map((name) =>
        env.DB.prepare('DELETE FROM ' + name),
      ),
    );
  for (const row of tables.questionnaire_invites!)
    commands.push(
      env.DB.prepare(
        'UPDATE questionnaire_invites SET submitted_at=?,expires_at=? WHERE id=?',
      ).bind(row.submitted_at, row.expires_at, row.id),
    );
  for (const row of tables.questionnaire_responses!)
    commands.push(
      env.DB.prepare(
        'INSERT OR IGNORE INTO questionnaire_responses(invite_id,answers,submitted_at) VALUES (?,?,?)',
      ).bind(row.invite_id, row.answers, row.submitted_at),
    );
  await env.DB.batch([
    ...commands,
    ...renewRevisions(env, target),
    env.DB.prepare('UPDATE lifecycle_state SET restore_status=2 WHERE id=1'),
  ]);
}
export async function reopenAfterRestore(env: Env): Promise<void> {
  if ((await restoreStatus(env)) !== 2) throw new Error('restore_not_verified');
  await reconcileDeletions(env);
  const head = await readRecoveryHead(env);
  if (!head) throw new Error('restore_not_verified');
  if ((await env.DB.prepare('PRAGMA foreign_key_check').all()).results.length)
    throw new Error('restore_integrity_failed');
  await env.DB.batch([
    ...(await publicationRemovals(env, head, await databaseVersion(env.DB))),
    env.DB.prepare('UPDATE lifecycle_state SET restore_status=0 WHERE id=1 AND restore_status=2'),
  ]);
}
