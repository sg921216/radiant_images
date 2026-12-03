import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unstable_readConfig } from 'wrangler';
import { workerFirstPaths } from '../apps/web/app/lib/marketingPaths';

type Inventory = {
  accountId: string;
  apiWorker: string;
  webWorker: string;
  controlWorker: string;
  operatorWorker: string;
  protectedOperatorOrigin?: string;
  webOrigin: string;
  apiOrigin: string;
  databaseName: string;
  databaseId: string;
  recoveryBucket: string;
  mediaBucket: string;
  probeClient: string;
  operatorIds: string[];
  liveSending?: boolean;
};
export function trialConfigs(i: Inventory) {
  const workers = [i.webWorker, i.apiWorker, i.controlWorker, i.operatorWorker];
  if (
    !/^[a-f\d]{32}$/.test(i.accountId) ||
    !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(i.databaseId) ||
    !workers.every((name) => typeof name === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(name)) ||
    new Set(workers).size !== workers.length ||
    ![i.databaseName, i.recoveryBucket, i.mediaBucket].every(Boolean) ||
    i.recoveryBucket === i.mediaBucket ||
    (i.liveSending !== undefined && typeof i.liveSending !== 'boolean') ||
    !Array.isArray(i.operatorIds) ||
    (i.liveSending === true && !i.operatorIds.length) ||
    !i.operatorIds.every((id) => /^\d+$/.test(id)) ||
    !i.probeClient
  )
    throw Error('Incomplete private trial inventory');
  if (
    i.webOrigin === i.apiOrigin ||
    ![
      i.webOrigin,
      i.apiOrigin,
      ...(i.protectedOperatorOrigin === undefined ? [] : [i.protectedOperatorOrigin]),
    ].every((origin) => new URL(origin).origin === origin && new URL(origin).protocol === 'https:')
  )
    throw Error('Two exact private HTTPS origins are required');
  const base = unstable_readConfig({ config: resolve('apps/api/wrangler.toml') });
  const closed = {
    account_id: i.accountId,
    workers_dev: false,
    preview_urls: false,
    routes: [],
    compatibility_date: base.compatibility_date,
    compatibility_flags: base.compatibility_flags,
    observability: { enabled: false },
    send_metrics: false,
  };
  const target = { TRIAL_TARGET: 'live-mail-trial' };
  const origins = { WEB_ORIGIN: i.webOrigin, API_ORIGIN: i.apiOrigin };
  const recovery = { binding: 'RECOVERY', bucket_name: i.recoveryBucket };
  const version_metadata = { binding: 'TRIAL_VERSION' };
  const api = { binding: 'API', service: i.apiWorker };
  return {
    api: {
      ...closed,
      name: i.apiWorker,
      main: resolve('apps/api/src/index.ts'),
      vars: {
        ...target,
        ...origins,
        TRIAL_LIVE_SENDING: i.liveSending === true ? 'enabled' : 'disabled',
      },
      version_metadata,
      images: base.images,
      durable_objects: base.durable_objects,
      migrations: base.migrations,
      d1_databases: [
        {
          binding: 'DB',
          database_name: i.databaseName,
          database_id: i.databaseId,
          migrations_dir: resolve('apps/api/src/db/migrations'),
        },
      ],
      r2_buckets: [recovery, { binding: 'MEDIA', bucket_name: i.mediaBucket }],
    },
    web: {
      ...closed,
      name: i.webWorker,
      main: resolve('apps/web/worker.ts'),
      minify: true,
      vars: origins,
      version_metadata,
      services: [api],
      assets: {
        binding: 'ASSETS',
        directory: resolve('apps/web/build/client'),
        html_handling: 'drop-trailing-slash',
        run_worker_first: workerFirstPaths,
      },
    },
    control: {
      ...closed,
      name: i.controlWorker,
      main: resolve('scripts/live-mail-trial-control.ts'),
      vars: { ...target, ...origins, TRIAL_PROBE_CLIENT: i.probeClient },
      browser: { binding: 'BROWSER' },
      services: [
        api,
        { binding: 'API_CONTROL', service: i.apiWorker, entrypoint: 'TrialApi' },
        { binding: 'WEB', service: i.webWorker },
      ],
      r2_buckets: [recovery],
    },
    operator: {
      ...closed,
      ...(i.protectedOperatorOrigin
        ? {
            routes: [{ pattern: new URL(i.protectedOperatorOrigin).hostname, custom_domain: true }],
          }
        : {}),
      name: i.operatorWorker,
      main: resolve('scripts/live-mail-trial-gateway.ts'),
      vars: {
        ...target,
        OPERATOR_IDS: i.operatorIds.join(','),
        TRIAL_ACCOUNT_ID: i.accountId,
        TRIAL_WEB_WORKER: i.webWorker,
        TRIAL_API_WORKER: i.apiWorker,
      },
      services: [{ binding: 'TRIAL_CONTROL', service: i.controlWorker }],
      r2_buckets: [recovery],
    },
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw Error('Pass the private target inventory JSON file');
  const configs = trialConfigs(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  const directory = resolve('.wrangler/live-mail-trial');
  mkdirSync(directory, { recursive: true });
  for (const [name, config] of Object.entries(configs))
    writeFileSync(join(directory, name + '.jsonc'), JSON.stringify(config, null, 2) + '\n');
}
