import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assertLocalTarget } from './local-target';
export function migrateSynthetic(apiOrigin: string, config: string, state: string) {
  assertLocalTarget(apiOrigin);
  const result = spawnSync(
    process.execPath,
    [
      resolve('node_modules/wrangler/bin/wrangler.js'),
      'd1',
      'migrations',
      'apply',
      'DB',
      '--local',
      '--config',
      config,
      '--persist-to',
      state,
    ],
    {
      stdio: 'pipe',
      windowsHide: true,
      env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
    },
  );
  if (result.error || result.status !== 0) throw new Error('Synthetic D1 migrations failed.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  migrateSynthetic(
    process.env.RADIANT_API_ORIGIN ?? 'http://127.0.0.1:8787',
    resolve('e2e/wrangler.toml'),
    resolve('.wrangler/e2e'),
  );
}
