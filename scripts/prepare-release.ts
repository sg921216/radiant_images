import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { resolve } from 'node:path';
import { workerFirstPaths } from '../apps/web/app/lib/marketingPaths';
import { boundedReleaseGate, releaseGate, checkProductionStart } from './release-gate';
import {
  archivedModules,
  qualifiedArchive,
  qualifyCandidate,
  releaseManifests,
  verifyDeployedDelivery,
} from './release-artifacts';
import { checkedExposure } from './release-exposure';
import { pathToFileURL } from 'node:url';
import { releaseControlConfig } from './release-control';
import { releaseSchedules } from './release-owner';

export function predecessorGate(values: Record<string, string | undefined>, root = process.cwd()) {
  const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
  const { api, web, assets } = releaseManifests(resolve(values.RELEASE_ARCHIVE!));
  return boundedReleaseGate(
    read('specs/001-radiant-images-website/tasks.md'),
    values,
    read('specs/002-radiant-images-v1-intent/tasks.md'),
    {
      evidence: JSON.parse(read(values.RELEASE_QUALIFICATION!)).predecessor,
      observation: JSON.parse(read(values.RELEASE_TARGET_SNAPSHOT!)),
      digests: { api: api.sha256, web: web.sha256, assets: assets.sha256 },
    },
  );
}

