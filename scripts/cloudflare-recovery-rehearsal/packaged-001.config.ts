import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import api, { workerPlugins } from '../../apps/api/vitest.config';
import { unpackRelease } from '../release-package';

// Run the exported Worker and both release classes from the same verified ZIP.
// The setup only applies migrations through 0003. No remote bindings or egress.
const { RI_PREDECESSOR_ZIP, RELEASE_PACKAGE_SHA256 } = process.env;
if (!RI_PREDECESSOR_ZIP || !RELEASE_PACKAGE_SHA256)
  throw Error('Missing predecessor package identity');
const location = resolve('apps/api/.wrangler');
mkdirSync(location, { recursive: true });
const parent = realpathSync(location);
const stage = mkdtempSync(join(parent, 'packaged-001-'));
process.once('exit', () => {
  const path = realpathSync(stage);
  if (dirname(path) === parent && path === stage) rmSync(path, { recursive: true, force: true });
});
const archive = join(stage, 'archive');
const digests = unpackRelease(readFileSync(RI_PREDECESSOR_ZIP), RELEASE_PACKAGE_SHA256, archive);
const entry = join(archive, 'api', digests.api.entry!);
export default {
  ...api,
  plugins: workerPlugins(entry),
  resolve: {
    alias: [
      { find: /^\.\.\/src\/index$/, replacement: entry },
      { find: /^\.\.\/\.\.\/src$/, replacement: entry },
    ],
  },
  test: {
    ...api.test,
    name: 'packaged-001',
    include: ['apps/api/tests/scheduled-dispatch.test.ts'],
    setupFiles: ['apps/api/tests/legacy-questionnaire.setup.ts'],
    testNamePattern:
      /pause|retains release ownership|unreadable inventory|indeterminate send|scheduled reconciliation|redelivery of the daily/,
  },
};
