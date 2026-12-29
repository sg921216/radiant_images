import { createHash } from 'node:crypto';
import { z } from '../../packages/shared/src/validation';
import fixture from '../../e2e/fixtures/recovered-publication.json' with { type: 'json' };
import type { ReleaseStore } from '../release-owner';
import type { RestoredImagesCheck } from '../release-publication';

const variants = ['full', 'card', 'thumb'] as const;
const samples = (['withdrawn', 'approved'] as const).flatMap((role) =>
  variants.map((variant) => {
    const photo = fixture.photos[role];
    return {
      role,
      variant,
      path: '/images/' + photo.id + '/' + variant,
      bytes: Buffer.from(photo.webp[variant], 'base64'),
    };
  }),
);

type Trial = {
  apiOrigin: string;
  target: string;
  releaseId: string;
  runId: string;
  restore: 'backup' | 'bookmark';
};

const cacheStatus = z.enum([
  'HIT',
  'MISS',
  'STALE',
  'EXPIRED',
  'REVALIDATED',
  'DYNAMIC',
  'BYPASS',
  'UPDATING',
]);
const warmRound = z
  .array(
    z.strictObject({
      role: z.enum(['withdrawn', 'approved']),
      variant: z.enum(variants),
      status: z.literal(200),
      ok: z.literal(true),
      cache: cacheStatus.nullable(),
      age: z.int().nonnegative().nullable(),
    }),
  )
  .length(samples.length)
  .refine((rows) =>
    rows.every((row, i) => row.role === samples[i]?.role && row.variant === samples[i]?.variant),
  );
const warmEvidence = z.object({
  first: warmRound,
  repeat: warmRound.refine((rows) =>
    rows.every(({ cache, age }) => cache === 'HIT' || (cache === null && age !== null && age > 0)),
  ),
});
const missing = z.object({ error: z.object({ code: z.literal('not_found') }) });

// The two rounds before withdrawal and the first reads after opening must
// take the same ordinary public path. Only the fixed synthetic fixture is read.
export function recoveryImages(
  { apiOrigin, target, releaseId, runId, restore }: Trial,
  store: ReleaseStore,
  read: (request: Request) => Promise<Response> = fetch,
) {
  const url = new URL(apiOrigin);
  if (
    url.protocol !== 'https:' ||
    url.origin !== apiOrigin ||
    ['radiantimagesct.com', 'app.radiantimagesct.com', 'api.radiantimagesct.com'].includes(
      url.hostname.replace(/\.$/, ''),
    ) ||
    ![target, releaseId, runId].every((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id)) ||
    !['backup', 'bookmark'].includes(restore)
  )
    throw Error('Expected an isolated derivative rehearsal');
  const key = `rehearsals/${target}/${releaseId}/images/${runId}.json`;
  const scope = createHash('sha256')
    .update(JSON.stringify([apiOrigin, target, releaseId, runId, restore, fixture]))
    .digest('hex');
  const save = async (previous: string | null, fields: object) => {
    const value = JSON.stringify({
      scope,
      restore,
      revision: fixture.revision,
      at: new Date().toISOString(),
      ...fields,
    });
    if (!(await store.write(key, previous, value)))
      throw Error('Derivative rehearsal already claimed');
    const row = await store.read(key);
    if (row?.value !== value) throw Error('Unconfirmed derivative rehearsal record');
    return row.version;
  };
  async function observe(after: boolean) {
    return Promise.all(
      samples.map(async ({ path, bytes, role, variant }) => {
        try {
          const response = await read(
            new Request(apiOrigin + path, {
              redirect: 'manual',
              signal: AbortSignal.timeout(15000),
            }),
          );
          const { status, headers } = response;
          const cache = cacheStatus.safeParse(headers.get('cf-cache-status'));
          const age = headers.get('age');
          const type = headers.get('content-type')?.split(';')[0];
          const withdrawn = after && role === 'withdrawn';
          const ok = withdrawn
            ? status === 404 &&
              type === 'application/json' &&
              missing.safeParse(await response.json().catch(() => null)).success
            : status === 200 &&
              type === 'image/webp' &&
              headers.get('cache-control') === 'public, max-age=20, must-revalidate' &&
              bytes.equals(new Uint8Array(await response.arrayBuffer()));
          if (!response.bodyUsed) await response.body?.cancel();
          return {
            role,
            variant,
            status,
            ok,
            cache: cache.success ? cache.data : null,
            age: age && /^\d{1,10}$/.test(age) ? Number(age) : null,
          };
        } catch {
          return { role, variant, status: null, ok: false, cache: null, age: null };
        }
      }),
    );
  }

  async function warm() {
    const version = await save(null, { status: 'warming' });
    const first = await observe(false);
    const repeat = await observe(false);
    const ok = warmEvidence.safeParse({ first, repeat }).success;
    await save(version, { status: ok ? 'warm' : 'failed', first, repeat });
    if (!ok) throw Error('Unverified derivative cache');
  }

  const verifyRestoredImages: RestoredImagesCheck = async (opening) => {
    const row = await store.read(key);
    const record = row && JSON.parse(row.value);
    if (
      !row ||
      record.scope !== scope ||
      record.status !== 'warm' ||
      opening.apiOrigin !== apiOrigin ||
      opening.target !== target ||
      opening.releaseId !== releaseId
    )
      throw Error('Missing unused derivative rehearsal');
    const warmed = warmEvidence.safeParse(record);
    if (!warmed.success) throw Error('Incomplete derivative cache evidence');
    const { pauseId, apiVersion, webVersion } = opening;
    const evidence = {
      ...warmed.data,
      warmedAt: record.at,
      opening: { target, releaseId, pauseId, apiVersion, webVersion },
    };
    // A crash or a competing runner must never turn a second GET into a first observation.
    const version = await save(row.version, { ...evidence, status: 'reading' });
    const results = await observe(true);
    const ok = results.every((result) => result.ok);
    await save(version, { ...evidence, status: ok ? 'passed' : 'failed', results });
    if (!ok) throw Error('Unverified restored derivative');
  };
  return { warm, verifyRestoredImages, key };
}
