import { isDeepStrictEqual } from 'node:util';
import {
  bootstrapSchema,
  v1BootstrapSchema,
  type GalleryImage,
} from '../packages/shared/src/schemas/content';
import { z } from '../packages/shared/src/validation';
import type { boundedReleaseGate } from './release-gate';
import { releaseIntent, releaseSchedules, type ReleaseIntent } from './release-owner';
import { drained } from './release-capture';

const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const stamp = z.iso.datetime({ precision: 3 });
const versions = z.object({
  releaseId: identifier,
  apiVersion: identifier,
  webVersion: identifier,
});
const observation = versions.extend({
  apiOrigin: z.url(),
  webOrigin: z.url(),
  api: z.string(),
  web: z.string(),
  assets: z.string(),
  sharingMode: z.literal('off'),
  schema: z.literal('0003'),
  apiPercent: z.literal(100),
  webPercent: z.literal(100),
  apiBlocked: z.boolean(),
  webBlocked: z.boolean(),
  checkedAt: stamp,
  cache: z.object({
    method: z.enum(['purged', 'expired']),
    verifiedAt: stamp,
    allVariants: z.literal(true),
  }),
  archived: bootstrapSchema,
  bounded: bootstrapSchema,
  approved: z.array(z.string()),
});
const handoff = z.object({
  handoff: z.object({
    releaseId: identifier,
    apiVersion: identifier,
    capture: z.literal('verified'),
    owner: z.literal('coordinator'),
  }),
});

// The browser displays the URLs in the publication, not the IDs in the approval list.
function matchesGallery(
  gallery: Pick<GalleryImage, 'id' | 'urls'>[],
  approved: string[],
  apiOrigin: string,
) {
  return (
    gallery.length === approved.length &&
    gallery.every(
      ({ id, urls }, index) =>
        id === approved[index] &&
        (['full', 'card', 'thumb'] as const).every(
          (variant) => urls[variant] === `${apiOrigin}/images/${id}/${variant}`,
        ),
    )
  );
}

// Run against the tester gateway before opening, then against both ordinary
// public origins. Only the latter observation can start the sole-service clock.
export function verifyBoundedOpening(
  plan: ReturnType<typeof boundedReleaseGate>,
  expected: z.infer<typeof versions>,
  snapshot: unknown,
  stage: 'private' | 'external' = 'private',
) {
  const parsed = observation.safeParse(snapshot);
  if (!parsed.success) throw Error('Incomplete predecessor deployment or publication observation.');
  const actual = parsed.data;
  const blocked = stage === 'private';
  if (
    !isDeepStrictEqual(versions.parse(actual), versions.parse(expected)) ||
    actual.apiOrigin !== plan.target.apiOrigin ||
    actual.webOrigin !== plan.target.webOrigin ||
    actual.api !== plan.pair.api ||
    actual.web !== plan.pair.web ||
    actual.assets !== plan.pair.assets ||
    actual.apiBlocked !== blocked ||
    actual.webBlocked !== blocked ||
    (!plan.firstInstall && actual.apiVersion !== plan.target.apiVersion)
  )
    throw Error('Predecessor version, target or traffic mismatch.');
  if (plan.firstInstall) {
    const result = handoff.safeParse(snapshot);
    if (
      !result.success ||
      result.data.handoff.releaseId !== actual.releaseId ||
      result.data.handoff.apiVersion !== actual.apiVersion
    )
      throw Error('First installation and recovery capture not verified.');
  }
  if (
    Date.parse(actual.checkedAt) > Date.now() ||
    actual.cache.verifiedAt > actual.checkedAt ||
    actual.archived.gallery.length !== 0 ||
    new Set(actual.approved).size !== actual.approved.length ||
    !matchesGallery(actual.bounded.gallery, actual.approved, actual.apiOrigin) ||
    !isDeepStrictEqual({ ...actual.bounded, gallery: [] }, actual.archived)
  )
    throw Error('Unsafe predecessor feed or unverified legacy cache clearance.');
  return {
    ...versions.parse(actual),
    ...plan.pair,
    checkedAt: actual.checkedAt,
    ...(stage === 'external' && { soleFrom: actual.checkedAt }),
  };
}

