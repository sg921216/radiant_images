import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from '../packages/shared/src/validation';
import { prepareRelease } from './prepare-release';
import { privateArtifacts, qualifyCandidate, servingDescriptions } from './release-artifacts';
import { captureInstallation } from './release-capture';
import { withReleaseControl } from './release-control';
import { checkProductionStart } from './release-gate';
import { uploadVersion } from './release-install';
import { installationProvider } from './release-install-provider';
import { checkDescriptions, releaseIntent } from './release-owner';
import { unpackRelease } from './release-package';
import { rotateDeployment } from './release-rotation-runner';
import { cloudflareIngress } from './release-routing';

const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

// Only the final protected child receives these credentials. Both jobs have
// already qualified the candidate. Recheck it and the archived rollback ZIP
// in this process before acquiring the target or creating an inactive version.
export async function runRotation(values: Record<string, string | undefined>) {
  const mode = z.enum(['deploy', 'recover']).parse(values.RELEASE_ROTATION);
  const releaseId = releaseIntent.shape.releaseId.parse(values.RELEASE_ID);
  const target = releaseIntent.shape.target.parse(values.API_WORKER_NAME);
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
  const tooling = z
    .string()
    .regex(/^[a-f0-9]{40}$/)
    .parse(values.RELEASE_TOOLING);
  const zip = digest.parse(values.RELEASE_PACKAGE_SHA256);
  if (
    hash(operator) === reader ||
    hash(readFileSync('.wrangler/release.zip')) !== zip ||
    !values.RECOVERY_BUCKET ||
    values.RECOVERY_BUCKET === values.MEDIA_BUCKET ||
    !['true', 'false'].includes(values.SESSION_SHARING_ENABLED ?? '') ||
    values.RELEASE_OPERATION !== 'promote'
  )
    throw Error('Invalid protected rotation inputs');
  const { generation, previousPackage } = z
    .object({ generation: digest, previousPackage: digest })
    .parse(read(values.RELEASE_QUALIFICATION!).rotation);
  const directory = mkdtempSync(resolve('.wrangler/rotation-'));
  const previous = resolve(directory, 'previous');
  unpackRelease(readFileSync('.wrangler/previous.zip'), previousPackage, previous);
  const settings = { ...values, RELEASE_RECOVERY_ARCHIVE: previous };
  prepareRelease('preflight', settings);
  const { archive, manifests } = qualifyCandidate(settings);
  const digests = {
    api: manifests.api.sha256,
    web: manifests.web.sha256,
    assets: manifests.assets.sha256,
  };
  const { deployed } = checkProductionStart(
    settings,
    read(values.RELEASE_TARGET_SNAPSHOT!),
    digests,
  );
  const { api, web, assets, apiVersion, webVersion, sharingMode } = deployed;
  const prior = { api, web, assets, apiVersion, webVersion, sharingMode };
  const plan = releaseIntent.parse({
    releaseId,
    target,
    operation: 'promote',
    schema: '0004',
    signingGeneration: generation,
    starting: { apiVersion: z.uuid().parse(apiVersion), webVersion: z.uuid().parse(webVersion) },
    intended: { ...digests, apiVersion: 'pending-api', webVersion: 'pending-web', sharingMode },
  });
  const scope = hash(
    JSON.stringify([
      zip,
      previousPackage,
      tooling,
      registry,
      values.CLOUDFLARE_ACCOUNT_ID,
      values.WEB_WORKER_NAME,
      values.WEB_ORIGIN,
      values.API_ORIGIN,
      values.D1_DATABASE_ID,
      values.MEDIA_BUCKET,
      values.RECOVERY_BUCKET,
      values.PUBLIC_CONTACT_EMAIL,
      values.RELEASE_SENDER_PROFILE,
      values.RELEASE_DESTINATION_PROFILE,
      deployed.signingGeneration,
    ]),
  );
  const ingress = cloudflareIngress(values);
  const provider = installationProvider(values);
  const verifyPackages = () => {
    privateArtifacts({ archive, digests }, values.WEB_ORIGIN!, values.API_ORIGIN!);
    return privateArtifacts(
      { archive: previous, digests: prior },
      values.WEB_ORIGIN!,
      values.API_ORIGIN!,
    );
  };
  await ingress.verifyRoutes();
  prepareRelease('check-api', settings);
  prepareRelease('check-web', settings);
  verifyPackages();
  return withReleaseControl(
    {
      service: target,
      releaseId,
      credential: operator,
      configPath: resolve('.wrangler/check-control.jsonc'),
    },
    async (control) =>
      rotateDeployment({ releaseId, plan, prior, scope }, mode, {
        ...ingress,
        ...provider,
        control,
        inspect: () => provider.inspect('0004'),
        async descriptions(pair, pauseId) {
          const readSaved = servingDescriptions(
            {
              ...settings,
              RELEASE_ARCHIVE: mode === 'deploy' ? archive : previous,
            },
            {
              first: provider.descriptions,
              async readClosure() {
                await ingress.verifyBlock();
                const status = await control('schedules/status');
                if (status.status !== 200) throw Error('Missing admission status');
                const { schema } = await provider.inspect('0004');
                return {
                  ...((await status.json()) as object),
                  releaseId,
                  schema,
                  databaseId: values.D1_DATABASE_ID,
                  webOrigin: values.WEB_ORIGIN,
                  apiOrigin: values.API_ORIGIN,
                  webBlocked: true,
                  apiBlocked: true,
                };
              },
            },
          );
          checkDescriptions(await readSaved({ target, releaseId, pauseId, pair }));
        },
        capture: (bound, pauseId) => captureInstallation(bound, pauseId, control, values),
        async upload(service, tag) {
          await ingress.verifyRoutes();
          const worker = service === 'web' ? 'web' : 'api';
          prepareRelease('check-' + worker, settings);
          const rollback = verifyPackages();
          const config = read('.wrangler/check-' + worker + '.jsonc');
          if (service === 'recovery') {
            Object.assign(config, rollback.api);
            if (sharingMode === 'on') config.vars.VERIFICATION_DELIVERY_DIGEST = prior.api;
          }
          writeFileSync('.wrangler/release-' + worker + '.jsonc', JSON.stringify(config), {
            mode: 0o600,
          });
          return uploadVersion(worker, tag, values, registry, values.RELEASE_SIGNING_KEY);
        },
      }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await runRotation(process.env);
    console.log(JSON.stringify(result));
    console.log(
      'Confirmed closed deployment. Keep ingress and admissions paused for private verification.',
    );
  } catch {
    console.error(
      'Rotation incomplete. Reconcile the same release under closure before continuing.',
    );
    process.exitCode = 1;
  }
}
