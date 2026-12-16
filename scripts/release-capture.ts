import { z } from '../packages/shared/src/validation';
import type { ReleaseIntent } from './release-owner';

export const drained = z.object({
  pauseId: z.string().min(1),
  state: z.literal('paused'),
  queued: z.literal(0),
  active: z.literal(0),
  scheduledRuns: z.tuple([]),
  writes: z.object({ state: z.literal('closed'), active: z.literal(0), outstanding: z.tuple([]) }),
  captureState: z.enum(['idle', 'held', 'finished']),
});

// Run inside the owner's capture transition. Keep the hold on an ambiguous
// outcome. A replacement runner must reconcile the recorded provider effects.
export async function captureRecovery(
  closure: { releaseId: string; pauseId: string },
  control: (path: string, body?: object) => Promise<Response>,
  recovery: {
    backup: () => Promise<string>;
    bookmark: () => Promise<string>;
    verify: (backup: string, bookmark: string) => Promise<boolean>;
    recoverFinished?: () => Promise<{ backup: string; bookmark: string }>;
  },
) {
  async function check(route: string, expected: 'idle' | 'held' | 'finished') {
    const response = await control(route, route === 'schedules/status' ? undefined : closure);
    if (response.status !== 200) throw Error('Capture not authorized or still draining');
    const snapshot = drained.safeParse(await response.json());
    if (
      !snapshot.success ||
      snapshot.data.pauseId !== closure.pauseId ||
      (snapshot.data.captureState !== expected &&
        !(expected === 'idle' && recovery.recoverFinished))
    )
      throw Error('Recovery capture requires the current, drained closure');
    return snapshot.data.captureState;
  }
  if ((await check('schedules/status', 'idle')) === 'finished' && recovery.recoverFinished)
    return { ...closure, ...(await recovery.recoverFinished()) };
  await check('recovery/capture/begin', 'held');
  const backup = await recovery.backup();
  if (!backup) throw Error('Missing backup reference');
  const bookmark = await recovery.bookmark();
  if (!bookmark || (await recovery.verify(backup, bookmark)) !== true)
    throw Error('Recovery point unverified');
  await check('recovery/capture/finish', 'finished');
  return { ...closure, backup, bookmark };
}

type Closure = Parameters<typeof captureRecovery>[0];
type Control = Parameters<typeof captureRecovery>[1];

// On restart the protected copy and bookmark may already be sealed. Confirm
// their durable transition without taking another recovery point.
export async function captureInstallation(
  plan: ReleaseIntent,
  pauseId: string,
  control: Control,
  values: Record<string, string | undefined>,
  call: typeof fetch = fetch,
) {
  const { releaseId } = plan;
  const closure = { releaseId, pauseId };
  const match = z.strictObject({ releaseId: z.literal(releaseId), pauseId: z.literal(pauseId) });
  const status = await control('schedules/status');
  if (status.status !== 200) throw Error('Private pause unavailable');
  const paused = drained.parse(await status.json());
  if (paused.pauseId !== pauseId) throw Error('Different installation pause');
  async function transition(route: string) {
    const response = await control(route, { ...closure, plan });
    if (response.status !== 200 || !match.safeParse(await response.json()).success)
      throw Error('Could not confirm installation capture');
  }
  if (paused.captureState !== 'finished') {
    await transition('release/capture');
    await captureDeployment(closure, control, values, call);
  }
  await transition('release/captured');
}
const opaqueId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/);
const interrupted = drained
  .extend({
    state: z.enum(['draining', 'paused']),
    queued: z.number().int().nonnegative(),
    active: z.number().int().nonnegative(),
    scheduledRuns: z.array(
      z.strictObject({
        runId: opaqueId,
        cron: z.enum(['*/5 * * * *', '0 3 * * *']),
        state: z.enum(['queued', 'active']),
      }),
    ),
    writes: z.object({
      state: z.enum(['closed', 'draining']),
      active: z.number().int().nonnegative(),
      outstanding: z.array(
        z.strictObject({
          operationId: opaqueId,
          kind: z.enum(['client-edit', 'settings', 'mail', 'media', 'application']),
        }),
      ),
    }),
  })
  .refine(({ state, queued, active, scheduledRuns, writes, captureState }) => {
    const runs = scheduledRuns.length;
    const count = writes.outstanding.length;
    return (
      queued === scheduledRuns.filter((run) => run.state === 'queued').length &&
      runs === queued + active &&
      state === (runs ? 'draining' : 'paused') &&
      new Set(scheduledRuns.map((run) => run.runId)).size === runs &&
      writes.active === count &&
      writes.state === (count ? 'draining' : 'closed') &&
      new Set(writes.outstanding.map((write) => write.operationId)).size === count &&
      (captureState === 'idle' || (!runs && !count))
    );
  });

