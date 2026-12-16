import { z } from 'zod';
import { trialStore } from '../../../../scripts/live-mail-trial-store';
import { drained } from '../../../../scripts/release-capture';
import { ReleaseConflict, ReleaseOwner, releaseIntent } from '../../../../scripts/release-owner';
import { verifiedCapture } from './releaseRecovery';
import { verifiedBackup } from './backup';
import { readDeletionLedger } from './clientDeletion';
import type { Env } from '../env';

const id = releaseIntent.shape.releaseId;
const request = z.strictObject({ releaseId: id, plan: releaseIntent });
const capture = request.extend({ pauseId: id });

// Keep both conditional stores behind the private entry point. In particular,
// a caller cannot supply a storage key, overwrite a claim or assert a receipt.
export async function ownershipRequest(
  env: Env,
  target: string,
  runtime: { apiVersion: string; sharingMode: string },
  action: string,
  body: unknown,
) {
  const deny = (status: number) => ({ status, body: { error: 'release_control_refused' } });
  const transfer = action === 'handoff';
  const input = (transfer ? request : capture).safeParse(body);
  if (!input.success) return deny(400);
  const { releaseId, plan } = input.data;
  if (target !== plan.target || releaseId !== plan.releaseId) return deny(409);
  const coordinator = env.SCHEDULED_OPERATIONS.getByName('recovery');
  const pause = drained.safeParse(await coordinator.releasePause(releaseId));
  if (!pause.success) return deny(409);
  const { pauseId, captureState } = pause.data;
  const owner = new ReleaseOwner(
    trialStore(env.RECOVERY),
    {
      read: (key) => coordinator.readRelease(key),
      write: (key, previous, value) => coordinator.writeRelease(key, previous, value),
    },
    plan,
  );
  try {
    if (transfer) {
      if (
        plan.schema !== '0003' ||
        env.RELEASE_START_CLOSED !== releaseId ||
        runtime.apiVersion !== plan.intended.apiVersion ||
        runtime.sharingMode !== 'off'
      )
        return deny(409);
      await owner.handoff();
    } else {
      if (!('pauseId' in input.data) || input.data.pauseId !== pauseId) return deny(409);
      const row = await coordinator.readRelease('release/' + target + '/owner');
      if (!row) return deny(409);
      const record = JSON.parse(row.value);
      const sealed = action === 'captured';
      const serving = record.writeResume
        ? (record.recovery?.pair ?? plan.intended)
        : record.legacy
          ? plan.intended
          : plan.starting;
      if (
        runtime.apiVersion !== serving.apiVersion ||
        (sealed &&
          (captureState !== 'finished' || !verifiedCapture(record.capture, releaseId, pauseId)))
      )
        return deny(409);
      if (sealed) {
        const proof = record.capture;
        const backup = await verifiedBackup(env, proof.runId);
        if (
          !backup ||
          backup.checksum !== proof.checksum ||
          backup.generation !== proof.generation ||
          Date.parse(backup.expiresAt) <= Date.now()
        )
          return deny(503);
        const ledger = await readDeletionLedger(env);
        if (ledger.ledgerId !== backup.ledgerId || ledger.generation !== backup.generation)
          return deny(503);
      }
      await owner.recordCapture(pauseId, sealed, row.version);
    }
    return { status: 200, body: { releaseId, pauseId } };
  } catch (error) {
    if (error instanceof ReleaseConflict) return deny(409);
    throw error;
  }
}
