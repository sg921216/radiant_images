import { z } from 'zod';
import type { Env } from '../src/env';
import {
  createBackup,
  restoreBackup,
  reopenAfterRestore,
  prepareBookmark,
  reconcileBookmark,
} from '../src/services/backup';

const point = z.string().min(1).max(256);
const commands = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('capture') }),
  z.strictObject({
    action: z.literal('restore'),
    key: z.string().regex(/^backups\/[0-9A-HJKMNP-TV-Z]{26}\.json$/),
    at: z.iso.datetime().optional(),
    authoritative: z.boolean().optional(),
  }),
  z.strictObject({
    action: z.literal('prepare'),
    bookmark: point,
    authoritative: z.boolean().optional(),
  }),
  z.strictObject({ action: z.literal('reconcile'), bookmark: point }),
  z.strictObject({ action: z.literal('reopen') }),
]);
export async function recoveryCopy(
  request: Request,
  env: Env & { REHEARSAL_RUN?: string; REHEARSAL_TARGET?: string },
) {
  if (
    request.method !== 'POST' ||
    env.REHEARSAL_TARGET !== 'disposable-recovery' ||
    !env.REHEARSAL_RUN
  )
    return new Response(null, { status: 404 });
  if (request.headers.get('X-Rehearsal-Run') !== env.REHEARSAL_RUN)
    return new Response(null, { status: 409 });
  const result = commands.safeParse(await request.json().catch(() => null));
  if (!result.success) return new Response(null, { status: 400 });
  const action = result.data;
  const now = new Date();
  switch (action.action) {
    case 'capture': {
      const key = await createBackup(env, now);
      const copy = await env.RECOVERY.head(key);
      if (!copy) throw new Error('Unverified recovery copy.');
      return Response.json({ key, bytes: copy.size, createdAt: now.toISOString() });
    }
    case 'restore':
      await restoreBackup(
        env,
        action.key,
        action.at ? new Date(action.at) : now,
        action.authoritative,
      );
      break;
    case 'prepare':
      await prepareBookmark(env, action.bookmark, now, action.authoritative);
      break;
    case 'reconcile':
      await reconcileBookmark(env, action.bookmark);
      break;
    case 'reopen':
      await reopenAfterRestore(env);
      break;
  }
  return Response.json({ ok: true, action: action.action });
}
