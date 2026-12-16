import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from '../packages/shared/src/validation';
import { trialStore } from './live-mail-trial-store';
import { prepareRelease } from './prepare-release';
import { releaseManifests } from './release-artifacts';
import { captureInstallation } from './release-capture';
import { withReleaseControl } from './release-control';
import { cloudflareIngress } from './release-routing';
import { installationProvider } from './release-install-provider';
import { installPredecessor } from './release-installation';
import { releaseIntent } from './release-owner';

type Settings = Record<string, string | undefined>;
const hash = (input: string | Buffer) => createHash('sha256').update(input).digest('hex');
const pinned = z.string().regex(/^[a-f0-9]{64}$/);
const approved = z.object({
  installation: z.enum(['original', 'qualified']),
  apiVersion: z.uuid(),
  webVersion: z.uuid(),
});
const coverage = z.object({
  releaseId: releaseIntent.shape.releaseId,
  target: releaseIntent.shape.target,
  database: z.uuid(),
  recoveryBucket: z.string(),
  mediaBucket: z.string(),
  from: z.iso.datetime({ precision: 3 }),
  inventoryVerified: z.literal(true),
  manualWritersSuspended: z.literal(true),
  originalApi: z.uuid(),
  originalWeb: z.uuid(),
});
const cli = join(
  dirname(createRequire(import.meta.url).resolve('wrangler/package.json')),
  'bin/wrangler.js',
);

function wranglerEnvironment(values: Settings, report?: string) {
  // Never forward the private probe session or the operator credential.
  return Object.assign(Object.create(null) as NodeJS.ProcessEnv, {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    CI: 'true',
    WRANGLER_SEND_METRICS: 'false',
    ...(report && { WRANGLER_OUTPUT_FILE_PATH: report }),
    CLOUDFLARE_ACCOUNT_ID: values.CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_API_TOKEN: values.CLOUDFLARE_API_TOKEN,
  });
}

export function migrateV1(values: Settings) {
  const config = '.wrangler/check-api.jsonc';
  const { d1_databases } = JSON.parse(readFileSync(config, 'utf8'));
  const database = z.uuid().parse(values.D1_DATABASE_ID);
  const directory = resolve('apps/api/src/db/migrations');
  z.tuple([
    z.object({
      binding: z.literal('DB'),
      database_id: z.literal(database),
      migrations_dir: z.literal(directory),
    }),
  ]).parse(d1_databases);
  execFileSync(
    process.execPath,
    [cli, 'd1', 'migrations', 'apply', 'DB', '--remote', '--config', config],
    {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 300000,
      env: wranglerEnvironment(values),
    },
  );
}

