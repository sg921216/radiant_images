import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unpackRelease } from './release-package';
import { privateCandidateConfigs } from './private-browser/prepare-rehearsal';
import { trialConfigs } from './prepare-live-mail-trial';

// Keep these files out of both the protected production runner and the
// rehearsal containing the active walkthrough fixtures. No deployment here.
export function preparePrivateRelease(
  zip: string,
  pins: string,
  target: string,
  inventory: string,
) {
  if (!['live-mail-trial', 'candidate-off', 'candidate-on'].includes(target))
    throw Error('Expected live-mail-trial, candidate-off or candidate-on');
  const record = JSON.parse(readFileSync(pins, 'utf8'));
  const settings = JSON.parse(readFileSync(inventory, 'utf8'));
  const parent = resolve('.wrangler');
  mkdirSync(parent, { recursive: true });
  const directory = mkdtempSync(join(parent, 'private-release-'));
  const archive = join(directory, 'archive');
  unpackRelease(readFileSync(zip), record.package, archive);
  const pinned = { archive, digests: record };
  const { api, web } =
    target === 'live-mail-trial'
      ? trialConfigs(settings, pinned)
      : privateCandidateConfigs(
          { target: 'private-candidate', run: settings.run },
          settings.databaseId,
          settings.webOrigin,
          settings.apiOrigin,
          { ...pinned, mode: target === 'candidate-on' ? 'on' : 'off' },
        );
  for (const [name, config] of Object.entries({ api, web }))
    writeFileSync(join(directory, name + '.jsonc'), JSON.stringify(config, null, 2) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
  return directory;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [zip, pins, target, inventory] = process.argv.slice(2);
  if (!zip || !pins || !target || !inventory)
    throw Error('Supply the V1 ZIP, digest record, private target and private inventory JSON');
  console.log(preparePrivateRelease(zip, pins, target, inventory));
}
