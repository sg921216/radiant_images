import { isIP } from 'node:net';
import { isDeepStrictEqual } from 'node:util';
import { z } from '../packages/shared/src/validation';

const predecessorChecks = ['T076a', 'T076b', 'T076c', 'T076k'] as const;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const version = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const artifacts = z.object({ api: digest, web: digest, assets: digest });
const rehearsal = artifacts.extend({
  tooling: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  status: z.literal('passed'),
});
const starting = z.object({
  schema: z.literal('0003'),
  api: digest,
  apiVersion: version,
  webVersion: version,
  apiOrigin: z.url(),
  webOrigin: z.url(),
  sharingMode: z.literal('off'),
  installation: z.enum(['original', 'qualified']),
  owner: z.null().optional(),
});
const predecessorEvidence = artifacts.extend({
  build: z.literal('bounded-001'),
  schema: z.literal('0003'),
  sharingMode: z.literal('off'),
  migrations: z.tuple([]),
  archivedFeed: z.literal('photo-free'),
  boundedFeed: z.literal('/public/001/bootstrap'),
  deadlineVerified: z.literal(true),
  starting,
  rehearsals: z.record(z.enum(predecessorChecks), rehearsal),
});

export type ReleaseDigests = z.infer<typeof artifacts>;
type Settings = Record<string, string | undefined>;
function publicDomain(hostname: string) {
  const host = hostname.toLowerCase();
  return (
    host.includes('.') &&
    !isIP(host) &&
    !/[[\]:]/.test(host) &&
    !/(^|\.)(localhost|local|invalid|test|example|example\.(com|net|org))$/.test(host)
  );
}
function checkTasks(feature: '001' | '002', source: string, sharing: boolean, bounded = false) {
  const required = Array.from(
    { length: feature === '001' ? 67 : 80 },
    (_, index) => 'T' + String(index + 1).padStart(3, '0'),
  );
  if (feature === '002') {
    for (const [parent, letters] of [
      ['T063', 'abcdefghijk'],
      ['T065', 'abcdefghijk'],
      ['T076', 'abcdefghijkl'],
    ] as const)
      for (const letter of letters) required.push(parent + letter);
  }
  const tasks = new Map<string, boolean>();
  for (const match of source.matchAll(/^[ \t]*- \[([ xX])\][ \t]+(T\d{3}[a-z]?)\b/gm)) {
    const id = match[2]!;
    if (tasks.has(id)) throw new Error(`Release blocked: ${feature} duplicates ${id}.`);
    tasks.set(id, match[1] !== ' ');
  }
  for (const id of required)
    if (!tasks.has(id)) throw new Error(`Release blocked: ${feature} is missing ${id}.`);
  for (const [id, done] of tasks) {
    if (bounded && !predecessorChecks.some((check) => check === id)) continue;
    const optional = feature === '002' && !sharing && (id === 'T072' || id === 'T073');
    if (!done && !optional) throw new Error(`Release blocked: ${feature} ${id} remains open.`);
  }
}

export function releaseGate(predecessor: string, values: Settings, candidate: string) {
  const sharing = values.SESSION_SHARING_ENABLED === 'true';
  if (
    values.RELEASE_OPERATION &&
    values.RELEASE_OPERATION !== 'promote' &&
    !(sharing && values.RELEASE_OPERATION === 'activate-sharing')
  )
    throw Error('Expected V1 promotion or protected activation with sharing on.');
  checkTasks('001', predecessor, sharing);
  checkTasks('002', candidate, sharing);
  checkSettings(values);
  return sharing;
}

const runningPair = artifacts.extend({
  apiOrigin: z.url(),
  webOrigin: z.url(),
  apiVersion: version,
  webVersion: version,
  signingGeneration: digest.optional(),
  schema: z.enum(['0003', '0004']),
  sharingMode: z.enum(['on', 'off']),
});
const productionStart = z.object({
  target: version,
  releaseId: version,
  owner: version.nullable(),
  deployed: runningPair,
  verified: runningPair.extend({
    external: z.literal('passed'),
    target: z.literal('production'),
    rollbackAvailable: z.literal(true),
  }),
});

