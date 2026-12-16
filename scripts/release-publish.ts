import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { z } from '../packages/shared/src/validation';
import { trialStore } from './live-mail-trial-store';
import { predecessorGate } from './prepare-release';
import { captureInstallation } from './release-capture';
import { withReleaseControl } from './release-control';
import { predecessorInputs } from './release-install';
import { installedPair, type Installation } from './release-installation';
import { releaseIntent, releaseSchedules } from './release-owner';
import { publishPredecessor } from './release-publication';

type Settings = Record<string, string | undefined>;
type Control = Parameters<typeof publishPredecessor>[3]['control'];
type Gateway = { API: Fetcher; WEB: Fetcher; RECOVERY: R2Bucket };

// A qualified API has no installation step. Reserve through the permanent
// coordinator before the inactive upload. Never issue a second upload on retry.
export async function allocateWeb(
  input: Omit<Installation, 'boundary'>,
  ports: {
    control: Control;
    inspect: () => Promise<unknown>;
    upload: (tag: string) => Promise<string>;
    lookup: (tag: string) => Promise<string>;
  },
) {
  const { target, releaseId, starting, pair } = input;
  const plan = releaseIntent.parse({
    target,
    releaseId,
    starting,
    operation: 'publish-bounded-001',
    schema: '0003',
    intended: { ...starting, ...pair, sharingMode: 'off' },
  });
  const scope = createHash('sha256')
    .update(JSON.stringify([input.package, input.tooling, input.bindings]))
    .digest('hex');
  const ticket = z.strictObject({
    releaseId: z.literal(releaseId),
    tag: z.string().regex(/^[a-f0-9]{32}$/),
    upload: z.boolean(),
    webVersion: z.uuid().optional(),
  });
  async function request(action: string, fields: object = {}) {
    const reply = await ports.control('release/predecessor', {
      releaseId,
      plan,
      scope,
      observedWebVersion: observed,
      action,
      ...fields,
    });
    if (reply.status !== 200) throw Error('Predecessor allocation refused');
    return ticket.parse(await reply.json());
  }
  async function inspect() {
    const current = z
      .object({
        apiVersion: z.literal(starting.apiVersion),
        webVersion: z.uuid(),
        schema: z.literal('0003'),
        crons: z.array(z.string()),
      })
      .parse(await ports.inspect());
    if (!isDeepStrictEqual([...current.crons].sort(), [...releaseSchedules].sort()))
      throw Error('Unverified cron configuration');
    return current.webVersion;
  }
  const observed = await inspect();
  const reserved = await request('reserve');
  let webVersion = reserved.webVersion;
  if (!webVersion) {
    if (observed !== starting.webVersion || (await inspect()) !== starting.webVersion)
      throw Error('Starting web deployment changed');
    const { tag } = reserved;
    webVersion = z.uuid().parse(await (reserved.upload ? ports.upload : ports.lookup)(tag));
    if (Object.values(starting).includes(webVersion)) throw Error('Expected inactive web version');
    const bound = await request('bind', { tag, webVersion });
    if (bound.upload || bound.tag !== tag || bound.webVersion !== webVersion)
      throw Error('Web upload unconfirmed');
  } else if (reserved.upload || ![starting.webVersion, webVersion].includes(observed))
    throw Error('Mismatched web reservation');
  return { ...plan, intended: { ...plan.intended, webVersion } };
}

export async function runPublication(values: Settings) {
  if (
    values.SERVICE !== 'web' ||
    values.RELEASE_PUBLISH !== 'true' ||
    values.RELEASE_INSTALL === 'true' ||
    values.RELEASE_OPERATION !== 'publish-bounded-001' ||
    values.SESSION_SHARING_ENABLED !== 'false'
  )
    throw Error('Expected a protected bounded publication');
  const gate = predecessorGate(values);
  const { input, boundary, scope, bucket, provider, ingress, uploadChecked } =
    predecessorInputs(values);
  const home = readFileSync(resolve(values.RELEASE_ARCHIVE!, 'assets/index.html'));
  if (!home.length || !isDeepStrictEqual(input.pair, gate.pair) || gate.firstInstall !== !!boundary)
    throw Error('Predecessor qualification changed');
  await ingress.verifyRoutes();
  const configPath = resolve('.wrangler/publication-gateway.jsonc');
  writeFileSync(
    configPath,
    JSON.stringify({
      name: 'radiant-publication-gateway',
      compatibility_date: '2026-11-13',
      workers_dev: false,
      preview_urls: false,
      observability: { enabled: false },
      services: [
        { binding: 'API', service: input.target, remote: true },
        { binding: 'WEB', service: values.WEB_WORKER_NAME, remote: true },
      ],
      r2_buckets: [{ binding: 'RECOVERY', bucket_name: bucket, remote: true }],
    }),
    { mode: 0o600 },
  );
  const { getPlatformProxy } = await import('wrangler');
  const gateway = await getPlatformProxy<Gateway>({
    configPath,
    remoteBindings: true,
    persist: false,
    envFiles: [],
  });
  try {
    const { RECOVERY, WEB, API } = gateway.env;
    const store = trialStore(RECOVERY);
    const key = 'releases/' + input.target + '/' + input.releaseId + '/publication.json';
    const result = await withReleaseControl(scope, async (control) => {
      const plan = boundary
        ? await installedPair({ ...input, boundary }, store)
        : await allocateWeb(input, {
            control,
            inspect: provider.inspect,
            upload: (tag) => uploadChecked('web', tag),
            lookup: (tag) => provider.lookup('web', tag),
          });
      return publishPredecessor(gate, plan, home, {
        ...ingress,
        ...provider,
        control,
        capture: (intent, pause) => captureInstallation(intent, pause, control, values),
        privateRead: (request) => {
          const origin = new URL(request.url).origin;
          if (origin === gate.target.webOrigin) return WEB.fetch(request);
          if (origin === gate.target.apiOrigin) return API.fetch(request);
          throw Error('Unexpected private probe origin');
        },
        externalRead: (request) => fetch(request),
      });
    });
    const proof = {
      ...result,
      target: input.target,
      starting: input.starting,
      bindings: input.bindings,
      package: input.package,
      tooling: input.tooling,
      webOrigin: gate.target.webOrigin,
      apiOrigin: gate.target.apiOrigin,
    };
    await RECOVERY.put(key, JSON.stringify(proof), {
      onlyIf: new Headers({ 'If-None-Match': '*' }),
    });
    const confirmed = await RECOVERY.get(key);
    if (!confirmed || !isDeepStrictEqual(await confirmed.json(), proof))
      throw Error('Publication receipt mismatch');
    return proof;
  } finally {
    await gateway.dispose();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const result = await runPublication(process.env);
    console.log(JSON.stringify(result));
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(
        process.env.GITHUB_STEP_SUMMARY,
        'Verified bounded 001 on both public hosts at ' +
          result.soleFrom +
          ' UTC. API ' +
          result.apiVersion +
          ', web ' +
          result.webVersion +
          '.\n',
      );
  } catch {
    console.error(
      'Bounded publication incomplete. Reconcile the same protected release and verify traffic before continuing.',
    );
    process.exitCode = 1;
  }
}
