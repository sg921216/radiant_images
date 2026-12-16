import { isDeepStrictEqual } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cloudflareIngress } from './release-routing';
export { verifyBoundedOpening } from './release-publication';
import type { ReleaseOwner } from './release-owner';
import type { VerificationStore } from './release-verification-store';
import { verifyDeployedDelivery } from './release-artifacts';

type SettingsControl = (route: string, body: object) => Promise<Response>;

export async function installVerification(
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
