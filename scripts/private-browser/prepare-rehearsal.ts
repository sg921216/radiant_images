import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unstable_readConfig } from 'wrangler';
import { scopeKey, fixtureAddress, participantOrigins, type Scope } from './rehearsal-state';
import { workerFirstPaths } from '../../apps/web/app/lib/marketingPaths';
import { privateArtifacts, type PinnedPair } from '../release-artifacts';

function bindings(scope: Scope, databaseId: string, webOrigin: string, apiOrigin: string) {
  scopeKey(scope);
  const prefix = 'ri-' + scope.target + '-' + scope.run;
  if (prefix.length > 48 || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(databaseId))
    throw new Error('Invalid rehearsal configuration.');
  checkPrivateDatabase(databaseId);
  for (const origin of [webOrigin, apiOrigin])
    if (new URL(origin).origin !== origin) throw new Error('Invalid rehearsal origin.');
  const base = unstable_readConfig({ config: resolve('apps/api/wrangler.toml') });
  const closed = {
    compatibility_date: base.compatibility_date,
    compatibility_flags: base.compatibility_flags,
    workers_dev: false,
    preview_urls: false,
    routes: [],
    observability: { enabled: false },
    send_metrics: false,
  };
  const apiBindings = {
    ...closed,
    name: prefix + '-api',
    images: base.images,
    durable_objects: base.durable_objects,
    migrations: base.migrations,
    d1_databases: [
      {
        binding: 'DB',
        database_name: prefix,
        database_id: databaseId,
        migrations_dir: resolve('apps/api/src/db/migrations'),
      },
    ],
    r2_buckets: [
      { binding: 'MEDIA', bucket_name: prefix + '-media' },
      { binding: 'RECOVERY', bucket_name: prefix + '-recovery' },
    ],
  };
  const webBindings = {
    ...closed,
    name: prefix + '-web',
    vars: { WEB_ORIGIN: webOrigin, API_ORIGIN: apiOrigin },
    assets: {
      directory: resolve('apps/web/build/client'),
      binding: 'ASSETS',
      html_handling: 'drop-trailing-slash',
      run_worker_first: workerFirstPaths,
    },
    services: [{ binding: 'API', service: apiBindings.name }],
  };
  return { closed, prefix, apiBindings, webBindings };
}

export function checkPrivateDatabase(databaseId: string) {
  const production = unstable_readConfig({ config: resolve('apps/api/wrangler.acceptance.toml') });
  const db = production.d1_databases.find((row: { binding: string }) => row.binding === 'DB');
  if (!db?.database_id || db.database_id.toLowerCase() === databaseId.toLowerCase())
    throw Error('Private release checks require an isolated database');
}

export function privateCandidateConfigs(
  scope: Scope,
  databaseId: string,
  webOrigin: string,
  apiOrigin: string,
  pinned: PinnedPair & { mode: 'off' | 'on' },
) {
  const { apiBindings, webBindings } = bindings(scope, databaseId, webOrigin, apiOrigin);
  if (scope.target !== 'private-candidate' || !['off', 'on'].includes(pinned.mode))
    throw Error('Invalid private qualification target.');
  const files = privateArtifacts(pinned, webOrigin, apiOrigin);
  return {
    api: {
      ...apiBindings,
      ...files.api,
      vars: {
        ...webBindings.vars,
        TRIAL_TARGET: 'private-candidate',
        RELEASE_TARGET: apiBindings.name,
        SESSION_SHARING_ENABLED: String(pinned.mode === 'on'),
      },
      version_metadata: { binding: 'RELEASE_VERSION' },
    },
    web: {
      ...webBindings,
      ...files.web,
      name: 'radiant-images-web-rehearsal',
      assets: { ...webBindings.assets, directory: files.assets },
    },
  };
}

export function rehearsalConfigs(
  scope: Scope,
  databaseId: string,
  recipients: string[],
  webOrigin: string,
  apiOrigin: string,
  mode = 'off',
) {
  const { closed, prefix, apiBindings, webBindings } = bindings(
    scope,
    databaseId,
    webOrigin,
    apiOrigin,
  );
  if (!['on', 'off'].includes(mode) || !recipients.length || !recipients.every(fixtureAddress))
    throw Error('Invalid rehearsal configuration.');
  const vars = { REHEARSAL_TARGET: scope.target, REHEARSAL_RUN: scope.run };
  const mailbox = {
    ...closed,
    name: prefix + '-mailbox',
    main: resolve('scripts/private-browser/mailbox.ts'),
    vars: { ...vars, REHEARSAL_RECIPIENTS: recipients.join(',') },
    durable_objects: { bindings: [{ name: 'INBOX', class_name: 'Inbox' }] },
    migrations: [{ tag: 'inbox-v1', new_sqlite_classes: ['Inbox'] }],
    r2_buckets: [{ binding: 'REHEARSAL_CLOCK', bucket_name: prefix + '-clock' }],
  };
  const tester = {
    ...closed,
    name: prefix + '-tester',
    main: resolve('scripts/private-browser/fixture-runner.ts'),
    vars,
    services: [
      { binding: 'REHEARSAL_FIXTURES', service: mailbox.name, entrypoint: 'FixtureRunner' },
    ],
  };
  return {
    api: {
      ...apiBindings,
      main: resolve('scripts/private-browser/rehearsal-api.ts'),
      vars: {
        ...vars,
        ...webBindings.vars,
        SESSION_SHARING_ENABLED: String(mode === 'on'),
        ...(participantOrigins(scope.target, webOrigin, apiOrigin, mode === 'on') && {
          REHEARSAL_TURNSTILE: 'simulated',
        }),
        ...(scope.target === 'cutover-rehearsal' && { RELEASE_TARGET: apiBindings.name }),
      },
      version_metadata: { binding: 'RELEASE_VERSION' },
      services: [{ binding: 'REHEARSAL_MAILBOX', service: mailbox.name }],
    },
    mailbox,
    tester,
    web: { ...webBindings, main: resolve('apps/web/worker.ts'), minify: true },
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [target, run, id, addresses, web, api, mode] = process.argv.slice(2);
  if (!target || !run || !id || !addresses || !web || !api)
    throw new Error(
      'Pass the rehearsal target, run, D1 ID, synthetic recipients, web origin and API origin.',
    );
  const configs = rehearsalConfigs({ target, run }, id, addresses.split(','), web, api, mode);
  const directory = resolve('.wrangler', 'private-rehearsal', target, run);
  mkdirSync(directory, { recursive: true });
  for (const [name, config] of Object.entries(configs))
    writeFileSync(join(directory, name + '.jsonc'), JSON.stringify(config, null, 2) + '\n');
}
