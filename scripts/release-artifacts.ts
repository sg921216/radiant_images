import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hasInquiryReceipts, hasVerificationReceipts } from './live-mail-trial';
import {
  preflightDescriptions,
  readDescriptionSnapshot,
  readPackagedDescriptions,
} from './release-descriptions';
import type { ReadDescriptions } from './release-owner';
import type { ReleaseDigests } from './release-gate';
import { sharingProof } from './release-probe';
import { z } from '../packages/shared/src/validation';

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

function manifest(directory: string, entry?: string) {
  const files: { path: string; sha256: string }[] = [];
  function visit(relative: string) {
    const location = join(directory, relative);
    const item = lstatSync(location);
    if (item.isDirectory()) {
      for (const name of readdirSync(location)) {
        if (/[\t\r\n\\]/.test(name)) throw Error('Invalid release artifact path.');
        visit(relative ? relative + '/' + name : name);
      }
      return;
    }
    if (!item.isFile()) throw Error('Expected regular release artifact files.');
    const bytes = readFileSync(location);
    if (entry) {
      if (!/\.m?js$/.test(relative)) throw Error('Unexpected file in Worker module set.');
      if (
        /write-barrier|X-Rehearsal-Operation|REHEARSAL_MAILBOX|REHEARSAL_CLOCK|X-Synthetic-Test/.test(
          bytes.toString(),
        )
      )
        throw Error('Rehearsal module in production artifacts.');
    }
    files.push({ path: relative, sha256: sha256(bytes) });
  }
  visit('');
  if (!files.length || (entry && !files.some((file) => file.path === entry)))
    throw Error('Incomplete release artifact set.');
  files.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  const lines = files.map((file) => file.path + '\t' + file.sha256 + '\n').join('');
  return {
    ...(entry && { entry }),
    files,
    sha256: sha256((entry ? 'entry\t' + entry + '\n' : '') + lines),
  };
}

export function releaseManifests(archive: string) {
  return {
    api: manifest(join(archive, 'api'), 'index.js'),
    web: manifest(join(archive, 'web'), 'worker.js'),
    assets: manifest(join(archive, 'assets')),
  };
}

export type PinnedPair = { archive: string; digests: ReleaseDigests };

export function archivedModules(archive: string, service: 'api' | 'web') {
  const base_dir = resolve(archive, service);
  return {
    main: join(base_dir, service === 'api' ? 'index.js' : 'worker.js'),
    no_bundle: true,
    base_dir,
    find_additional_modules: true,
    rules: [{ type: 'ESModule', globs: ['**/*.js', '**/*.mjs'], fallthrough: false }],
  };
}

// T071 and T074 establish the evidence used by production. Their private
// configurations must check the bytes without depending on that evidence.
export function privateArtifacts(
  { archive, digests }: PinnedPair,
  webOrigin: string,
  apiOrigin: string,
) {
  const manifests = releaseManifests(archive);
  for (const key of ['api', 'web', 'assets'] as const)
    if (manifests[key].sha256 !== digests[key])
      throw Error('Private release manifest mismatch: ' + key);
  // A matching digest alone does not establish that the gateway will serve
  // the origins baked into the browser's canonical links and network policy.
  const portfolio = readFileSync(join(archive, 'assets/portfolio/index.html'), 'utf8');
  const policy = JSON.parse(readFileSync(join(archive, 'assets/security-policy.json'), 'utf8'));
  if (
    webOrigin === apiOrigin ||
    [webOrigin, apiOrigin].some(
      (origin) => new URL(origin).origin !== origin || !origin.startsWith('https://'),
    ) ||
    !portfolio.includes('<link rel="canonical" href="' + webOrigin + '/portfolio"') ||
    !policy['Content-Security-Policy']
      ?.split(';')
      .some(
        (rule: string) =>
          rule.trim() ===
          "connect-src 'self' " + apiOrigin + ' https://challenges.cloudflare.com data:',
      )
  )
    throw Error('Private target origins differ from the V1 browser package');
  return {
    api: archivedModules(archive, 'api'),
    web: archivedModules(archive, 'web'),
    assets: resolve(archive, 'assets'),
  };
}

