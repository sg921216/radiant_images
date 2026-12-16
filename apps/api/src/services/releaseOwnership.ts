import { z } from 'zod';
import { trialStore } from '../../../../scripts/live-mail-trial-store';
import { drained } from '../../../../scripts/release-capture';
import {
  ReleaseConflict,
  ReleaseOwner,
  releaseIntent,
  rotationCommand,
} from '../../../../scripts/release-owner';
import { sessionGeneration } from './sessionShare';
import { verifiedCapture } from './releaseRecovery';
import { verifiedBackup } from './backup';
import { readDeletionLedger } from './clientDeletion';
import type { Env } from '../env';

const id = releaseIntent.shape.releaseId;
const request = z.strictObject({ releaseId: id, plan: releaseIntent });
const capture = request.extend({ pauseId: id });
const effect = z.enum(['block', 'deploy-web', 'resume', 'open']);
const reserve = request.extend({
  action: z.literal('reserve'),
  observedWebVersion: z.uuid(),
  scope: z.string().regex(/^[a-f0-9]{64}$/),
});
const publication = z.discriminatedUnion('action', [
  reserve,
  reserve.extend({
    action: z.literal('bind'),
    tag: z.string().regex(/^[a-f0-9]{32}$/),
    webVersion: z.uuid(),
  }),
  request.extend({ action: z.literal('status') }),
  request.extend({
    action: z.literal('begin'),
    effect,
    pauseId: id.optional(),
    clearedAt: z.iso.datetime({ precision: 3 }).optional(),
  }),
  request.extend({ action: z.literal('complete'), effect, token: id }),
  request.extend({
    action: z.literal('finish'),
    result: z.strictObject({
      api: z.literal(true),
      web: z.literal(true),
      apiVersion: id,
      webVersion: id,
    }),
  }),
]);

async function confirmBackup(
  env: Env,
  proof: { runId: string; checksum: string; generation: number },
) {
  const backup = await verifiedBackup(env, proof.runId);
  if (
    !backup ||
    backup.checksum !== proof.checksum ||
    backup.generation !== proof.generation ||
    Date.parse(backup.expiresAt) <= Date.now()
  )
    return false;
  const ledger = await readDeletionLedger(env);
  return ledger.ledgerId === backup.ledgerId && ledger.generation === backup.generation;
}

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
  const submission = action === 'predecessor' ? publication.safeParse(body) : undefined;
  const rotation = action === 'rotation' ? rotationCommand.safeParse(body) : undefined;
  const input = rotation ?? submission ?? (transfer ? request : capture).safeParse(body);
  if (!input.success) return deny(400);
  const { releaseId, plan } = input.data;
  if (target !== plan.target || releaseId !== plan.releaseId) return deny(409);
  const coordinator = env.SCHEDULED_OPERATIONS.getByName('recovery');
  const owner = new ReleaseOwner(
    trialStore(env.RECOVERY),
    {
      read: (key) => coordinator.readRelease(key),
      async write(key, previous, value) {
        // A late pause can land after both probes and before the final CAS.
        const finish =
          (submission?.success && submission.data.action === 'finish') ||
          (rotation?.success && rotation.data.action === 'claim');
        const saved = await coordinator.writeRelease(key, previous, value, finish);
        if (!saved && finish)
          throw new ReleaseConflict('Release or admission changed before completion');
        return saved;
      },
    },
    plan,
  );
  try {
    if (rotation?.success) {
      const command = rotation.data;
      if (env.RELEASE_START_CLOSED) return deny(409);
      if (
        (command.action === 'begin' || command.action === 'complete') &&
        command.effect !== 'block'
      ) {
        const pause = drained.safeParse(await coordinator.releasePause(releaseId));
        const row = await coordinator.readRelease('release/' + target + '/owner');
        const point = row && JSON.parse(row.value).capture;
        if (
          !pause.success ||
          pause.data.captureState !== 'finished' ||
          !verifiedCapture(point, releaseId, pause.data.pauseId) ||
          !(await confirmBackup(env, point))
        )
          return deny(409);
      }
      const result = await owner.rotate(command, {
        ...runtime,
        generation: await sessionGeneration(env),
        delivery: env.VERIFICATION_DELIVERY_DIGEST,
      });
      return { status: 200, body: { releaseId, ...result } };
    }
    if (submission?.success) {
      const command = submission.data;
      if (
        !env.RELEASE_START_CLOSED ||
        plan.operation !== 'publish-bounded-001' ||
        plan.schema !== '0003' ||
        plan.signingGeneration ||
        runtime.sharingMode !== 'off' ||
        plan.intended.sharingMode !== 'off' ||
        runtime.apiVersion !== plan.intended.apiVersion
      )
        return deny(409);
      if (command.action === 'reserve' || command.action === 'bind') {
        const allocation = await owner.reserveWeb(
          command.scope,
          command.observedWebVersion,
          command.action === 'bind' ? command : undefined,
        );
        return { status: 200, body: { releaseId, ...allocation } };
      }
      const point = await owner.predecessorStatus();
      if (command.action === 'status') return { status: 200, body: { releaseId, ...point } };
      if (command.action === 'begin' || command.action === 'complete') {
        if (
          command.effect === 'deploy-web' ||
          (command.effect === 'resume' && command.action === 'begin')
        ) {
          const pause = drained.safeParse(await coordinator.releasePause(releaseId));
          if (
            !pause.success ||
            pause.data.captureState !== 'finished' ||
            pause.data.pauseId !== point.pauseId
          )
            return deny(409);
          const row = await coordinator.readRelease('release/' + target + '/owner');
          const proof = row && JSON.parse(row.value).capture;
          if (
            !verifiedCapture(proof, releaseId, pause.data.pauseId) ||
            !(await confirmBackup(env, proof))
          )
            return deny(409);
        } else if (command.effect !== 'block') {
          const status = await coordinator.control(target, 'schedules/status', true, null);
          if (
            status.status !== 200 ||
            !z
              .object({
                state: z.literal('running'),
                pauseId: z.null(),
                writes: z.object({ state: z.literal('open') }),
              })
              .safeParse(status.body).success
          )
            return deny(409);
        }
        if (command.action === 'begin') {
          if (command.effect === 'resume' && command.pauseId !== point.pauseId) return deny(409);
          await owner.beginPredecessor(command.effect, command.pauseId, command.clearedAt);
        } else {
          await owner.confirmPredecessor(command.effect, command.token);
        }
      } else {
        if (
          !point.clearedAt ||
          point.phase !== 'open' ||
          command.result.webVersion !== plan.intended.webVersion ||
          command.result.apiVersion !== runtime.apiVersion
        )
          return deny(409);
        await owner.finish(command.result);
      }
      return { status: 200, body: { releaseId, ...(await owner.predecessorStatus()) } };
    }
    const pause = drained.safeParse(await coordinator.releasePause(releaseId));
    if (!pause.success) return deny(409);
    const { pauseId, captureState } = pause.data;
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
      if (sealed && !(await confirmBackup(env, record.capture))) return deny(503);
      await owner.recordCapture(pauseId, sealed, row.version);
    }
    return { status: 200, body: { releaseId, pauseId } };
  } catch (error) {
    if (error instanceof ReleaseConflict) return deny(409);
    throw error;
  }
}