// Compare the independent deployment read to the last verified production
// record before either upload. A candidate rehearsal cannot establish this.
export function checkProductionStart(
  values: Settings,
  observation: unknown,
  intended: ReleaseDigests,
) {
  const parsed = productionStart.safeParse(observation);
  if (!parsed.success) throw Error('Missing verified production starting state');
  const { target, owner, releaseId, deployed, verified } = parsed.data;
  const activation = values.RELEASE_OPERATION === 'activate-sharing';
  const enabled = values.SESSION_SHARING_ENABLED === 'true';
  const suspension = !enabled && deployed.sharingMode === 'on';
  if (
    releaseId !== values.RELEASE_ID ||
    target !== values.API_WORKER_NAME ||
    (owner !== null && owner !== releaseId) ||
    deployed.webOrigin !== values.WEB_ORIGIN ||
    deployed.apiOrigin !== values.API_ORIGIN ||
    !isDeepStrictEqual(deployed, runningPair.parse(verified)) ||
    (deployed.schema === '0004'
      ? !deployed.signingGeneration
      : enabled || deployed.sharingMode !== 'off') ||
    (enabled && deployed.sharingMode !== (activation ? 'off' : 'on')) ||
    ((activation || suspension) && !isDeepStrictEqual(artifacts.parse(deployed), intended))
  )
    throw Error('Production start does not match the requested sharing transition');
  return { deployed, apiOnly: activation || suspension };
}

// Separate from V1 promotion. Only this operation may proceed before historical
// feed separation and the seven days of sole public service have been verified.
export function boundedReleaseGate(
  predecessor: string,
  values: Settings,
  candidate: string,
  input: { digests: ReleaseDigests; observation: unknown; evidence: unknown },
) {
  if (
    values.RELEASE_OPERATION !== 'publish-bounded-001' ||
    values.SESSION_SHARING_ENABLED === 'true'
  )
    throw Error('Expected a sharing-off predecessor publication.');
  checkTasks('001', predecessor, false);
  checkTasks('002', candidate, false, true);
  checkSettings(values);
  const evidence = predecessorEvidence.safeParse(input.evidence);
  const observed = starting.safeParse(input.observation);
  if (!evidence.success || !observed.success)
    throw Error('Incomplete predecessor evidence or incompatible starting state.');
  const target = observed.data;
  const pair = artifacts.parse(input.digests);
  if (
    !isDeepStrictEqual(target, evidence.data.starting) ||
    target.webOrigin !== values.WEB_ORIGIN ||
    target.apiOrigin !== values.API_ORIGIN ||
    !isDeepStrictEqual(pair, artifacts.parse(evidence.data)) ||
    (target.installation === 'qualified' && target.api !== pair.api)
  )
    throw Error('Predecessor target or archive does not match qualification.');
  for (const id of predecessorChecks) {
    const record = evidence.data.rehearsals[id];
    if (
      record.tooling !== values.RELEASE_TOOLING ||
      !isDeepStrictEqual(artifacts.parse(record), pair)
    )
      throw Error('Predecessor rehearsal mismatch: ' + id);
  }
  const firstInstall = target.installation === 'original';
  return { firstInstall, deployApi: firstInstall, deployWeb: true, pair, target };
}

export function checkSettings(values: Settings) {
  const applicationHosts = new Set<string>();
  for (const name of ['WEB_ORIGIN', 'API_ORIGIN']) {
    const value = values[name] ?? '',
      url = new URL(value);
    const hostname = url.hostname.replace(/\.$/, '');
    if (
      url.protocol !== 'https:' ||
      url.origin !== value ||
      url.username ||
      url.password ||
      !publicDomain(hostname)
    )
      throw new Error('Release requires exact public HTTPS origins.');
    if (hostname === 'radiantimagesct.com')
      throw new Error(
        'The branding site already uses radiantimagesct.com. Supply the bound application hostname.',
      );
    applicationHosts.add(hostname);
  }
  if (applicationHosts.size !== 2)
    throw new Error('Release requires two distinct application hostnames for the web UI and API.');
  const email = values.PUBLIC_CONTACT_EMAIL ?? '',
    siteKey = values.TURNSTILE_SITE_KEY ?? '';
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !publicDomain(email.split('@')[1] ?? '') ||
    /synthetic|replace-/i.test(email)
  )
    throw new Error('Release requires the approved monitored contact address.');
  if (siteKey.length < 10 || /0000000000|synthetic|replace-/i.test(siteKey))
    throw new Error('Release requires the configured public CAPTCHA key.');
}
