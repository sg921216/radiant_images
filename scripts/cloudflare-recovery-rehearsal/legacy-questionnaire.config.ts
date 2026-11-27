import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import api from '../../apps/api/vitest.config';
import { stageLegacyQuestionnaire } from './legacy-questionnaire-source';

// This qualification uses two distinct revisions. The pinned T019 tool restores D1.
// The predecessor application reads the restored schema and handles each submission.
const restore = resolve('.wrangler/t019-restore/e8d1feb685a4/bundle/worker.js');
if (
  createHash('sha256').update(readFileSync(restore)).digest('hex') !==
  '8bd86115d9b7e4d57087afb4294deb9d0d8f0e0a66289cf07a256eee7ed7a6d6'
)
  throw new Error('The recorded T019 restore module is required.');
const { stage } = stageLegacyQuestionnaire();
const stageParent = realpathSync(resolve('apps/api/.wrangler'));
process.once('exit', () => {
  const path = realpathSync(stage);
  if (dirname(path) === stageParent) rmSync(path, { recursive: true, force: true });
});
const operator = join(stage, 'qualification.ts');
writeFileSync(
  operator,
  `import restore from ${JSON.stringify(restore.replaceAll('\\', '/'))};
import questionnaireCheck from './apps/api/rehearsal/questionnaire-check';
export default { fetch(request, env) {
  return new URL(request.url).pathname === '/questionnaire-check'
    ? questionnaireCheck.fetch(request, env) : restore.fetch(request, env);
} };`,
);

export default {
  ...api,
  resolve: {
    alias: [
      { find: /^\.\.\/src$/, replacement: join(stage, 'apps/api/src/index.ts') },
      { find: '../../../scripts/cloudflare-recovery-rehearsal/worker', replacement: operator },
    ],
  },
  test: {
    ...api.test,
    name: '001-questionnaire-recovery',
    include: ['apps/api/tests/recovery-rehearsal.test.ts'],
    setupFiles: ['apps/api/tests/legacy-questionnaire.setup.ts'],
    testNamePattern: /(?:v1 copy|native bookmark)'? and retry verify questionnaire handlers/,
  },
};