export function prepareRelease(
  command: string | undefined,
  values: Record<string, string | undefined>,
  root = process.cwd(),
) {
  const notes: string[] = [];
  const predecessor = readFileSync(
    resolve(root, 'specs/001-radiant-images-website/tasks.md'),
    'utf8',
  );
  const candidate = readFileSync(
    resolve(root, 'specs/002-radiant-images-v1-intent/tasks.md'),
    'utf8',
  );
  const checkOnly = command === 'check-api' || command === 'check-web';
  const kind = checkOnly ? command!.slice(6) : command;
  if (kind !== 'api' && kind !== 'web' && kind !== 'preflight' && kind !== 'verify-delivery')
    throw new Error('Choose api, web, preflight or verify-delivery');
  const required = (name: string) => {
    const value = values[name];
    if (!value || /synthetic|replace-|\.invalid/i.test(value))
      throw new Error(`Missing approved configuration: ${name}`);
    return value;
  };
  function evidence(name: string) {
    const path = values[name];
    if (!path) throw Error('Missing release input: ' + name);
    return JSON.parse(readFileSync(path, 'utf8'));
  }
  function prepare() {
    if (values.RELEASE_OPERATION === 'publish-bounded-001') {
      if (kind === 'verify-delivery') throw Error('Expected a V1 deployment.');
      const archive = resolve(required('RELEASE_ARCHIVE'));
      const plan = predecessorGate(values, root);
      if (kind === 'api' && !plan.deployApi)
        throw Error('Qualified predecessor requires only a web upload.');
      notes.push(
        plan.firstInstall ? 'First installation required.' : 'Web-only predecessor update.',
      );
      return { archive, sharing: false, bounded: true };
    }
    const sharing = releaseGate(predecessor, values, candidate);
    if ((sharing || values.RELEASE_OPERATION === 'promote') && kind !== 'verify-delivery') {
      const { manifests } = qualifyCandidate(values);
      const { apiOnly, deployed } = checkProductionStart(
        values,
        evidence('RELEASE_TARGET_SNAPSHOT'),
        {
          api: manifests.api.sha256,
          web: manifests.web.sha256,
          assets: manifests.assets.sha256,
        },
      );
      if (values.RELEASE_ROTATION && values.RELEASE_ROTATION !== 'none') {
        const { rotation } = evidence('RELEASE_QUALIFICATION');
        const key = values.RELEASE_SIGNING_KEY;
        const previous = values.RELEASE_RECOVERY_ARCHIVE;
        if (
          !['deploy', 'recover'].includes(values.RELEASE_ROTATION) ||
          deployed.schema !== '0004' ||
          values.RELEASE_OPERATION !== 'promote' ||
          apiOnly ||
          !previous ||
          !key ||
          key.length < 32 ||
          !rotation ||
          rotation.generation === deployed.signingGeneration ||
          createHmac('sha256', key).update('session-sharing:generation').digest('hex') !==
            rotation.generation
        )
          throw Error('Missing or incompatible signing rotation');
        const archived = releaseManifests(previous);
        for (const name of ['api', 'web', 'assets'] as const)
          if (archived[name].sha256 !== deployed[name])
            throw Error('Rotation archive differs from verified deployment');
      }
      if (apiOnly && kind === 'web')
        throw Error('A sharing mode change updates only the API configuration');
    }
    const exposure = checkedExposure(
      readFileSync(resolve(root, 'specs/002-radiant-images-v1-intent/acceptance.md'), 'utf8'),
      values.WEB_ORIGIN!,
      evidence('RELEASE_SERVING_HISTORY'),
    );
    notes.push(exposure.join('\n'));
    if (kind === 'verify-delivery') {
      verifyDeployedDelivery(values, evidence('RELEASE_TARGET_SNAPSHOT'));
      notes.push('Deployed pair and inquiry delivery verified under closure.');
    }
    const archive =
      !checkOnly && (kind === 'api' || kind === 'web')
        ? qualifiedArchive(values)
        : qualifyCandidate(values).archive;
    return { archive, sharing, bounded: false };
  }
  const { archive, sharing, bounded } = prepare();
  if (kind === 'preflight' || kind === 'verify-delivery') return notes.join('\n');
  const base = {
    name: required(kind === 'api' ? 'API_WORKER_NAME' : 'WEB_WORKER_NAME'),
    compatibility_date: '2026-11-13',
    workers_dev: false,
    preview_urls: false,
    ...archivedModules(archive, kind),
    observability: { enabled: false },
  };
  const config =
    kind === 'api'
      ? {
          ...base,
          version_metadata: { binding: 'RELEASE_VERSION' },
          compatibility_flags: ['nodejs_compat'],
          images: { binding: 'IMAGES' },
          durable_objects: {
            bindings: [
              { name: 'JPEG_VALIDATOR', class_name: 'JpegValidator' },
              { name: 'GALLERY_MUTATIONS', class_name: 'GalleryMutations' },
              { name: 'SCHEDULED_OPERATIONS', class_name: 'ScheduledOperations' },
              { name: 'BULK_READS', class_name: 'BulkReads' },
            ],
          },
          migrations: [
            { tag: 'jpeg-validator-v1', new_sqlite_classes: ['JpegValidator'] },
            { tag: 'gallery-mutations-v1', new_sqlite_classes: ['GalleryMutations'] },
            { tag: 'scheduled-operations-v1', new_sqlite_classes: ['ScheduledOperations'] },
            { tag: 'bulk-reads-v1', new_sqlite_classes: ['BulkReads'] },
          ],
          vars: {
            RELEASE_TARGET: required('API_WORKER_NAME'),
            ...(bounded && { RELEASE_START_CLOSED: required('RELEASE_ID') }),
            SESSION_SHARING_ENABLED: String(sharing),
            ...(sharing && {
              VERIFICATION_DELIVERY_DIGEST: required('VERIFICATION_DELIVERY_DIGEST'),
            }),
            WEB_ORIGIN: required('WEB_ORIGIN'),
            API_ORIGIN: required('API_ORIGIN'),
          },
          d1_databases: [
            {
              binding: 'DB',
              database_name: required('D1_DATABASE_NAME'),
              database_id: required('D1_DATABASE_ID'),
              ...(!bounded && { migrations_dir: resolve(root, 'apps/api/src/db/migrations') }),
            },
          ],
          r2_buckets: [
            { binding: 'MEDIA', bucket_name: required('MEDIA_BUCKET') },
            { binding: 'RECOVERY', bucket_name: required('RECOVERY_BUCKET') },
          ],
          triggers: { crons: releaseSchedules },
        }
      : {
          ...base,
          services: [{ binding: 'API', service: required('API_WORKER_NAME') }],
          vars: {
            API_ORIGIN: required('API_ORIGIN'),
            WEB_ORIGIN: required('WEB_ORIGIN'),
            PUBLIC_CONTACT_EMAIL: required('PUBLIC_CONTACT_EMAIL'),
          },
          assets: {
            directory: resolve(archive, 'assets'),
            binding: 'ASSETS',
            html_handling: 'drop-trailing-slash',
            // The predecessor serves static HTML. Its Worker handles only SPA fallbacks.
            run_worker_first: bounded ? ['/admin', '/admin/*', '/q/*'] : workerFirstPaths,
          },
        };
  mkdirSync(resolve(root, '.wrangler'), { recursive: true });
  const prefix = checkOnly ? 'check' : 'release';
  writeFileSync(
    resolve(root, `.wrangler/${prefix}-control.jsonc`),
    JSON.stringify(releaseControlConfig(required('API_WORKER_NAME')), null, 2),
  );
  writeFileSync(
    resolve(root, `.wrangler/${prefix}-${kind}.jsonc`),
    JSON.stringify(config, null, 2),
  );
  notes.push('Release configuration prepared after task and placeholder checks.');
  return notes.join('\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log(prepareRelease(process.argv[2], process.env));
}
