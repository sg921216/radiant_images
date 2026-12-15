import { z } from '../packages/shared/src/validation';

const drained = z.object({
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
  },
) {
  async function check(route: string, expected: 'idle' | 'held' | 'finished') {
    const response = await control(route, route === 'schedules/status' ? undefined : closure);
    if (response.status !== 200) throw Error('Capture not authorized or still draining');
    const snapshot = drained.safeParse(await response.json());
    if (
      !snapshot.success ||
      snapshot.data.pauseId !== closure.pauseId ||
      snapshot.data.captureState !== expected
    )
      throw Error('Recovery capture requires the current, drained closure');
  }
  await check('schedules/status', 'idle');
  await check('recovery/capture/begin', 'held');
  const backup = await recovery.backup();
  if (!backup) throw Error('Missing backup reference');
  const bookmark = await recovery.bookmark();
  if (!bookmark || (await recovery.verify(backup, bookmark)) !== true)
    throw Error('Recovery point unverified');
  await check('recovery/capture/finish', 'finished');
  return { ...closure, backup, bookmark };
}
