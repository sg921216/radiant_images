import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unzipSync } from 'fflate';
import { releaseManifests } from './release-artifacts';

// Verify the protected package before extraction, then check the individual
// manifests against qualification independently in both jobs.
export function unpackRelease(bytes: Uint8Array, digest: string, destination: string) {
  if (createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('Release package digest mismatch');
  const names = new Set<string>();
  const files = unzipSync(bytes, {
    filter(entry) {
      const parts = entry.name.split('/');
      if (parts.at(-1) === '') parts.pop();
      if (
        !['api', 'web', 'assets'].includes(parts[0] ?? '') ||
        parts.some((part) => !part || part === '.' || part === '..' || /[\\:\p{Cc}]/u.test(part)) ||
        names.has(entry.name)
      )
        throw Error('Unexpected release package path');
      names.add(entry.name);
      return !entry.name.endsWith('/');
    },
  });
  mkdirSync(destination);
  for (const [name, contents] of Object.entries(files)) {
    const path = join(destination, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents, { flag: 'wx' });
  }
  return releaseManifests(destination);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { RELEASE_ARCHIVE, RELEASE_PACKAGE_SHA256 } = process.env;
  if (!RELEASE_ARCHIVE || !RELEASE_PACKAGE_SHA256) throw Error('Missing package identity');
  unpackRelease(readFileSync('.wrangler/release.zip'), RELEASE_PACKAGE_SHA256, RELEASE_ARCHIVE);
}
