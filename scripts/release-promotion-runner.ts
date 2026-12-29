import { z } from '../packages/shared/src/validation';
import { drained } from './release-capture';
import { releaseSchedules, type Promotion, type ReleaseIntent } from './release-owner';
import { sharingProof } from './release-probe';
import type { RestoredImagesCheck } from './release-publication';

type Worker = 'api' | 'web';
type Pair = ReleaseIntent['intended'];
type Schema = Promotion['schema'];
type Ports = {
  apiOrigin: string;
  control(route: string, body?: object): Promise<Response>;
  inspect(schema: Schema): Promise<unknown>;
  preflight(): Promise<void>;
  block(): Promise<void>;
  verifyBlock(): Promise<void>;
  verifyOpen(): Promise<void>;
  open(): Promise<void>;
  upload(service: Worker, tag: string): Promise<string>;
  lookup(service: Worker, tag: string): Promise<string>;
  deploy(version: string): Promise<void>;
  deployWeb(version: string): Promise<void>;
  capture(plan: ReleaseIntent, pauseId: string): Promise<void>;
  descriptions(pair: Pair, pauseId: string): Promise<unknown>;
  bookmark(): Promise<string>;
  migrate(): Promise<void>;
  checkSite(stage: 'private' | 'external'): Promise<void>;
  verifyRestoredImages?: RestoredImagesCheck;
  probe(pair: Pair): Promise<unknown>;
  delivery(pair: Pair, openingId: string): Promise<unknown>;
};
const ticket = z.object({ tag: z.string().regex(/^[a-f0-9]{32}$/), version: z.uuid().optional() });
const effect = z.enum([
  'block',
  'deploy-api',
  'deploy-web',
  'recover-web',
  'rollback',
  'resume',
  'open',
  'migrate',
]);
type Effect = z.infer<typeof effect>;
const progress = z.object({
  phase: z.enum(['claimed', 'capture', 'finished', ...effect.options]),
  pending: z.object({ action: z.enum(['capture', ...effect.options]), token: z.uuid() }).nullable(),
  pauseId: z.uuid().optional(),
  admitted: z.boolean(),
  recovered: z.boolean(),
  opening: z
    .object({
      openingId: z.uuid(),
      state: z.enum(['requested', 'draining', 'held', 'confirmed', 'released']),
    })
    .optional(),
  uploads: z.object({
    api: ticket.optional(),
    web: ticket.optional(),
    recovery: ticket.optional(),
  }),
});
const running = z.object({
  state: z.literal('running'),
  pauseId: z.null(),
  writes: z.object({ state: z.literal('open') }),
});

