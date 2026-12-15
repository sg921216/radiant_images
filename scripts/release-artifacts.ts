import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hasInquiryReceipts } from './live-mail-trial';
import { preflightDescriptions } from './release-descriptions';

const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

function manifest(directory: string, entry?: string) {
  const files: { path: string; sha256: string }[] = [];
  function visit(relative: string) {
    const location = join(directory, relative);
    const item = lstatSync(location);
    if (item.isDirectory()) {
      for (const name of readdirSync(location)) {
        if (/[\t\r\n\\]/.test(name)) throw Error('Invalid release artifact path.');
        visit(relative ? relative + '/' + name : name);
      }
      return;
    }
    if (!item.isFile()) throw Error('Expected regular release artifact files.');
    const bytes = readFileSync(location);
    if (entry) {
      if (!/\.m?js$/.test(relative)) throw Error('Unexpected file in Worker module set.');
      if (
        /write-barrier|X-Rehearsal-Operation|REHEARSAL_MAILBOX|REHEARSAL_CLOCK|X-Synthetic-Test/.test(
          bytes.toString(),
        )
      )
        throw Error('Rehearsal module in production artifacts.');
    }
    files.push({ path: relative, sha256: sha256(bytes) });
  }
  visit('');
  if (!files.length || (entry && !files.some((file) => file.path === entry)))
    throw Error('Incomplete release artifact set.');
  files.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  const lines = files.map((file) => file.path + '\t' + file.sha256 + '\n').join('');
  return {
    ...(entry && { entry }),
    files,
    sha256: sha256((entry ? 'entry\t' + entry + '\n' : '') + lines),
  };
}

export function releaseManifests(archive: string) {
  return {
    api: manifest(join(archive, 'api'), 'index.js'),
    web: manifest(join(archive, 'web'), 'worker.js'),
    assets: manifest(join(archive, 'assets')),
  };
}

export function qualifiedArchive(values: Record<string, string | undefined>) {
  const root = values.RELEASE_ARCHIVE,
    proof = values.RELEASE_QUALIFICATION;
  if (!root || !proof) throw Error('Missing release archive or qualification evidence.');
  const archive = resolve(root);
  const manifests = releaseManifests(archive);
  const { t074, t071 } = JSON.parse(readFileSync(proof, 'utf8'));
  for (const record of [t074, t071]) {
    if (
      record?.status !== 'passed' ||
      ![record.candidateId, record.apiVersion, record.webVersion].every(
        (value) => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value),
      ) ||
      record.api !== manifests.api.sha256 ||
      record.web !== manifests.web.sha256 ||
      record.assets !== manifests.assets.sha256
    )
      throw Error('Release artifacts do not match qualified candidate evidence.');
  }
  if (
    t074.target !== 'private-candidate' ||
    t074.finalMode !== 'off' ||
    !Number.isFinite(Date.parse(t074.checkedAt)) ||
    new Date(t074.checkedAt).toISOString() !== t074.checkedAt ||
    t074.candidateId !== t071.candidateId
  )
    throw Error('Missing candidate-matched final sharing-off observation.');
  const sender = values.RELEASE_SENDER_PROFILE,
    destination = values.RELEASE_DESTINATION_PROFILE;
  if (
    t071.trial !== 'T071' ||
    t071.target !== 'live-mail-trial' ||
    typeof t071.runId !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(t071.runId) ||
    t071.startMode !== 'off' ||
    t071.endMode !== 'off' ||
    !Number.isSafeInteger(t071.started) ||
    t071.started < 10 ||
    t071.receivedWithinFiveMinutes !== t071.started ||
    !hasInquiryReceipts(t071) ||
    !sender ||
    !destination ||
    !/^[a-f0-9]{64}$/.test(sender) ||
    !/^[a-f0-9]{64}$/.test(destination) ||
    sender !== t071.senderProfileId ||
    destination !== t071.destinationProfileId
  )
    throw Error('Missing matching inquiry trial and delivery settings.');
  preflightDescriptions(archive, manifests.assets.files, values);
  return archive;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.argv[2]) throw Error('Supply the packaged candidate directory.');
  console.log(JSON.stringify(releaseManifests(resolve(process.argv[2])), null, 2));
}
