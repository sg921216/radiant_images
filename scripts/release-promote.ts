import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from '../packages/shared/src/validation';
import { prepareRelease } from './prepare-release';
import {
  privateArtifacts,
  qualifyCandidate,
  servingDescriptions,
  verifyDeployedDelivery,
} from './release-artifacts';
import { captureInstallation } from './release-capture';
import { withReleaseControl } from './release-control';
import { checkProductionStart } from './release-gate';
import { installVerification } from './release-ingress';
import { migrateV1, uploadVersion } from './release-install';
import { installationProvider } from './release-install-provider';
import { checkDescriptions, releaseIntent } from './release-owner';
import { unpackRelease } from './release-package';
import { probeGateway } from './release-probe';
import { promoteDeployment } from './release-promotion-runner';
import { readV1Site } from './release-publication';
import { cloudflareIngress } from './release-routing';
import { verificationStore } from './release-verification-store';

type Settings = Record<string, string | undefined>;
type Gateway = { API: Fetcher; WEB: Fetcher; RECOVERY: R2Bucket; DB: D1Database };
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

// The release ID and scope remain stable through a fresh runner and recovery.
// Trial IDs and the actual saved profiles are recorded at each opening instead.
export async function runPromotion(values: Settings) {
  const choice = z.enum(['deploy', 'recover', 'repair']).parse(values.RELEASE_V1);
  const operation = z.enum(['promote', 'activate-sharing']).parse(values.RELEASE_OPERATION);
  const releaseId = releaseIntent.shape.releaseId.parse(values.RELEASE_ID);
  const target = releaseIntent.shape.target.parse(values.API_WORKER_NAME);
  const zip = digest.parse(values.RELEASE_PACKAGE_SHA256);
  const tooling = z
    .string()
    .regex(/^[a-f0-9]{40}$/)
    .parse(values.RELEASE_TOOLING);
  const operator = z
    .string()
    .min(32)
    .regex(/^[\x21-\x7e]+$/)
    .parse(values.RELEASE_OPERATOR);
  const reader = digest.parse(values.RELEASE_STATUS_DIGEST);
  const registry = JSON.stringify({
    [hash(operator)]: 'release-operator',
    [reader]: 'status-only',
  });
  const session = z
    .string()
    .regex(/^[a-zA-Z0-9_-]{43}$/)
    .parse(values.RELEASE_PROBE_SESSION);
  const clientId = z.ulid().parse(values.RELEASE_PROBE_CLIENT);
  const bucket = z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)
    .parse(values.RECOVERY_BUCKET);
  const sharingMode =
    z.enum(['true', 'false']).parse(values.SESSION_SHARING_ENABLED) === 'true' ? 'on' : 'off';
  if (
    hash(operator) === reader ||
    hash(readFileSync('.wrangler/release.zip')) !== zip ||
    bucket === values.MEDIA_BUCKET ||
    !values.MEDIA_BUCKET
  )
    throw Error('Invalid promotion input');
  const provider = installationProvider(values);
  const ingress = cloudflareIngress(values);
  prepareRelease('preflight', values);
  const { archive, manifests } = qualifyCandidate(values);
  const digests = {
    api: manifests.api.sha256,
    web: manifests.web.sha256,
    assets: manifests.assets.sha256,
  };
  const { apiOnly, deployed } = checkProductionStart(
    values,
    read(values.RELEASE_TARGET_SNAPSHOT!),
    digests,
  );
  const { api, web, assets, apiVersion, webVersion, schema } = deployed;
  if (choice === 'repair' && schema !== '0003') throw Error('Expected a first V1 cutover');
  const prior = { api, web, assets, apiVersion, webVersion, sharingMode: deployed.sharingMode };
  const evidence = read(values.RELEASE_QUALIFICATION!);
  const generation = digest.parse(deployed.signingGeneration ?? evidence.signingGeneration);
  const previousPackage = schema === '0004' ? digest.parse(evidence.previousPackage) : undefined;
  if (apiOnly && previousPackage !== zip) throw Error('A mode change requires the same package');
  const plan = releaseIntent.parse({
    releaseId,
    target,
    operation,
    schema: '0004',
    signingGeneration: generation,
    starting: { apiVersion: z.uuid().parse(apiVersion), webVersion: z.uuid().parse(webVersion) },
    intended: {
      ...digests,
      apiVersion: 'pending-api',
      webVersion: apiOnly ? webVersion : 'pending-web',
      sharingMode,
    },
  });
  const webOrigin = values.WEB_ORIGIN!,
    apiOrigin = values.API_ORIGIN!;
  const scope = hash(
    JSON.stringify([
      zip,
      previousPackage,
      tooling,
      registry,
      values.CLOUDFLARE_ACCOUNT_ID,
      values.WEB_WORKER_NAME,
      webOrigin,
      apiOrigin,
      values.D1_DATABASE_ID,
      values.MEDIA_BUCKET,
      bucket,
      values.PUBLIC_CONTACT_EMAIL,
      values.TURNSTILE_SITE_KEY,
      clientId,
    ]),
  );
  const directory = mkdtempSync(resolve('.wrangler/promotion-'));
  const recovering = choice === 'recover';
  let serving = values;
  if (recovering) {
    if (!previousPackage) throw Error('Cannot deploy 001 code on V1 data');
    const previous = resolve(directory, 'previous');
    unpackRelease(readFileSync('.wrangler/previous.zip'), previousPackage, previous);
    privateArtifacts({ archive: previous, digests: prior }, webOrigin, apiOrigin);
    serving = {
      ...values,
      RELEASE_ARCHIVE: previous,
      RELEASE_QUALIFICATION: '.wrangler/recovery-qualification.json',
      SESSION_SHARING_ENABLED: String(prior.sharingMode === 'on'),
      VERIFICATION_DELIVERY_DIGEST: prior.api,
    };
  }
  privateArtifacts({ archive, digests }, webOrigin, apiOrigin);
  await ingress.verifyRoutes();
  prepareRelease('check-api', values);
  if (!apiOnly) prepareRelease('check-web', values);
  const configPath = resolve(directory, 'gateway.jsonc');
  writeFileSync(
    configPath,
    JSON.stringify({
      name: 'radiant-promotion-gateway',
      compatibility_date: '2026-11-13',
      workers_dev: false,
      preview_urls: false,
      observability: { enabled: false },
      services: [
        { binding: 'API', service: target, remote: true },
        { binding: 'WEB', service: values.WEB_WORKER_NAME, remote: true },
      ],
      r2_buckets: [{ binding: 'RECOVERY', bucket_name: bucket, remote: true }],
      d1_databases: [
        {
          binding: 'DB',
          database_name: values.D1_DATABASE_NAME,
          database_id: values.D1_DATABASE_ID,
          remote: true,
        },
      ],
    }),
    { mode: 0o600 },
  );
  const { getPlatformProxy } = await import('wrangler');
  const proxy = await getPlatformProxy<Gateway>({
    configPath,
    remoteBindings: true,
    persist: false,
    envFiles: [],
  });
  try {
    const { API, WEB, DB, RECOVERY } = proxy.env;
    return await withReleaseControl(
      {
        configPath: resolve('.wrangler/check-control.jsonc'),
        service: target,
        releaseId,
        credential: operator,
      },
      async (control) => {
        const verifyBlock = () => ingress.verifyBlock('v1');
        async function profiles(version: string, mode: string, openingId?: string) {
          const response = await control('release/profiles', {
            releaseId,
            apiVersion: version,
            openingId,
          });
          if (response.status !== 200) throw Error('Unverified delivery settings');
          return z
            .object({
              apiVersion: z.literal(version),
              sharingMode: z.literal(mode),
              releaseId: z.literal(releaseId),
              openingId: openingId ? z.literal(openingId) : z.undefined(),
              senderProfileId: digest,
              destinationProfileId: digest,
              deliveryDigest: digest.optional(),
            })
            .parse(await response.json());
        }
        return promoteDeployment({ releaseId, plan, prior, scope, schema }, choice, {
          apiOrigin,
          ...provider,
          ...ingress,
          control,
          verifyBlock,
          async preflight() {
            await provider.verifyAvailable(prior);
            const settings = await profiles(prior.apiVersion, prior.sharingMode);
            if (
              settings.senderProfileId !== values.RELEASE_SENDER_PROFILE ||
              settings.destinationProfileId !== values.RELEASE_DESTINATION_PROFILE ||
              (prior.sharingMode === 'on' && settings.deliveryDigest !== prior.api)
            )
              throw Error('Serving delivery profiles changed');
          },
          async upload(service, tag) {
            await ingress.verifyRoutes();
            prepareRelease('check-' + service, values);
            privateArtifacts({ archive, digests }, webOrigin, apiOrigin);
            writeFileSync(
              '.wrangler/release-' + service + '.jsonc',
              readFileSync('.wrangler/check-' + service + '.jsonc'),
              { mode: 0o600 },
            );
            return uploadVersion(service, tag, values, registry);
          },
          capture: (intent, pause) => captureInstallation(intent, pause, control, values),
          async migrate() {
            await verifyBlock();
            migrateV1(values);
          },
          async descriptions(pair, pauseId) {
            const readSaved = servingDescriptions(serving, {
              first: provider.descriptions,
              async readClosure() {
                await verifyBlock();
                const response = await control('schedules/status');
                if (response.status !== 200) throw Error('Missing admission status');
                const result = await provider.inspect('0004');
                return {
                  ...((await response.json()) as object),
                  schema: result.schema,
                  releaseId,
                  databaseId: values.D1_DATABASE_ID,
                  apiOrigin,
                  webOrigin,
                  webBlocked: true,
                  apiBlocked: true,
                };
              },
            });
            const publication = await readSaved({ releaseId, target, pauseId, pair });
            checkDescriptions(publication);
            return publication.defaults;
          },
          async checkSite(stage) {
            if (stage === 'private') await ingress.purgeBootstrap('v1');
            await readV1Site(
              async (request) => {
                const origin = new URL(request.url).origin;
                if (origin !== apiOrigin && origin !== webOrigin)
                  throw Error('Unexpected publication origin');
                if (stage === 'external') return fetch(request);
                return (origin === apiOrigin ? API : WEB).fetch(request);
              },
              apiOrigin,
              webOrigin,
              await provider.approved(),
            );
          },
          probe: (pair) =>
            probeGateway({
              clientId,
              session,
              apiOrigin,
              webOrigin,
              mode: pair.sharingMode,
              db: DB,
              fetch: (request) => API.fetch(request),
            }),
          async delivery(pair, openingId) {
            const actual = await profiles(pair.apiVersion, pair.sharingMode, openingId);
            const settings = {
              ...serving,
              RELEASE_API_VERSION: pair.apiVersion,
              RELEASE_WEB_VERSION: pair.webVersion,
              RELEASE_SENDER_PROFILE: actual.senderProfileId,
              RELEASE_DESTINATION_PROFILE: actual.destinationProfileId,
            };
            const verified = verifyDeployedDelivery(settings, {
              ...pair,
              ...actual,
              apiOrigin,
              webOrigin,
              apiBlocked: true,
              webBlocked: true,
            });
            await installVerification(verificationStore(RECOVERY, bucket), bucket, verified);
            return verified;
          },
        });
      },
    );
  } finally {
    await proxy.dispose();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    console.log(JSON.stringify(await runPromotion(process.env)));
  } catch {
    console.error(
      'V1 release incomplete. Check the private deployment and admission status under the same release ID.',
    );
    process.exitCode = 1;
  }
}