// Only a replacement runner explicitly recovering interrupted work may request
// cancellation. Slow operations in an ordinary drain must still get to finish.
async function reconcileInterrupted(closure: Closure, control: Control) {
  const response = await control('schedules/status');
  if (response.status !== 200) throw Error('Private recovery inventory unavailable');
  const parsed = interrupted.safeParse(await response.json());
  if (!parsed.success || parsed.data.pauseId !== closure.pauseId)
    throw Error('Invalid recovery inventory');
  const disposition = z.enum(['completed', 'cancelled']);
  async function settle(key: 'runId' | 'operationId', id: string) {
    const route = key === 'runId' ? 'schedules/reconcile' : 'recovery/reconcile-write';
    const result = await control(route, { ...closure, [key]: id });
    const verified = z.strictObject({ disposition, [key]: z.literal(id) });
    if (result.status !== 200 || !verified.safeParse(await result.json()).success)
      throw Error('Interrupted operation could not be verified');
  }
  for (const { runId } of parsed.data.scheduledRuns) await settle('runId', runId);
  for (const { operationId } of parsed.data.writes.outstanding)
    await settle('operationId', operationId);
  // captureRecovery reads the status again before attempting to acquire the hold.
}

const proof = z.object({
  releaseId: z.string(),
  pauseId: z.string(),
  backup: z.string().regex(/^backups\/[0-9A-HJKMNP-TV-Z]{26}\.json$/),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
  generation: z.number().int().nonnegative(),
});

// Use the same protected database as the generated API configuration. Never
// fall back to the local database or a timestamp guessed by the release job.
export async function captureDeployment(
  closure: Closure,
  control: Control,
  values: Record<string, string | undefined>,
  call: typeof fetch = fetch,
  options: { reconcileInterrupted?: boolean } = {},
) {
  const account = z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .parse(values.CLOUDFLARE_ACCOUNT_ID);
  const db = z.uuid().parse(values.D1_DATABASE_ID);
  const token = values.CLOUDFLARE_API_TOKEN;
  if (!token) throw Error('Missing recovery credential');
  if (options.reconcileInterrupted) await reconcileInterrupted(closure, control);
  async function bookmark() {
    const response = await call(
      'https://api.cloudflare.com/client/v4/accounts/' +
        account +
        '/d1/database/' +
        db +
        '/time_travel/bookmark',
      {
        headers: { Authorization: 'Bearer ' + token },
        redirect: 'manual',
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!response.ok) throw Error('Could not obtain D1 bookmark');
    const data = z
      .object({
        success: z.literal(true),
        result: z.object({ bookmark: z.string().min(1).max(256) }),
      })
      .safeParse(await response.json());
    if (!data.success) throw Error('Unverified D1 bookmark');
    return data.data.result.bookmark;
  }
  async function readCopy() {
    const result = await control('recovery/capture/copy', closure);
    if (result.status !== 200) throw Error('Private copy failed');
    const copy = proof
      .extend({ bookmark: z.string().min(1).max(256).optional() })
      .parse(await result.json());
    if (copy.releaseId !== closure.releaseId || copy.pauseId !== closure.pauseId)
      throw Error('Unrelated recovery copy');
    return copy;
  }
  let receipt: z.infer<typeof proof>;
  return captureRecovery(closure, control, {
    recoverFinished: async () => {
      const { backup, bookmark } = await readCopy();
      if (!bookmark) throw Error('Missing sealed bookmark');
      return { backup, bookmark };
    },
    backup: async () => {
      receipt = proof.parse(await readCopy());
      return receipt.backup;
    },
    bookmark,
    verify: async (backup, mark) => {
      if ((await bookmark()) !== mark) return false;
      const result = await control('recovery/capture/verify', {
        ...closure,
        backup,
        bookmark: mark,
      });
      if (result.status !== 200) return false;
      const verified = proof.extend({ bookmark: z.literal(mark) }).parse(await result.json());
      return JSON.stringify(proof.parse(verified)) === JSON.stringify(receipt);
    },
  });
}
