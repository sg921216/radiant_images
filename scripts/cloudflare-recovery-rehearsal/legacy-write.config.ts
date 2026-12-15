import { realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { stageRollbackApi, stagePredecessorFeeds } from '../stage-predecessor';
import api from '../../apps/api/vitest.config';
import { stageLegacyQuestionnaire } from './legacy-questionnaire-source';

// Use the pinned 001 application and its own shared DTOs behind the rehearsal harness.
const { stage } = stageLegacyQuestionnaire();
stagePredecessorFeeds(stage);
stageRollbackApi(resolve('.'), stage);
const parent = realpathSync(resolve('apps/api/.wrangler'));
process.once('exit', () => {
  const path = realpathSync(stage);
  if (dirname(path) === parent) rmSync(path, { recursive: true, force: true });
});
export default {
  ...api,
  resolve: {
    alias: [
      { find: /^\.\.\/src\/index$/, replacement: join(stage, 'apps/api/src/index.ts') },
      // Only the application handler and its own dependencies come from 001.
      // These release controls are supplied by the current rehearsal harness.
      ...['writeAdmission', 'sessionShare'].map((service) => ({
        find: '../apps/api/src/services/' + service,
        replacement: resolve('apps/api/src/services/' + service + '.ts'),
      })),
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
      /the selected owner date edit|last inquiry claim|pause|retains release ownership|unreadable inventory|indeterminate send|scheduled reconciliation|redelivery of the daily/,
  },
};