type Settings = Record<string, string | undefined>;
const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const runtimeVersions = z.object({ apiVersion: identifier, webVersion: identifier });
const candidateProbe = runtimeVersions.and(sharingProof);
const checkedAt = z.iso.datetime({ precision: 3 });
const deployment = z.object({
  api: digest,
  web: digest,
  assets: digest,
  senderProfileId: digest,
  destinationProfileId: digest,
  releaseId: identifier,
  apiVersion: identifier,
  webVersion: identifier,
  apiOrigin: z.url(),
  webOrigin: z.url(),
  apiBlocked: z.literal(true),
  webBlocked: z.literal(true),
  sharingMode: z.enum(['off', 'on']),
  deliveryDigest: digest.optional(),
});

// These checks must be possible before touching production. The description
// snapshot is taken later, once the owner has closed both write paths.
export function qualifyCandidate(values: Settings) {
  const root = values.RELEASE_ARCHIVE,
    proof = values.RELEASE_QUALIFICATION;
  if (!root || !proof) throw Error('Missing release archive or qualification evidence.');
  const archive = resolve(root);
  const manifests = releaseManifests(archive);
  const { t074, t071, t073 } = JSON.parse(readFileSync(proof, 'utf8'));
  for (const record of [t074, t071]) {
    if (
      record?.status !== 'passed' ||
      !identifier.safeParse(record.candidateId).success ||
      !runtimeVersions.safeParse(record).success ||
      record.api !== manifests.api.sha256 ||
      record.web !== manifests.web.sha256 ||
      record.assets !== manifests.assets.sha256
    )
      throw Error('Release artifacts do not match qualified candidate evidence.');
  }
  const off = candidateProbe.safeParse(t074.offProbe);
  if (
    !off.success ||
    off.data.sharingMode !== 'off' ||
    off.data.apiVersion !== t074.apiVersion ||
    off.data.webVersion !== t074.webVersion ||
    t074.target !== 'private-candidate' ||
    t074.schema !== '0004' ||
    !z.url().safeParse(t074.apiOrigin).success ||
    !z.url().safeParse(t074.webOrigin).success ||
    t074.apiOrigin !== values.API_ORIGIN ||
    t074.webOrigin !== values.WEB_ORIGIN ||
    t074.finalMode !== 'off' ||
    !checkedAt.safeParse(t074.checkedAt).success ||
    Date.parse(t074.checkedAt) > Date.now() ||
    // Even an off-only release must end its recorded rehearsals with sharing off.
    (t074.enabledProbe !== undefined &&
      (!checkedAt.safeParse(t074.enabledProbe?.checkedAt).success ||
        t074.enabledProbe.checkedAt >= t074.checkedAt)) ||
    t074.candidateId !== t071.candidateId
  )
    throw Error('Missing candidate-matched final sharing-off observation.');
  const sender = values.RELEASE_SENDER_PROFILE,
    destination = values.RELEASE_DESTINATION_PROFILE;
  if (
    t071.trial !== 'T071' ||
    t071.target !== 'live-mail-trial' ||
    typeof t071.runId !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(t071.runId) ||
    t071.startMode !== 'off' ||
    t071.endMode !== 'off' ||
    !Number.isSafeInteger(t071.started) ||
    t071.started < 10 ||
    t071.receivedWithinFiveMinutes !== t071.started ||
    !hasInquiryReceipts(t071) ||
    Date.parse(t071.finishedAt) > Date.now() ||
    !sender ||
    !destination ||
    !/^[a-f0-9]{64}$/.test(sender) ||
    !/^[a-f0-9]{64}$/.test(destination) ||
    sender !== t071.senderProfileId ||
    destination !== t071.destinationProfileId
  )
    throw Error('Missing matching inquiry trial and delivery settings.');
  let verificationRunId: string | undefined;
  if (values.SESSION_SHARING_ENABLED === 'true') {
    const on = candidateProbe.safeParse(t074.enabledProbe);
    if (
      !on.success ||
      on.data.sharingMode !== 'on' ||
      on.data.apiVersion === t074.apiVersion ||
      on.data.webVersion !== t074.webVersion
    )
      throw Error('Missing distinct enabled rehearsal for the qualified candidate');
    const delivery = values.VERIFICATION_DELIVERY_DIGEST;
    if (
      !delivery ||
      delivery !== manifests.api.sha256 ||
      t073?.status !== 'passed' ||
      t073.api !== delivery ||
      t073.target !== 'live-mail-trial' ||
      !identifier.safeParse(t073.runId).success ||
      !runtimeVersions.safeParse(t073).success ||
      t073.startMode !== 'off' ||
      t073.endMode !== 'off' ||
      t073.deliveryDigest !== delivery ||
      t073.delivery !== delivery ||
      t073.senderProfileId !== sender ||
      !Number.isSafeInteger(t073.started) ||
      t073.summaryCount !== t073.started ||
      t073.receivedWithinFiveMinutes !== t073.started ||
      !hasVerificationReceipts(t073) ||
      Date.parse(t073.finishedAt) > Date.now()
    )
      throw Error('Missing matching verification trial and delivery settings.');
    verificationRunId = t073.runId;
  }
  return {
    archive,
    manifests,
    inquiryRunId: t071.runId as string,
    sender,
    destination,
    verificationRunId,
    verificationCount: verificationRunId ? (t073.started as number) : undefined,
  };
}

