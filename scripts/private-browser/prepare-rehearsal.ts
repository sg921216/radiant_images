import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unstable_readConfig } from 'wrangler';
import { scopeKey, fixtureAddress, type Scope } from './rehearsal-state';
import { workerFirstPaths } from '../../apps/web/app/lib/marketingPaths';

export function rehearsalConfigs(
  scope: Scope,
  databaseId: string,
  recipients: string[],
  webOrigin: string,
  apiOrigin: string,
) {
  scopeKey(scope);
  const prefix = 'ri-' + scope.target + '-' + scope.run;
  if (
    prefix.length > 48 ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(databaseId) ||
    !recipients.length ||
    !recipients.every(fixtureAddress)
  )
    throw new Error('Invalid rehearsal configuration.');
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
  const api = {
    ...closed,
    name: prefix + '-api',
    main: resolve('scripts/private-browser/rehearsal-api.ts'),
    vars: { ...vars, WEB_ORIGIN: webOrigin, API_ORIGIN: apiOrigin },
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
    services: [{ binding: 'REHEARSAL_MAILBOX', service: mailbox.name }],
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
  const web = {
    ...closed,
    name: prefix + '-web',
    main: resolve('apps/web/worker.ts'),
    minify: true,
    vars: { WEB_ORIGIN: webOrigin, API_ORIGIN: apiOrigin },
    assets: {
      directory: resolve('apps/web/build/client'),
      binding: 'ASSETS',
      html_handling: 'drop-trailing-slash',
      run_worker_first: workerFirstPaths,
    },
    services: [{ binding: 'API', service: api.name }],
  };
  return { api, mailbox, tester, web };
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [target, run, id, addresses, web, api] = process.argv.slice(2);
  if (!target || !run || !id || !addresses || !web || !api)
    throw new Error(
      'Pass the rehearsal target, run, D1 ID, synthetic recipients, web origin and API origin.',
    );
  const configs = rehearsalConfigs({ target, run }, id, addresses.split(','), web, api);
  const directory = resolve('.wrangler', 'private-rehearsal', target, run);
  mkdirSync(directory, { recursive: true });
  for (const [name, config] of Object.entries(configs))
    writeFileSync(join(directory, name + '.jsonc'), JSON.stringify(config, null, 2) + '\n');
}
