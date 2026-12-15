import { copyFileSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import api from '../../apps/api/vitest.config';
import { stageLegacyQuestionnaire } from './legacy-questionnaire-source';

// Use the pinned 001 application and its own shared DTOs behind the rehearsal harness.
const { stage } = stageLegacyQuestionnaire();
// Overlay only the release audit protocol on the archived editor and 001 DTOs.
const entry = join(stage, 'apps/api/src/index.ts');
const source = readFileSync(entry, 'utf8');
const original = "c.set('requestId', crypto.randomUUID())";
if (!source.includes(original)) throw Error('Unexpected archived request ID initialization');
writeFileSync(
  entry,
  source.replace(original, "c.set('requestId', c.env.releaseOperationId ?? crypto.randomUUID())"),
);
copyFileSync('apps/api/src/services/mutation.ts', join(stage, 'apps/api/src/services/mutation.ts'));
const parent = realpathSync(resolve('apps/api/.wrangler'));
process.once('exit', () => {
  const path = realpathSync(stage);
  if (dirname(path) === parent) rmSync(path, { recursive: true, force: true });
});
export default {
  ...api,
  resolve: {
    alias: [
      {
        find: '../apps/api/src/services/writeAdmission',
        replacement: resolve('apps/api/src/services/writeAdmission.ts'),
      },
      { find: '../apps/api/src', replacement: join(stage, 'apps/api/src') },
    ],
  },
  test: {
    ...api.test,
    name: '001-owner-write',
    include: [
      'apps/api/tests/recovery-rehearsal.test.ts',
      'apps/api/tests/scheduled-dispatch.test.ts',
    ],
    setupFiles: ['apps/api/tests/legacy-questionnaire.setup.ts'],
    testNamePattern:
      /the selected owner date edit|pause|retains release ownership|unreadable inventory|indeterminate send|scheduled reconciliation|redelivery of the daily/,
  },
};