export function uploadVersion(
  service: 'api' | 'web',
  tag: string,
  values: Settings,
  registry: string,
  signingKey?: string,
) {
  if (!/^[a-f0-9]{32}$/.test(tag)) throw Error('Invalid release version tag');
  const report = resolve('.wrangler', tag + '.jsonl');
  const secrets = resolve('.wrangler', tag + '.secret');
  const args = [
    cli,
    'versions',
    'upload',
    '--config',
    '.wrangler/release-' + service + '.jsonc',
    '--no-bundle',
    '--tag',
    tag,
  ];
  if (service === 'api') {
    writeFileSync(
      secrets,
      JSON.stringify({ RELEASE_CREDENTIALS: registry, AUTH_KEY: signingKey }),
      {
        flag: 'wx',
        mode: 0o600,
      },
    );
    args.push('--secrets-file', secrets);
  }
  try {
    execFileSync(process.execPath, args, {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 300000,
      env: wranglerEnvironment(values, report),
    });
    const reports = readFileSync(report, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    const [result] = z
      .tuple([
        z.object({
          worker_name: z.literal(
            service === 'api' ? values.API_WORKER_NAME! : values.WEB_WORKER_NAME!,
          ),
          version_id: z.uuid(),
          preview_url: z.nullish(z.string().length(0)),
        }),
      ])
      .parse(reports.filter((r) => r.type === 'version-upload'));
    return result.version_id;
  } finally {
    if (service === 'api') unlinkSync(secrets);
  }
}

export function predecessorInputs(values: Settings) {
  const releaseId = releaseIntent.shape.releaseId.parse(values.RELEASE_ID);
  const target = releaseIntent.shape.target.parse(values.API_WORKER_NAME);
  const operator = z
    .string()
    .min(32)
    .regex(/^[\x21-\x7e]+$/)
    .parse(values.RELEASE_OPERATOR);
  const reader = pinned.parse(values.RELEASE_STATUS_DIGEST);
  if (hash(operator) === reader) throw Error('Expected separate operator and status credentials');
  const registry = JSON.stringify({
    [hash(operator)]: 'release-operator',
    [reader]: 'status-only',
  });
  const archive = values.RELEASE_ARCHIVE!;
  const digest = pinned.parse(values.RELEASE_PACKAGE_SHA256);
  if (hash(readFileSync('.wrangler/release.zip')) !== digest) throw Error('Package changed');
  const original = approved.parse(
    JSON.parse(readFileSync(values.RELEASE_TARGET_SNAPSHOT!, 'utf8')),
  );
  const qualification = JSON.parse(readFileSync(values.RELEASE_QUALIFICATION!, 'utf8'));
  const check =
    original.installation === 'original'
      ? coverage.parse(qualification.predecessor?.legacyCoverage)
      : undefined;
  if (
    check &&
    (check.target !== target ||
      check.releaseId !== releaseId ||
      check.database !== values.D1_DATABASE_ID ||
      check.mediaBucket !== values.MEDIA_BUCKET ||
      check.recoveryBucket !== values.RECOVERY_BUCKET ||
      check.originalApi !== original.apiVersion ||
      check.originalWeb !== original.webVersion ||
      check.mediaBucket === check.recoveryBucket)
  )
    throw Error('Legacy coverage belongs to another target');
  const bucket = z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)
    .parse(values.RECOVERY_BUCKET);
  if (!values.MEDIA_BUCKET || values.MEDIA_BUCKET === bucket)
    throw Error('Missing separate media binding');
  const provider = installationProvider(values);
  const ingress = cloudflareIngress(values);
  const scope = {
    service: target,
    configPath: resolve('.wrangler/release-control.jsonc'),
    releaseId,
    credential: operator,
  };
  const pair = () => {
    const { api, web, assets } = releaseManifests(archive);
    return { api: api.sha256, web: web.sha256, assets: assets.sha256 };
  };
  // Re-run all gates and regenerate both configurations on the checked bytes.
  if (check) prepareRelease('api', values);
  prepareRelease('web', values);
  const input = {
    releaseId,
    target,
    starting: { apiVersion: original.apiVersion, webVersion: original.webVersion },
    pair: pair(),
    package: digest,
    tooling: values.RELEASE_TOOLING!,
    bindings: hash(
      JSON.stringify([
        values.CLOUDFLARE_ACCOUNT_ID,
        values.WEB_WORKER_NAME,
        values.WEB_ORIGIN,
        values.API_ORIGIN,
        values.D1_DATABASE_ID,
        values.MEDIA_BUCKET,
        bucket,
        registry,
        values.PUBLIC_CONTACT_EMAIL,
      ]),
    ),
  };
  async function uploadChecked(service: 'api' | 'web', tag: string) {
    await ingress.verifyRoutes();
    prepareRelease(service, values);
    if (JSON.stringify(pair()) !== JSON.stringify(input.pair))
      throw Error('Package changed during upload');
    const version = uploadVersion(service, tag, values, registry);
    if ((await provider.lookup(service, tag)) !== version) throw Error('Worker upload unverified');
    return version;
  }
  return { input, boundary: check?.from, scope, bucket, provider, ingress, uploadChecked };
}

export async function runInstallation(values: Settings) {
  if (
    values.RELEASE_OPERATION !== 'publish-bounded-001' ||
    values.SESSION_SHARING_ENABLED !== 'false' ||
    values.RELEASE_INSTALL !== 'true' ||
    values.SERVICE !== 'api'
  )
    throw Error('Expected a protected first installation');
  const { input, boundary, scope, bucket, provider, ingress, uploadChecked } =
    predecessorInputs(values);
  if (!boundary) throw Error('Expected an original API');
  const { releaseId, target } = input;
  await ingress.verifyRoutes();
  const configPath = resolve('.wrangler/installation-storage.jsonc');
  writeFileSync(
    configPath,
    JSON.stringify({
      name: 'radiant-installation-storage',
      compatibility_date: '2026-11-13',
      workers_dev: false,
      preview_urls: false,
      r2_buckets: [{ binding: 'RECOVERY', bucket_name: bucket, remote: true }],
    }),
    { mode: 0o600 },
  );
  const { getPlatformProxy } = await import('wrangler');
  const proxy = await getPlatformProxy<{ RECOVERY: R2Bucket }>({
    configPath,
    remoteBindings: true,
    persist: false,
    envFiles: [],
  });
  try {
    const recovery = proxy.env.RECOVERY;
    return await installPredecessor({ ...input, boundary }, trialStore(recovery), {
      ...provider,
      ...ingress,
      upload: uploadChecked,
      async legacy() {
        const entry = await recovery.get('releases/' + target + '/' + releaseId + '/legacy.json');
        return entry ? entry.json() : null;
      },
      async handoff(plan) {
        return withReleaseControl(scope, async (control) => {
          const response = await control('release/handoff', { releaseId, plan });
          if (response.status !== 200) throw Error('API handoff refused');
          return response.json();
        });
      },
      async capture(plan, pauseId) {
        await withReleaseControl(scope, (control) =>
          captureInstallation(plan, pauseId, control, values),
        );
      },
    });
  } finally {
    await proxy.dispose();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    console.log(JSON.stringify(await runInstallation(process.env)));
    console.log('Installed 001 admission controls. Both hosts and both admissions remain closed.');
  } catch (error) {
    const awaiting = error instanceof Error && error.message.startsWith('Awaiting complete legacy');
    console.error(
      awaiting
        ? 'Both hosts blocked. Record terminal legacy outcomes in the protected release folder and rerun the same release.'
        : 'Installation incomplete. Check the private release record and provider state before resuming the same release.',
    );
    process.exitCode = 1;
  }
}