// The coordinator issues each provider intent once. A restarted runner reads
// back the exact result under that token before it may advance the release.
export async function promoteDeployment(
  input: Promotion,
  choice: 'deploy' | 'recover' | 'repair',
  p: Ports,
) {
  const { plan, prior, releaseId } = input;
  const modeOnly = prior.sharingMode !== plan.intended.sharingMode;
  const recover = choice === 'recover';
  const repair = choice === 'repair';
  if (repair && input.schema !== '0003') throw Error('Expected a first V1 cutover');
  async function read(route: string, body?: object) {
    const res = await p.control(route, body);
    if (res.status !== 200)
      throw Error('Private release request refused: ' + route + ' (' + res.status + ')');
    return res.json();
  }
  async function send(action: string, fields: object = {}) {
    const response = await read('release/promotion', { ...input, action, ...fields });
    z.object({ releaseId: z.literal(releaseId) }).parse(response);
    return response;
  }
  const command = async (action: string, fields: object = {}) =>
    progress.parse(await send(action, fields));
  const versions = async (pair: Pair, schema: Schema = '0004') => {
    const active = z
      .object({
        apiVersion: z.literal(pair.apiVersion),
        webVersion: z.literal(pair.webVersion),
        schema: z.literal(schema),
        crons: z.array(z.string()).length(releaseSchedules.length),
      })
      .parse(await p.inspect(schema));
    if (!releaseSchedules.every((c) => active.crons.includes(c))) throw Error('Schedule mismatch');
  };
  const verify = async (pair: Pair, schema: Schema = '0004') => {
    await versions(pair, schema);
    z.object({
      apiVersion: z.literal(pair.apiVersion),
      sharingMode: z.literal(pair.sharingMode),
    }).parse(await read('release/mode'));
  };
  // A fresh claim is the only way to enter this path. Status on an absent
  // or unrelated claim cannot authorize a provider mutation.
  const current = await p.control('release/promotion', { ...input, action: 'status' });
  let state;
  if (current.status === 409 && choice === 'deploy') {
    await verify(prior, input.schema);
    await p.preflight();
    state = await command('claim');
  } else {
    if (current.status !== 200) throw Error('No matching promotion to continue');
    state = progress.extend({ releaseId: z.literal(releaseId) }).parse(await current.json());
  }
  let point: z.infer<typeof progress> = state;
  if (point.phase === 'finished') return { releaseId, phase: point.phase };
  if (
    recover &&
    (input.schema !== '0004' ||
      (!point.admitted &&
        point.pending?.action !== 'deploy-api' &&
        !['deploy-api', 'deploy-web', 'recover-web', 'rollback'].includes(point.phase)))
  )
    throw Error('No compatible deployment to recover');
  if (
    choice === 'deploy' &&
    (point.uploads.recovery ||
      point.recovered ||
      point.phase === 'recover-web' ||
      point.pending?.action === 'rollback')
  )
    throw Error('Continue recovery under the original owner');
  if (repair && (!point.admitted || (!point.recovered && point.phase !== 'capture')))
    throw Error('Repair requires fresh capture after V1 admission');
  async function stage(service: Worker | 'recovery') {
    const worker = service === 'recovery' ? 'api' : service;
    const reserved = ticket
      .extend({ upload: z.boolean() })
      .parse(await send('reserve', { service }));
    const { tag } = reserved;
    const version = z
      .uuid()
      .parse(
        reserved.version ??
          (reserved.upload ? await p.upload(worker, tag) : await p.lookup(worker, tag)),
      );
    if ((await p.lookup(worker, tag)) !== version) throw Error('Unverified upload');
    if (!reserved.version) {
      const bound = ticket.parse(await send('bind', { service, tag, version }));
      if (bound.version !== version || bound.tag !== tag) throw Error('Unverified reservation');
    }
  }
  if (point.phase === 'claimed' && !point.pending) {
    if (current.status === 200) await p.preflight();
    for (const service of (modeOnly ? ['api'] : ['api', 'web']) as Worker[]) {
      await verify(prior, input.schema);
      await stage(service);
    }
    point = await command('status');
    await p.preflight();
  }
  const intended = {
    ...plan.intended,
    apiVersion: z.uuid().parse(point.uploads.api?.version),
    webVersion: modeOnly ? prior.webVersion : z.uuid().parse(point.uploads.web?.version),
  };
  const bound = { ...plan, intended };
  const intermediate = { ...intended, webVersion: prior.webVersion };
  async function begin(name: Effect, fields: object = {}) {
    if (!point.pending) point = await command('begin', { effect: name, ...fields });
    if (point.pending?.action !== name) throw Error('Different release action pending');
  }
  async function complete(name: Effect) {
    if (point.pending?.action !== name) throw Error('Missing provider intent');
    point = await command('complete', { effect: name, token: point.pending.token });
    if (point.phase !== name || point.pending) throw Error('Unconfirmed provider operation');
  }
  async function transition(
    name: Effect,
    change: () => Promise<void>,
    after: () => Promise<void>,
    fields: object = {},
  ) {
    const interrupted = !!point.pending;
    await begin(name, fields);
    if (!interrupted) await change();
    await p.verifyBlock();
    await after();
    await complete(name);
  }
  async function releaseHold(external: object) {
    if (!point.opening || point.opening.state === 'released') return;
    const { openingId } = point.opening;
    point = await command('confirm', { openingId, external });
    z.object({ releaseId: z.literal(releaseId), openingId: z.literal(openingId) }).parse(
      await read('release/settings/release', { releaseId, openingId }),
    );
    point = await command('status');
  }
  async function protectLatest() {
    if (point.phase !== 'block') await transition('block', p.block, async () => {});
    await p.verifyBlock();
    await releaseHold({ target: plan.target, apiBlocked: true, webBlocked: true });
    const paused = drained.parse(await read('schedules/pause', { releaseId }));
    await p.capture(bound, paused.pauseId);
    point = await command('status');
    if (point.phase !== 'capture' || point.pauseId !== paused.pauseId)
      throw Error('Unverified recovery capture');
  }
  if (point.phase === 'claimed') {
    await verify(prior, input.schema);
    await transition('block', p.block, () => verify(prior, input.schema));
  }
  if (point.phase === 'block' || point.pending?.action === 'block') await protectLatest();
  const pauseId = z.uuid().parse(point.pauseId);
  const closed = async () => {
    await p.verifyBlock();
    drained
      .extend({ pauseId: z.literal(pauseId), captureState: z.literal('finished') })
      .parse(await read('schedules/status'));
  };
  // Once the first V1 release has admitted writes we cannot deploy 001.
  // Recheck the same serving pair against its new capture after a correction.
  const recheck =
    point.phase === 'capture' && point.admitted && (input.schema === '0003' || point.recovered);
  if (point.phase === 'capture' && point.admitted && !recover && !recheck)
    throw Error('Post-admission failure requires recovery');
  if (point.phase === 'capture' && input.schema === '0003' && !recheck) {
    await closed();
    if (!point.pending) await verify(prior, '0003');
    await transition(
      'migrate',
      p.migrate,
      () => verify(prior),
      point.pending ? {} : { bookmark: await p.bookmark() },
    );
  }
  if (!recover && !recheck && (point.phase === 'capture' || point.phase === 'migrate')) {
    await closed();
    if (!point.pending) await verify(prior);
    await p.descriptions(intended, pauseId);
    await transition(
      'deploy-api',
      () => p.deploy(intended.apiVersion),
      () => verify(intermediate),
    );
  }
  if (!recover && !modeOnly && point.phase === 'deploy-api') {
    await closed();
    if (!point.pending) await verify(intermediate);
    await transition(
      'deploy-web',
      () => p.deployWeb(intended.webVersion),
      () => verify(intended),
    );
  }
  if (recover && !point.recovered) {
    if (point.pending?.action === 'deploy-api') {
      await closed();
      await versions(intermediate);
      point = await command('reject-api', { token: point.pending.token });
    }
    if (!modeOnly && (point.phase === 'capture' || point.phase === 'deploy-web')) {
      await closed();
      if (!point.pending) await verify(intended);
      await transition(
        'recover-web',
        () => p.deployWeb(prior.webVersion),
        () => verify(intermediate),
      );
    }
    if (['capture', 'recover-web', 'deploy-api'].includes(point.phase)) {
      await closed();
      if (!point.pending) await versions(intermediate);
      await transition(
        'rollback',
        () => p.deploy(prior.apiVersion),
        () => verify(prior),
      );
    }
    if (!point.recovered) throw Error('Unverified recovery deployment');
  }
  // During initial cutover there is no earlier compatible V1 API. Restage
  // only the qualified API under a separate tag and the approved generation.
  if (repair && !point.recovered) {
    await closed();
    if (!point.pending) {
      await verify(intended);
      await stage('recovery');
      point = await command('status');
      await closed();
      await verify(intended);
    }
    const version = z.uuid().parse(point.uploads.recovery?.version);
    await transition(
      'rollback',
      () => p.deploy(version),
      () => verify({ ...intended, apiVersion: version }),
    );
    if (!point.recovered) throw Error('Unverified repair deployment');
  }
  const pair = recover
    ? prior
    : repair
      ? { ...intended, apiVersion: z.uuid().parse(point.uploads.recovery?.version) }
      : intended;
  if (
    point.phase === (recover || repair ? 'rollback' : modeOnly ? 'deploy-api' : 'deploy-web') ||
    recheck
  ) {
    await p.verifyBlock();
    await verify(pair);
    const status = await read('schedules/status');
    const resumed = running.safeParse(status).success;
    if (resumed && point.pending?.action !== 'resume') throw Error('Unexpected admission');
    if (!resumed) await closed();
    const defaults = point.pending ? undefined : await p.descriptions(pair, pauseId);
    await begin('resume', { pauseId, defaults });
    if (!resumed) running.parse(await read('schedules/resume', { releaseId, pauseId }));
    running.parse(await read('schedules/status'));
    await p.verifyBlock();
    await verify(pair);
    await complete('resume');
  }
  const result = { apiVersion: pair.apiVersion, webVersion: pair.webVersion, api: true, web: true };
  if (point.phase === 'resume') {
    if (!point.pending) {
      let proof, delivery, openingId;
      try {
        await p.verifyBlock();
        await verify(pair);
        running.parse(await read('schedules/status'));
        await p.checkSite('private');
        const measured = sharingProof.parse(await p.probe(pair));
        if (measured.sharingMode !== pair.sharingMode) throw Error('Wrong private probe');
        proof = {
          ...pair,
          ...measured,
          releaseId,
          target: plan.target,
          pauseId,
          signingGeneration: plan.signingGeneration,
          checkedAt: new Date().toISOString(),
          apiBlocked: true,
          webBlocked: true,
        };
        point = await command('opening');
        openingId = z.uuid().parse(point.opening?.openingId);
        const held = await p.control('release/settings/hold', { releaseId, openingId });
        if (held.status === 202) throw new Draining();
        if (held.status !== 200) throw Error('Settings hold not confirmed');
        z.object({ releaseId: z.literal(releaseId), openingId: z.literal(openingId) }).parse(
          await held.json(),
        );
        await p.verifyBlock();
        delivery = await p.delivery(pair, openingId);
        await verify(pair);
        await p.verifyBlock();
      } catch (error) {
        if (!(error instanceof Draining)) await protectLatest();
        throw error;
      }
      await begin('open', { openingId, probe: proof, delivery });
      await p.open();
    }
    try {
      await p.verifyOpen();
    } catch (error) {
      // Keep the hold and the opening intent on an indeterminate edge read.
      // Resolve it as blocked only after two independent external denials.
      await p.verifyBlock();
      point = await command('reclosed', {
        openingId: point.opening?.openingId,
        token: point.pending?.token,
        apiBlocked: true,
        webBlocked: true,
      });
      await protectLatest();
      throw error;
    }
    await complete('open');
  }
  if (point.phase === 'open') {
    try {
      await p.verifyOpen();
      await verify(pair);
      await p.checkSite('external');
      await p.verifyRestoredImages?.({
        target: plan.target,
        apiOrigin: p.apiOrigin,
        releaseId,
        pauseId,
        apiVersion: pair.apiVersion,
        webVersion: pair.webVersion,
      });
      await verify(pair);
      running.parse(await read('schedules/status'));
      await p.verifyOpen();
    } catch (error) {
      await protectLatest();
      throw error;
    }
    await releaseHold(result);
    point = await command('finish', { result });
  }
  if (point.phase !== 'finished' || point.pending) throw Error('Deployment incomplete');
  return { releaseId, phase: point.phase, ...pair };
}

class Draining extends Error {
  constructor() {
    super('Settings are draining. Continue this release after the save finishes.');
  }
}
