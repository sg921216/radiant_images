import type { Env } from './env';
import type { Runtime } from './services/runtime';
import { createBackup, restoreStatus } from './services/backup';
import { expireDeletionReceipts, reconcileDeletions } from './services/clientDeletion';
import { allObjects, maintainMedia, removeVerified } from './services/mediaRecovery';
import { senderVerification } from './services/email';
import { fallbackAudit } from './services/audit';
import { privateSourcePrefix } from './services/recoveryEvidence';
import { databaseVersion } from './services/backupFormat';
import { historyRepairStatements } from './services/verificationHistory';
import { scheduledBatch, scheduledPut } from './services/scheduledEffects';

// Only raise this after all issued operations have a known outcome.
export class SettledScheduleFailure extends Error {}

async function repairHistory(env: Env, runId?: string) {
  const changes = (await databaseVersion(env.DB)) === 2 ? historyRepairStatements(env.DB) : [];
  if (runId)
    changes.push(
      env.DB.prepare(
        "INSERT INTO audit_events(id, actor, action, outcome, request_id) VALUES (?1, 'system', 'scheduled.history', 'ok', ?1)",
      ).bind(runId),
    );
  if (changes.length) await scheduledBatch(env, changes);
}
export async function maintain(env: Env, runtime: Runtime, repair = true): Promise<void> {
  if (await restoreStatus(env)) throw new Error('restore_in_progress');
  const now = runtime.now();
  if ((await databaseVersion(env.DB)) === 2) {
    const at = await (runtime.proofTime?.() ?? now);
    await scheduledBatch(env, [
      ...['client_session_codes', 'client_session_grants'].map((table) =>
        env.DB.prepare('DELETE FROM ' + table + ' WHERE expires_at<=?').bind(at.toISOString()),
      ),
      env.DB.prepare(
        'DELETE FROM verification_history_receipts WHERE accepted_at IS NULL AND reserved_at<=?',
      ).bind(new Date(at.getTime() - 86400000).toISOString()),
      env.DB.prepare(
        "DELETE FROM rate_limit_windows WHERE group_name LIKE 'session.%' AND expires_at<=?",
      ).bind(Math.floor(at.getTime() / 1000)),
    ]);
  }
  await scheduledBatch(env, [
    env.DB.prepare('DELETE FROM sessions WHERE absolute_expires_at<=? OR last_seen_at<=?').bind(
      now.toISOString(),
      new Date(now.getTime() - 86400000).toISOString(),
    ),
    ...['oauth_states', 'exchange_codes', 'inquiry_dedupe'].map((table) =>
      env.DB.prepare(`DELETE FROM ${table} WHERE expires_at<=?`).bind(now.toISOString()),
    ),
    env.DB.prepare(
      "DELETE FROM rate_limit_windows WHERE group_name NOT LIKE 'session.%' AND expires_at<=?",
    ).bind(Math.floor(now.getTime() / 1000)),
  ]);
  await reconcileDeletions(env);
  if (repair) await repairHistory(env);
  for (const prefix of ['backups/', privateSourcePrefix])
    for (const object of await allObjects(env.RECOVERY, prefix)) {
      const expires = Date.parse(object.customMetadata?.expiresAt ?? '');
      if (!Number.isFinite(expires)) throw new SettledScheduleFailure('backup_expiry_missing');
      if (now.getTime() >= expires) await removeVerified(env, 'RECOVERY', [object.key]);
    }
  await maintainMedia(env, now);
  await expireDeletionReceipts(env, now);
}
export async function healthSignal(env: Env, runtime: Runtime, runId?: string) {
  const config = await env.DB.prepare('SELECT sender_address FROM site_config WHERE id=1').first<{
    sender_address: string;
  }>();
  const gmail = config
    ? await senderVerification(env, runtime, config.sender_address)
    : 'unavailable';
  const failures = (
    await env.DB.prepare(
      "SELECT action,COUNT(*) AS count FROM audit_events WHERE outcome='error' AND at>=? GROUP BY action",
    )
      .bind(new Date(runtime.now().getTime() - 86400000).toISOString())
      .all<{ action: string; count: number }>()
  ).results;
  const counts: Record<string, number> = {
    inquiry: 0,
    auth: 0,
    image: 0,
    sharing: 0,
    verification: 0,
    delivery: 0,
  };
  for (const row of failures) {
    const group = row.action.startsWith('inquiry.')
      ? 'inquiry'
      : row.action.startsWith('auth.')
        ? 'auth'
        : row.action.startsWith('gallery.')
          ? 'image'
          : ['sharing', 'verification', 'delivery'].find((prefix) =>
              row.action.startsWith(prefix + '.'),
            );
    if (group) counts[group] = (counts[group] ?? 0) + row.count;
  }
  const value = { at: runtime.now().toISOString(), gmail, failures: counts };
  await scheduledPut(env, 'RECOVERY', 'health/latest.json', JSON.stringify(value), {
    httpMetadata: { contentType: 'application/json' },
    ...(runId && { customMetadata: { runId } }),
  });
  if (gmail !== 'verified')
    fallbackAudit(
      { action: 'health.gmail', outcome: 'error', requestId: crypto.randomUUID() },
      'gmail_unavailable',
    );
  return value;
}
async function trackOperation(
  env: Env,
  runtime: Runtime,
  name: 'maintenance' | 'backup',
  action: () => Promise<unknown>,
  runId?: string,
) {
  const startedAt = runtime.now().toISOString();
  const previousObject = await env.RECOVERY.get(`operations/${name}.json`);
  if (previousObject && previousObject.size > 4096) throw new Error('operation_status_invalid');
  const previous: unknown = previousObject ? await previousObject.json().catch(() => null) : null;
  let lastSucceededAt: string | undefined;
  if (typeof previous === 'object' && previous !== null && 'status' in previous) {
    const completed =
      previous.status === 'ok' && 'finishedAt' in previous
        ? previous.finishedAt
        : previous.status === 'running' && 'lastSucceededAt' in previous
          ? previous.lastSucceededAt
          : undefined;
    if (typeof completed === 'string' && Number.isFinite(Date.parse(completed)))
      lastSucceededAt = completed;
  }
  const save = (status: 'running' | 'ok' | 'error') =>
    scheduledPut(
      env,
      'RECOVERY',
      `operations/${name}.json`,
      JSON.stringify({
        version: 1,
        status,
        startedAt,
        ...(status === 'running'
          ? { ...(lastSucceededAt ? { lastSucceededAt } : {}) }
          : { finishedAt: runtime.now().toISOString() }),
      }),
      {
        httpMetadata: { contentType: 'application/json', cacheControl: 'no-store' },
        ...(runId && { customMetadata: { runId } }),
      },
    );
  await save('running');
  try {
    await action();
  } catch (error) {
    await save('error');
    throw error;
  }
  // Never replace an acknowledged success with an error after losing the reply.
  await save('ok');
}
export type ScheduledStep = 'maintenance' | 'backup' | 'history' | 'health';
export type StepJournal = (step: ScheduledStep, effect: () => Promise<void>) => Promise<void>;
export async function runScheduled(
  cron: string,
  env: Env,
  runtime: Runtime,
  step: StepJournal = async (_, effect) => {
    await effect();
  },
  runId?: string,
): Promise<void> {
  try {
    const daily = cron === '0 3 * * *';
    await step('maintenance', () =>
      trackOperation(env, runtime, 'maintenance', () => maintain(env, runtime, !daily), runId),
    );
    if (daily) {
      await step('backup', () =>
        trackOperation(
          env,
          runtime,
          'backup',
          () => createBackup(env, runtime.now(), runId),
          runId,
        ),
      );
      await step('history', () => repairHistory(env, runId));
      await step('health', async () => {
        await healthSignal(env, runtime, runId);
      });
    }
  } catch {
    fallbackAudit(
      { action: 'operations.failed', outcome: 'error', requestId: crypto.randomUUID() },
      'maintenance_failed',
    );
    throw new Error('maintenance_failed');
  }
}

export async function scheduled(event: ScheduledController, env: Env): Promise<void> {
  await env.SCHEDULED_OPERATIONS.getByName('recovery').run(event.cron, event.scheduledTime);
}
