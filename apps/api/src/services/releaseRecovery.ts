import { ulid } from 'ulid';
import { z } from 'zod';
import type { Env } from '../env';
import {
  createBackup,
  verifiedBackup,
  restoreBackup,
  prepareBookmark,
  reconcileBookmark,
  restoreStatus,
  reopenAfterRestore,
} from './backup';
import { readDeletionLedger } from './clientDeletion';

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const closure = z.strictObject({ releaseId: id, pauseId: id });
const bookmark = z.string().min(1).max(256);
const receipt = closure.extend({
  backup: z.string().regex(/^backups\/[0-9A-HJKMNP-TV-Z]{26}\.json$/),
  generation: z.number().int().nonnegative(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
});
const point = receipt.extend({ runId: z.ulid(), bookmark }).strip();
export function verifiedCapture(value: unknown, releaseId: string, pauseId: string) {
  const result = point.safeParse(value);
  return (
    result.success &&
    result.data.releaseId === releaseId &&
    result.data.pauseId === pauseId &&
    result.data.backup === 'backups/' + result.data.runId + '.json'
  );
}
const version = z.object({ apiVersion: id });
const owner = z.object({
  intent: z.object({ starting: version, intended: version }),
  pending: z.object({ action: z.enum(['capture', 'rollback']), token: id }),
  phase: z.string(),
  capture: z.object({
    pauseId: id,
    runId: z.ulid().optional(),
    bookmark: bookmark.optional(),
    rollbackStage: z
      .enum(['preparing', 'prepared', 'restoring', 'restored', 'finishing', 'finished'])
      .optional(),
  }),
  writeResume: closure.optional(),
  recovery: z
    .object({ pair: version, strategy: z.string().optional(), sourcePauseId: id.optional() })
    .optional(),
});
const rollback = closure.extend({
  action: z.enum(['restore-copy', 'prepare-bookmark', 'reconcile-bookmark', 'finish']),
});

// The caller has already checked operator authority, owner, pause and both
// drains. Store each intent in the coordinator, outside the database rewind.
export async function releaseRecovery(
  env: Env,
  route: string,
  body: unknown,
  record: Record<string, unknown>,
  pause: { releaseId: string; pauseId: string; captureState: string },
  apiVersion: string,
  persist: (record: Record<string, unknown>) => void,
) {
  const denied = (status: number) => ({ status, body: { error: 'release_control_refused' } });
  const parsed = owner.safeParse(record);
  if (!parsed.success || parsed.data.capture.pauseId !== pause.pauseId) return denied(409);
  const { capture, pending, intent, phase, writeResume, recovery } = parsed.data;
  const scope = { releaseId: pause.releaseId, pauseId: pause.pauseId };
  function save(fields: object) {
    record.capture = { ...(record.capture as object), ...fields };
    persist(record);
  }

  if (route === 'recovery/rollback') {
    const input = rollback.safeParse(body);
    if (!input.success) return denied(400);
    const saved = point.safeParse(record.capture);
    if (
      !saved.success ||
      saved.data.releaseId !== pause.releaseId ||
      pending.action !== 'rollback' ||
      writeResume ||
      pause.captureState !== 'finished' ||
      recovery?.sourcePauseId !== pause.pauseId ||
      recovery.pair.apiVersion !== apiVersion ||
      !['backup', 'bookmark'].includes(recovery.strategy ?? '')
    )
      return denied(409);
    const { action } = input.data;
    const stage = capture.rollbackStage;
    const ok = { status: 200, body: { ...scope, action } };
    if (action === 'finish') {
      if (stage === 'finished') return ok;
      if (stage !== 'restored' && stage !== 'finishing') return denied(409);
      save({ rollbackStage: 'finishing' });
      if (stage !== 'finishing' || (await restoreStatus(env)) !== 0) await reopenAfterRestore(env);
      save({ rollbackStage: 'finished' });
      return ok;
    }
    if (stage === 'finishing' || stage === 'finished') return denied(409);
    if ((action === 'restore-copy') !== (recovery.strategy === 'backup')) return denied(409);
    if (action === 'prepare-bookmark') {
      if (stage === 'prepared') return ok;
      if (stage && stage !== 'preparing') return denied(409);
      save({ rollbackStage: 'preparing' });
      await prepareBookmark(env, saved.data.bookmark, new Date());
      save({ rollbackStage: 'prepared' });
    } else {
      if (stage === 'restored') return ok;
      if (action === 'reconcile-bookmark' && stage !== 'prepared' && stage !== 'restoring')
        return denied(409);
      if (action === 'restore-copy' && stage && stage !== 'restoring') return denied(409);
      save({ rollbackStage: 'restoring' });
      if (action === 'restore-copy') {
        const proof = await verifiedBackup(env, saved.data.runId);
        if (
          !proof ||
          proof.checksum !== saved.data.checksum ||
          saved.data.backup !== 'backups/' + saved.data.runId + '.json'
        )
          return denied(503);
        await restoreBackup(env, saved.data.backup, new Date());
      } else await reconcileBookmark(env, saved.data.bookmark);
      save({ rollbackStage: 'restored' });
    }
    return ok;
  }

  const expected = writeResume
    ? (recovery?.pair ?? intent.intended)
    : phase === 'deploy-api'
      ? intent.intended
      : intent.starting;
  const finished = pause.captureState === 'finished' && route === 'recovery/capture/copy';
  if (
    pending.action !== 'capture' ||
    (pause.captureState !== 'held' && !finished) ||
    apiVersion !== expected.apiVersion ||
    writeResume?.pauseId === pause.pauseId
  )
    return denied(409);

  const verify = route === 'recovery/capture/verify';
  const seal = receipt
    .pick({ releaseId: true, pauseId: true, backup: true })
    .extend({ bookmark })
    .safeParse(body);
  if (verify ? !seal.success : !closure.safeParse(body).success) return denied(400);
  if (verify && !capture.runId) return denied(409);
  // A lost finish acknowledgement is read-only. Require both halves of the
  // sealed point and recheck the object and ledger below, never create a copy.
  if (finished && !verifiedCapture(record.capture, scope.releaseId, scope.pauseId))
    return denied(409);
  const runId = capture.runId ?? ulid();
  const backup = 'backups/' + runId + '.json';
  if (!capture.runId) save({ ...scope, runId });
  if (!(await env.RECOVERY.head(backup))) {
    if (finished || verify || receipt.strip().safeParse(record.capture).success) return denied(503);
    await createBackup(env, new Date(), runId);
  }
  const copy = await verifiedBackup(env, runId);
  if (!copy || Date.parse(copy.expiresAt) <= Date.now()) return denied(503);
  const ledger = await readDeletionLedger(env);
  if (ledger.ledgerId !== copy.ledgerId || ledger.generation !== copy.generation)
    return denied(503);
  const result = { ...scope, backup, generation: copy.generation, checksum: copy.checksum };
  const previous = receipt.strip().safeParse(record.capture);
  if (
    previous.success &&
    (previous.data.checksum !== copy.checksum ||
      previous.data.backup !== backup ||
      previous.data.generation !== copy.generation ||
      previous.data.releaseId !== scope.releaseId ||
      previous.data.pauseId !== scope.pauseId)
  )
    return denied(503);
  if (finished) return { status: 200, body: { ...result, bookmark: capture.bookmark } };
  if (verify && seal.success) {
    if (
      !previous.success ||
      seal.data.backup !== backup ||
      (capture.bookmark && capture.bookmark !== seal.data.bookmark)
    )
      return denied(409);
    save({ bookmark: seal.data.bookmark });
    return { status: 200, body: { ...result, bookmark: seal.data.bookmark } };
  }
  if (!previous.success) save(result);
  return { status: 200, body: result };
}
