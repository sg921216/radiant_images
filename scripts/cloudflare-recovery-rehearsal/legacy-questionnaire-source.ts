import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';

// Stage inside the API workspace so the predecessor uses its pinned external dependencies.
export function stageLegacyQuestionnaire() {
  const revision = 'bfed491b7ad99422e07d10e144a664737dfddd3a';
  const parent = resolve('apps/api/.wrangler');
  mkdirSync(parent, { recursive: true });
  const stage = mkdtempSync(join(parent, 'questionnaire-001-'));
  const archive = execFileSync(
    'git',
    [
      'archive',
      '--format=zip',
      revision,
      'apps/api/src',
      'packages/shared/package.json',
      'packages/shared/src',
    ],
    { maxBuffer: 8 * 1024 * 1024 },
  );
  for (const [name, data] of Object.entries(unzipSync(archive))) {
    if (name.endsWith('/')) continue;
    const file = join(stage, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, data);
  }
  mkdirSync(join(stage, 'node_modules/@radiant'), { recursive: true });
  symlinkSync(
    join(stage, 'packages/shared'),
    join(stage, 'node_modules/@radiant/shared'),
    'junction',
  );
  const probe = join(stage, 'apps/api/rehearsal/questionnaire-check.ts');
  mkdirSync(dirname(probe), { recursive: true });
  copyFileSync('apps/api/rehearsal/questionnaire-check.ts', probe);
  return { stage, probe };
}
