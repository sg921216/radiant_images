import { z } from 'zod';
import type { Env } from '../env';
import { sha256 } from './crypto';

const bucket = z.enum(['MEDIA', 'RECOVERY']);
const object = z.strictObject({ bucket, key: z.string().min(1).max(1024) });
export const scheduledEffect = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('database') }),
  object.extend({ kind: z.literal('remove'), version: z.string().min(1) }),
  object.extend({
    kind: z.literal('put'),
    checksum: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  }),
]);
type Effect = z.infer<typeof scheduledEffect>;
export type RecordEffect = <T>(
  effect: Effect,
  dispatch: (operationId: string) => Promise<T>,
) => Promise<T>;

// The coordinator serializes cron work. Keep one bounded receipt for the last
// mutation, in the same D1 transaction, on both the old and current schemas.
export async function scheduledBatch(env: Env, statements: D1PreparedStatement[]) {
  if (!env.recordEffect) return env.DB.batch(statements);
  return env.recordEffect({ kind: 'database' }, (operationId) =>
    env.DB.batch([
      ...statements,
      env.DB.prepare(
        `INSERT INTO audit_events(id,actor,action,request_id,outcome)
        VALUES ('scheduled.last-write','system','scheduled.write',?,'ok')
        ON CONFLICT(id) DO UPDATE SET request_id=excluded.request_id, at=excluded.at`,
      ).bind(operationId),
    ]),
  );
}

export async function scheduledPut(
  env: Env,
  target: z.infer<typeof bucket>,
  key: string,
  value: string | ReadableStream,
  options: R2PutOptions,
) {
  const store = env[target];
  if (!env.recordEffect) return store.put(key, value, options);
  // Backup envelopes have an independent full-manifest and checksum check.
  const checksum =
    typeof value === 'string' && !key.startsWith('backups/') ? await sha256(value) : undefined;
  return env.recordEffect(
    { kind: 'put', bucket: target, key, ...(checksum && { checksum }) },
    (operationId) =>
      store.put(key, value, {
        ...options,
        customMetadata: { ...options.customMetadata, operationId },
      }),
  );
}

export async function scheduledDelete(env: Env, target: z.infer<typeof bucket>, key: string) {
  const store = env[target];
  if (!env.recordEffect) return store.delete(key);
  const previous = await store.head(key);
  if (!previous) return;
  await env.recordEffect({ kind: 'remove', bucket: target, key, version: previous.version }, () =>
    store.delete(key),
  );
}

export async function effectCommitted(env: Env, effect: Effect, operationId: string) {
  if (effect.kind === 'database')
    return !!(await env.DB.withSession('first-primary')
      .prepare(
        "SELECT 1 FROM audit_events WHERE id='scheduled.last-write' AND actor='system' AND action='scheduled.write' AND request_id=? AND outcome='ok'",
      )
      .bind(operationId)
      .first());
  const store = env[effect.bucket];
  if (effect.kind === 'remove') return (await store.head(effect.key)) === null;
  if (!effect.checksum)
    return (await store.head(effect.key))?.customMetadata?.operationId === operationId;
  const saved = await store.get(effect.key);
  return (
    saved?.customMetadata?.operationId === operationId &&
    (await sha256(await saved.text())) === effect.checksum
  );
}