export function qualifiedArchive(values: Settings) {
  const { archive, manifests } = qualifyCandidate(values);
  preflightDescriptions(archive, manifests.assets.files, values);
  return archive;
}

// Never use the file prepared for an earlier deployment as proof of the
// post-migration (or recovered) publication. Re-read the primary under pause.
export function servingDescriptions(
  values: Settings,
  source: Parameters<typeof readDescriptionSnapshot>[0],
): ReadDescriptions {
  return async ({ target, pair, releaseId, pauseId }) => {
    const archive = values.RELEASE_ARCHIVE;
    if (!archive || target !== values.API_WORKER_NAME || releaseId !== values.RELEASE_ID)
      throw Error('Different release description target');
    const saved = await readDescriptionSnapshot(source);
    const manifests = releaseManifests(archive);
    if (
      saved.schema !== '0004' ||
      manifests.api.sha256 !== pair.api ||
      manifests.web.sha256 !== pair.web ||
      manifests.assets.sha256 !== pair.assets
    )
      throw Error('Descriptions require the current V1 release archive');
    return readPackagedDescriptions(
      archive,
      manifests.assets.files,
      { ...values, RELEASE_PAUSE_ID: pauseId },
      saved,
    );
  };
}

export function verifyDeployedDelivery(values: Settings, observed: unknown) {
  const { manifests, inquiryRunId, sender, destination, verificationRunId, verificationCount } =
    qualifyCandidate(values);
  const result = deployment.safeParse(observed);
  if (!result.success) throw Error('Incomplete delivery observation under closure.');
  const actual = result.data;
  if (
    actual.releaseId !== values.RELEASE_ID ||
    actual.apiOrigin !== values.API_ORIGIN ||
    actual.webOrigin !== values.WEB_ORIGIN ||
    actual.apiVersion !== values.RELEASE_API_VERSION ||
    actual.webVersion !== values.RELEASE_WEB_VERSION ||
    actual.sharingMode !== (values.SESSION_SHARING_ENABLED === 'true' ? 'on' : 'off') ||
    (actual.sharingMode === 'on' &&
      actual.deliveryDigest !== values.VERIFICATION_DELIVERY_DIGEST) ||
    actual.api !== manifests.api.sha256 ||
    actual.web !== manifests.web.sha256 ||
    actual.assets !== manifests.assets.sha256 ||
    actual.senderProfileId !== sender ||
    actual.destinationProfileId !== destination
  )
    throw Error('Deployed pair or delivery settings differ from the qualified release.');
  return {
    ...actual,
    inquiryRunId,
    ...(verificationRunId && { verificationRunId, verificationCount }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw Error('Supply the packaged candidate directory.');
  console.log(JSON.stringify(releaseManifests(resolve(process.argv[2])), null, 2));
}
