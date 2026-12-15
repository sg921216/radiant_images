import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cloudflareIngress } from './release-routing';
import { bootstrapSchema } from '../packages/shared/src/schemas/content';
import { z } from '../packages/shared/src/validation';
import type { boundedReleaseGate } from './release-gate';
import type { ReleaseOwner } from './release-owner';
import type { VerificationStore } from './release-verification-store';
import { verifyDeployedDelivery } from './release-artifacts';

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

type SettingsControl = (route: string, body: object) => Promise<Response>;

async function installVerification(
  recovery: VerificationStore | undefined,
  bucket: string | undefined,
  delivery: ReturnType<typeof verifyDeployedDelivery>,
) {
  if (delivery.sharingMode !== 'on') return;
  if (!bucket || !recovery || recovery.bucket !== bucket)
    throw Error('Wrong recovery bucket for verification');
  const {
    deliveryDigest,
    senderProfileId,
    verificationCount: started,
    verificationRunId: runId,
  } = delivery;
  if (!deliveryDigest || !runId || !started || started < 10)
    throw Error('Missing verification summary');
  // Persist the qualified aggregate consumed by Settings, never individual receipts.
  const key = 'verification-delivery/' + deliveryDigest + '/' + senderProfileId + '.json';
  const summary = {
    status: 'passed',
    runId,
    deliveryDigest,
    senderProfileId,
    started,
    summaryCount: started,
    receivedWithinFiveMinutes: started,
  };
  const matches = (row: { value: string } | null) =>
    !!row && isDeepStrictEqual(JSON.parse(row.value), summary);
  const current = await recovery.read(key);
  if (matches(current)) return;
  if (!(await recovery.write(key, current?.version ?? null, JSON.stringify(summary))))
    throw Error('Verification summary changed during installation');
  if (!matches(await recovery.read(key))) throw Error('Verification summary read-back failed');
}

// Only accept a new primary read after Settings has drained. Leave the hold
// in place on any failure, including a lost acknowledgement at the edge.
export async function openV1(
  owner: ReleaseOwner,
  values: Parameters<typeof verifyDeployedDelivery>[0],
  probe: unknown,
  controls: {
    control: SettingsControl;
    recovery?: VerificationStore;
    observe: () => Promise<unknown>;
    verifyBlock: () => Promise<void>;
    open: () => Promise<void>;
  },
  clearance?: unknown,
) {
  const attempt = await owner.beginOpening();
  await settingsControl(controls.control, 'hold', attempt);
  const delivery = verifyDeployedDelivery(values, await controls.observe());
  await owner.perform(
    'open',
    controls.open,
    { ...attempt, probe, delivery, clearance },
    async () => {
      await controls.verifyBlock();
      await installVerification(controls.recovery, values.RECOVERY_BUCKET, delivery);
    },
  );
  return attempt;
}

async function settingsControl(
  control: SettingsControl,
  action: 'hold' | 'release',
  attempt: { releaseId: string; openingId: string },
) {
  const response = await control('release/settings/' + action, attempt);
  if (response.status === 202) throw Error('Settings are still draining');
  if (response.status !== 200 || !isDeepStrictEqual(await response.json(), attempt))
    throw Error('Settings control not confirmed for this opening');
}

export async function releaseSettings(
  owner: ReleaseOwner,
  attempt: { releaseId: string; openingId: string },
  control: SettingsControl,
  external: unknown,
) {
  await owner.confirmOpening(attempt.openingId, external);
  await settingsControl(control, 'release', attempt);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv[2] !== 'verify') throw Error('Expected the read-only verify operation');
  await cloudflareIngress(process.env).verifyRoutes();
  console.log('Verified both production Worker mappings and disabled aliases.');
}
