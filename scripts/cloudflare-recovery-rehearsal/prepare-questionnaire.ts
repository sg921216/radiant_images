import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { questionnaireConfig, recoveryConfig, recoveryDirectory } from './config';
import { stageLegacyQuestionnaire } from './legacy-questionnaire-source';

const run = process.env.RI_RECOVERY_RUN;
const [build] = process.argv.slice(2);
if (!run || (build !== '001' && build !== 'V1'))
  throw new Error('Select the disposable recovery run and the 001 or V1 application.');
const directory = recoveryDirectory(run);
const manifest = JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8'));
const base = recoveryConfig(run, manifest.databaseId);
if (
  manifest.suffix !== run ||
  manifest.name !== base.name ||
  !/^[a-f0-9]{32}$/.test(manifest.accountId)
)
  throw new Error('The disposable target manifest does not match this run.');
const main =
  build === '001'
    ? stageLegacyQuestionnaire().probe
    : resolve('apps/api/rehearsal/questionnaire-check.ts');
const config = { ...questionnaireConfig(base, main), account_id: manifest.accountId };
const path = join(directory, 'questionnaire-' + build + '.jsonc');
writeFileSync(path, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 });
console.log(path);
