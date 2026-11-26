import { bootstrapSchema } from '@radiant/shared';
import { z } from 'zod';
import type { Env } from '../src/env';
import { createApp } from '../src';
import { databaseVersion } from '../src/services/backupFormat';
import {
  prepareBookmark,
  reconcileBookmark,
  restoreBackup,
  reopenAfterRestore,
} from '../src/services/backup';

const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('restore-copy'),
    authoritative: z.boolean().optional(),
    key: z.string().regex(/^backups\/[0-9A-HJKMNP-TV-Z]{26}\.json$/),
  }),
  z.strictObject({
    action: z.literal('prepare-bookmark'),
    authoritative: z.boolean().optional(),
    bookmark: z.string().min(1).max(256),
  }),
  z.strictObject({ action: z.literal('reconcile-bookmark'), bookmark: z.string().min(1).max(256) }),
  z.strictObject({ action: z.literal('reopen') }),
]);

// The operator service binding is available only on the isolated rehearsal target.
// Keep the original API projections and the row-gated derivative handler in the tool.
export async function oldSchemaRecovery(request: Request, env: Env): Promise<Response> {
  if ((await databaseVersion(env.DB)) !== 1) return new Response(null, { status: 409 });
  const path = new URL(request.url).pathname;
  if (request.method === 'GET') {
    const projection = path === '/public/bootstrap' || path === '/public/001/bootstrap';
    if (!projection && !/^\/images\/[0-9A-HJKMNP-TV-Z]{26}\/(full|card|thumb)$/.test(path))
      return new Response(null, { status: 404 });
    const reply = await createApp().fetch(request, env);
    if (projection && reply.ok) bootstrapSchema.parse(await reply.clone().json());
    return reply;
  }
  if (request.method !== 'POST' || path !== '/old-schema')
    return new Response(null, { status: 404 });
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const input = parsed.data;
  switch (input.action) {
    case 'restore-copy':
      await restoreBackup(env, input.key, new Date(), input.authoritative);
      break;
    case 'prepare-bookmark':
      await prepareBookmark(env, input.bookmark, new Date(), input.authoritative);
      break;
    case 'reconcile-bookmark':
      await reconcileBookmark(env, input.bookmark);
      break;
    case 'reopen':
      await reopenAfterRestore(env);
  }
  return Response.json({ ok: true, action: input.action });
}