const phase = z.enum(['claimed', 'block', 'capture', 'deploy-web', 'resume', 'open', 'finished']);
const progress = z.strictObject({
  releaseId: identifier,
  phase,
  pending: z
    .strictObject({
      action: z.enum(['block', 'deploy-web', 'capture', 'resume', 'open']),
      token: identifier,
    })
    .nullable(),
  pauseId: identifier.optional(),
  clearedAt: stamp.optional(),
  soleFrom: stamp.optional(),
});
const live = z.object({
  ...releaseIntent.shape.starting.shape,
  schema: z.literal('0003'),
  crons: z.array(z.string()),
});
const running = z.object({
  state: z.literal('running'),
  pauseId: z.null(),
  captureState: z.literal('idle'),
  writes: z.object({ state: z.literal('open') }),
});
type Read = (request: Request) => Promise<Response>;

export async function readV1Site(
  read: Read,
  apiOrigin: string,
  webOrigin: string,
  approved: string[],
) {
  async function get(url: string, type: string) {
    const response = await read(
      new Request(url, {
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      }),
    );
    if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0] !== type)
      throw Error('Unexpected V1 response');
    return response;
  }
  async function feed(path: string) {
    const response = await get(apiOrigin + '/public/' + path + 'bootstrap', 'application/json');
    if (response.headers.get('cache-control') !== 'public, max-age=0, s-maxage=20, must-revalidate')
      throw Error('Unexpected V1 feed lifetime');
    return response.json();
  }
  const archived = bootstrapSchema.parse(await feed(''));
  const bounded = bootstrapSchema.parse(await feed('001/'));
  const current = v1BootstrapSchema.parse(await feed('v1/'));
  const home = await get(webOrigin + '/', 'text/html');
  const html = await home.text();
  const embedded = html.match(
    /<script id="studio-publication" type="application\/json">([\s\S]*?)<\/script>/,
  )?.[1];
  if (
    !embedded ||
    !html.includes('<link rel="canonical" href="' + webOrigin + '/"/>') ||
    !html.includes('</main>') ||
    home.headers.get('cache-control') !== 'no-store' ||
    !isDeepStrictEqual(v1BootstrapSchema.parse(JSON.parse(embedded)), current) ||
    archived.gallery.length ||
    new Set(approved).size !== approved.length ||
    !isDeepStrictEqual(archived, { ...bounded, gallery: [] }) ||
    !isDeepStrictEqual(archived.pricing, current.pricing) ||
    (current.home.heroImageId !== null && !approved.includes(current.home.heroImageId)) ||
    !matchesGallery(bounded.gallery, approved, apiOrigin) ||
    !matchesGallery(current.gallery, approved, apiOrigin)
  )
    throw Error('Unverified V1 publication');
}
// Only isolated recovery rehearsals supply this check. It runs while the
// release still owns the open pair, inside the normal reclosure path.
export type RestoredImagesCheck = (opening: {
  target: string;
  releaseId: string;
  apiOrigin: string;
  pauseId: string;
  apiVersion: string;
  webVersion: string;
}) => Promise<void>;

type Ports = {
  control: (route: string, body?: object) => Promise<Response>;
  inspect: () => Promise<unknown>;
  capture: (plan: ReleaseIntent, pauseId: string) => Promise<void>;
  deployWeb: (version: string) => Promise<void>;
  verifyBlock: () => Promise<void>;
  block: () => Promise<void>;
  purgeBootstrap: () => Promise<void>;
  verifyOpen: () => Promise<void>;
  open: () => Promise<void>;
  approved: () => Promise<string[]>;
  privateRead: Read;
  externalRead: Read;
  verifyRestoredImages?: RestoredImagesCheck;
};

