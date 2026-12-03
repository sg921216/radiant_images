import { realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import api from '../../apps/api/vitest.config';
import { stageLegacyQuestionnaire } from './legacy-questionnaire-source';

// Use the pinned 001 application and its own shared DTOs behind the rehearsal harness.
const { stage } = stageLegacyQuestionnaire();
const parent = realpathSync(resolve('apps/api/.wrangler'));
process.once('exit', () => {
  const path = realpathSync(stage);
  if (dirname(path) === parent) rmSync(path, { recursive: true, force: true });
});
export default {
  ...api,
  resolve: {
    alias: [{ find: '../apps/api/src', replacement: join(stage, 'apps/api/src') }],
  },
  test: {
    ...api.test,
    name: '001-owner-write',
    include: ['apps/api/tests/recovery-rehearsal.test.ts'],
    setupFiles: ['apps/api/tests/legacy-questionnaire.setup.ts'],
    testNamePattern: /the selected owner date edit/,
  },
};
