import { isDeepStrictEqual } from 'node:util';
import { bootstrapSchema } from '../packages/shared/src/schemas/content';
import { z } from '../packages/shared/src/validation';
import type { boundedReleaseGate } from './release-gate';

const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const stamp = z.iso.datetime({ precision: 3 });
const versions = z.object({
  releaseId: identifier,
  apiVersion: identifier,
  webVersion: identifier,
});
const observation = versions.extend({
  apiOrigin: z.url(),
  webOrigin: z.url(),
  api: z.string(),
  web: z.string(),
  assets: z.string(),
  sharingMode: z.literal('off'),
  schema: z.literal('0003'),
  apiPercent: z.literal(100),
  webPercent: z.literal(100),
  apiBlocked: z.boolean(),
  webBlocked: z.boolean(),
  checkedAt: stamp,
  cache: z.object({
    method: z.enum(['purged', 'expired']),
    verifiedAt: stamp,
    allVariants: z.literal(true),
  }),
  archived: bootstrapSchema,
  bounded: bootstrapSchema,
  approved: z.array(z.string()),
});
const handoff = z.object({
  handoff: z.object({
    releaseId: identifier,
    apiVersion: identifier,
    capture: z.literal('verified'),
    owner: z.literal('coordinator'),
  }),
});

// Run against the tester gateway before opening, then against both ordinary
// public origins. Only the latter observation can start the sole-service clock.
export function verifyBoundedOpening(
  plan: ReturnType<typeof boundedReleaseGate>,
  expected: z.infer<typeof versions>,
  snapshot: unknown,
  stage: 'private' | 'external' = 'private',
) {
  const parsed = observation.safeParse(snapshot);
  if (!parsed.success) throw Error('Incomplete predecessor deployment or publication observation.');
  const actual = parsed.data;
  const blocked = stage === 'private';
  if (
    !isDeepStrictEqual(versions.parse(actual), versions.parse(expected)) ||
    actual.apiOrigin !== plan.target.apiOrigin ||
    actual.webOrigin !== plan.target.webOrigin ||
    actual.api !== plan.pair.api ||
    actual.web !== plan.pair.web ||
    actual.assets !== plan.pair.assets ||
    actual.apiBlocked !== blocked ||
    actual.webBlocked !== blocked ||
    (!plan.firstInstall && actual.apiVersion !== plan.target.apiVersion)
  )
    throw Error('Predecessor version, target or traffic mismatch.');
  if (plan.firstInstall) {
    const result = handoff.safeParse(snapshot);
    if (
      !result.success ||
      result.data.handoff.releaseId !== actual.releaseId ||
      result.data.handoff.apiVersion !== actual.apiVersion
    )
      throw Error('First installation and recovery capture not verified.');
  }
  if (
    Date.parse(actual.checkedAt) > Date.now() ||
    actual.cache.verifiedAt > actual.checkedAt ||
    actual.archived.gallery.length !== 0 ||
    new Set(actual.approved).size !== actual.approved.length ||
    !isDeepStrictEqual(
      actual.bounded.gallery.map((image) => image.id),
      actual.approved,
    ) ||
    !isDeepStrictEqual({ ...actual.bounded, gallery: [] }, actual.archived)
  )
    throw Error('Unsafe predecessor feed or unverified legacy cache clearance.');
  return {
    ...versions.parse(actual),
    ...plan.pair,
    checkedAt: actual.checkedAt,
    ...(stage === 'external' && { soleFrom: actual.checkedAt }),
  };
}