export async function readPredecessorSite(
  read: Read,
  apiOrigin: string,
  webOrigin: string,
  home: Uint8Array,
) {
  const get = async (url: string, type: string) => {
    const response = await read(
      new Request(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) }),
    );
    if (response.status !== 200 || response.headers.get('content-type')?.split(';')[0] !== type)
      throw Error('Unexpected predecessor response');
    return response;
  };
  const feed = async (path: string) => {
    const response = await get(apiOrigin + path, 'application/json');
    if (response.headers.get('cache-control') !== 'public, max-age=0, s-maxage=20, must-revalidate')
      throw Error('Unverified feed lifetime');
    return response.json();
  };
  const page = await get(webOrigin + '/', 'text/html');
  const bytes = new Uint8Array(await page.arrayBuffer());
  if (!home.length || bytes.length !== home.length || !bytes.every((b, i) => b === home[i]))
    throw Error('Deployed Home differs from the approved asset');
  const [archived, bounded] = await Promise.all([
    feed('/public/bootstrap'),
    feed('/public/001/bootstrap'),
  ]);
  return { archived, bounded };
}

// Every provider mutation has a durable intent. On restart reconcile by
// observing that exact effect, without replaying a deployment or edge change.
export async function publishPredecessor(
  gate: ReturnType<typeof boundedReleaseGate>,
  input: ReleaseIntent,
  home: Uint8Array,
  ports: Ports,
) {
  const plan = releaseIntent.parse(input);
  const { releaseId, intended, starting } = plan;
  const { apiVersion, webVersion } = intended;
  const { apiOrigin, webOrigin } = gate.target;
  const pair = { releaseId, apiVersion, webVersion };
  if (
    plan.operation !== 'publish-bounded-001' ||
    plan.schema !== '0003' ||
    intended.sharingMode !== 'off' ||
    starting.apiVersion !== gate.target.apiVersion ||
    starting.webVersion !== gate.target.webVersion ||
    (gate.firstInstall ? apiVersion === starting.apiVersion : apiVersion !== starting.apiVersion) ||
    webVersion === starting.webVersion ||
    !home.length ||
    !isDeepStrictEqual(gate.pair, { api: intended.api, web: intended.web, assets: intended.assets })
  )
    throw Error('Unqualified predecessor plan');
  async function read(route: string, body?: object) {
    const res = await ports.control(route, body);
    if (res.status !== 200) throw Error('Private release check failed: ' + route);
    return res.json();
  }
  async function command(action: string, fields: object = {}) {
    const state = progress.parse(
      await read('release/predecessor', { releaseId, plan, action, ...fields }),
    );
    if (state.releaseId !== releaseId) throw Error('Unexpected release owner');
    return state;
  }
  async function inspect(expected?: string) {
    const actual = live.parse(await ports.inspect());
    const mode = z.object({ apiVersion: z.literal(apiVersion), sharingMode: z.literal('off') });
    mode.parse(await read('release/mode'));
    if (
      actual.apiVersion !== apiVersion ||
      (expected && actual.webVersion !== expected) ||
      ![starting.webVersion, webVersion].includes(actual.webVersion) ||
      !isDeepStrictEqual([...actual.crons].sort(), [...releaseSchedules].sort())
    )
      throw Error('Serving deployment changed');
    return actual.webVersion;
  }
  let point = await command('status');
  type Effect = Exclude<NonNullable<typeof point.pending>['action'], 'capture'>;
  async function begin(effect: Effect, fields: object = {}) {
    if (!point.pending) point = await command('begin', { effect, ...fields });
    if (point.pending?.action !== effect) throw Error('Different provider action pending');
  }
  async function complete(effect: Effect) {
    if (point.pending?.action !== effect) throw Error('No matching provider intent');
    point = await command('complete', { effect, token: point.pending.token });
    if (point.phase !== effect || point.pending) throw Error('Unconfirmed provider outcome');
  }
  async function block() {
    const interrupted = !!point.pending;
    await begin('block');
    if (!interrupted) await ports.block();
    await ports.verifyBlock();
    await complete('block');
  }
  async function pause() {
    await ports.verifyBlock();
    return drained.parse(await read('schedules/pause', { releaseId })).pauseId;
  }
  async function observe(stage: 'private' | 'external', clearedAt: string) {
    const blocked = stage === 'private';
    const edge = blocked ? ports.verifyBlock : ports.verifyOpen;
    await edge();
    await inspect(webVersion);
    running.parse(await read('schedules/status'));
    const feeds = await readPredecessorSite(
      blocked ? ports.privateRead : ports.externalRead,
      apiOrigin,
      webOrigin,
      home,
    );
    const approved = await ports.approved();
    if (!blocked)
      await ports.verifyRestoredImages?.({
        ...pair,
        apiOrigin,
        target: plan.target,
        pauseId: identifier.parse(point.pauseId),
      });
    await inspect(webVersion);
    await edge();
    return verifyBoundedOpening(
      gate,
      pair,
      {
        ...pair,
        ...gate.pair,
        apiOrigin,
        webOrigin,
        apiPercent: 100,
        webPercent: 100,
        schema: '0003',
        sharingMode: 'off',
        apiBlocked: blocked,
        webBlocked: blocked,
        checkedAt: new Date().toISOString(),
        handoff: { releaseId, apiVersion, capture: 'verified', owner: 'coordinator' },
        cache: { method: 'purged', allVariants: true, verifiedAt: clearedAt },
        ...feeds,
        approved,
      },
      stage,
    );
  }
  if (point.phase === 'claimed' || point.pending?.action === 'block') {
    await inspect(point.phase === 'claimed' ? starting.webVersion : webVersion);
    await block();
  }
  if (point.phase === 'block') {
    await inspect();
    await ports.capture(plan, await pause());
    point = await command('status');
  }
  if (point.phase === 'capture') {
    await ports.verifyBlock();
    const current = await inspect();
    const interrupted = !!point.pending;
    await begin('deploy-web');
    if (!interrupted && current !== webVersion) {
      await ports.verifyBlock();
      await inspect(starting.webVersion);
      await ports.deployWeb(webVersion);
    }
    await inspect(webVersion);
    await ports.verifyBlock();
    await complete('deploy-web');
  }
  if (point.phase === 'deploy-web') {
    await ports.verifyBlock();
    await inspect(webVersion);
    const pauseId = identifier.parse(point.pauseId);
    const status = await read('schedules/status');
    const resumed = running.safeParse(status).success;
    if (resumed && point.pending?.action !== 'resume') throw Error('Unexpected admission');
    if (!resumed)
      drained
        .extend({ pauseId: z.literal(pauseId), captureState: z.literal('finished') })
        .parse(status);
    await begin('resume', { pauseId });
    if (!resumed) running.parse(await read('schedules/resume', { releaseId, pauseId }));
    running.parse(await read('schedules/status'));
    await ports.verifyBlock();
    await inspect(webVersion);
    await complete('resume');
  }
  if (point.phase === 'resume') {
    if (!point.pending) {
      let clearedAt: string;
      try {
        await ports.verifyBlock();
        await ports.purgeBootstrap();
        clearedAt = new Date().toISOString();
        await observe('private', clearedAt);
      } catch (error) {
        await block();
        await pause();
        throw error;
      }
      await begin('open', { clearedAt });
      await ports.open();
    }
    try {
      await ports.verifyOpen();
    } catch (error) {
      // Never repeat an uncertain opening. Keep the original intent unless
      // the edge rule and external requests confirm denial on both hosts.
      await ports.verifyBlock();
      point = await command('reclosed', {
        token: point.pending?.token,
        apiBlocked: true,
        webBlocked: true,
      });
      if (point.phase !== 'block' || point.pending)
        throw Error('Unconfirmed predecessor closure', { cause: error });
      await pause();
      throw error;
    }
    await complete('open');
  }
  if (point.phase === 'open') {
    try {
      await observe('external', stamp.parse(point.clearedAt));
    } catch (error) {
      await block();
      await pause();
      throw error;
    }
    point = await command('finish', { result: { api: true, web: true, apiVersion, webVersion } });
  }
  if (point.phase !== 'finished' || point.pending || !point.soleFrom || !point.clearedAt)
    throw Error('Unverified predecessor opening');
  return { ...pair, ...gate.pair, clearedAt: point.clearedAt, soleFrom: point.soleFrom };
}
