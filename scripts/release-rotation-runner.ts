import { z } from '../packages/shared/src/validation';
import { drained } from './release-capture';
import { releaseIntent, releaseSchedules, type ReleaseIntent } from './release-owner';

type Service = 'api' | 'web' | 'recovery';
type Ports = {
  inspect(): Promise<unknown>;
  block(): Promise<void>;
  verifyBlock(): Promise<void>;
  control(route: string, body?: object): Promise<Response>;
  capture(plan: ReleaseIntent, pauseId: string): Promise<void>;
  descriptions(pair: ReleaseIntent['intended'], pauseId: string): Promise<void>;
  upload(service: Service, tag: string): Promise<string>;
  lookup(service: 'api' | 'web', tag: string): Promise<string>;
  deploy(version: string): Promise<void>;
  deployWeb(version: string): Promise<void>;
};
const tag = z.string().regex(/^[a-f0-9]{32}$/);
const ticket = z.object({ tag, version: z.uuid().optional() });
const effect = z.enum(['block', 'deploy-api', 'deploy-web', 'recover-web', 'rollback']);
const progress = z.object({
  phase: z.enum([
    'claimed',
    'block',
    'capture',
    'deploy-api',
    'deploy-web',
    'recover-web',
    'rollback',
  ]),
  pending: z.object({ action: z.enum([...effect.options, 'capture']), token: z.uuid() }).nullable(),
  pauseId: z.uuid().optional(),
  retirementPending: z.boolean(),
  uploads: z.partialRecord(z.enum(['api', 'web', 'recovery']), ticket),
});
const live = z.object({
  apiVersion: z.uuid(),
  webVersion: z.uuid(),
  schema: z.literal('0004'),
  crons: z.array(z.string()),
});
export async function rotateDeployment(
  input: {
    releaseId: string;
    scope: string;
    plan: ReleaseIntent;
    prior: ReleaseIntent['intended'];
  },
  mode: 'deploy' | 'recover',
  ports: Ports,
) {
  const { releaseId, prior } = input;
  const plan = releaseIntent.parse(input.plan);
  async function read(route: string, body?: object) {
    const response = await ports.control(route, body);
    if (response.status !== 200) throw Error('Private rotation control refused');
    return response.json();
  }
  async function command(action: string, fields: object = {}) {
    const data = await read('release/rotation', { ...input, action, ...fields });
    z.object({ releaseId: z.literal(releaseId) }).parse(data);
    return data;
  }
  async function inspect() {
    const state = live.parse(await ports.inspect());
    if (
      state.crons.length !== releaseSchedules.length ||
      !releaseSchedules.every((c) => state.crons.includes(c))
    )
      throw Error('Unexpected schedule inventory');
    z.object({
      apiVersion: z.literal(state.apiVersion),
      sharingMode: z.literal(prior.sharingMode),
    }).parse(await read('release/mode'));
    return state;
  }
  async function verify(apiVersion: string, webVersion: string) {
    const actual = await inspect();
    if (actual.apiVersion !== apiVersion || actual.webVersion !== webVersion)
      throw Error('Serving versions changed during rotation');
  }
  const initial = await inspect();
  const claim =
    mode === 'deploy' &&
    initial.apiVersion === prior.apiVersion &&
    initial.webVersion === prior.webVersion;
  const status = async () => progress.parse(await command('status'));
  let state = claim ? progress.parse(await command('claim')) : await status();
  if (
    mode === 'recover' &&
    !['deploy-api', 'deploy-web', 'recover-web', 'rollback'].includes(state.phase)
  )
    throw Error('No deployed rotation to recover');
  if (state.phase === 'claimed' && !state.pending) {
    for (const service of ['api', 'web', 'recovery'] as const) {
      await verify(prior.apiVersion, prior.webVersion);
      const reserved = ticket
        .extend({ upload: z.boolean() })
        .parse(await command('reserve', { service }));
      if (reserved.version) continue;
      const worker = service === 'web' ? 'web' : 'api';
      const version = z
        .uuid()
        .parse(
          reserved.upload
            ? await ports.upload(service, reserved.tag)
            : await ports.lookup(worker, reserved.tag),
        );
      if ((await ports.lookup(worker, reserved.tag)) !== version)
        throw Error('Unverified staged version');
      const bound = ticket.parse(await command('bind', { service, tag: reserved.tag, version }));
      if (bound.version !== version || bound.tag !== reserved.tag)
        throw Error('Changed rotation ticket');
    }
    state = await status();
  }
  const apiVersion = z.uuid().parse(state.uploads.api?.version);
  const webVersion = z.uuid().parse(state.uploads.web?.version);
  const fallback = z.uuid().parse(state.uploads.recovery?.version);
  const bound = { ...plan, intended: { ...plan.intended, apiVersion, webVersion } };
  // For a lost provider acknowledgement, read back the exact effect. Never
  // infer success from a timeout or issue the deployment a second time.
  async function transition(
    name: z.infer<typeof effect>,
    change: () => Promise<void>,
    check: () => Promise<void>,
  ) {
    const interrupted = !!state.pending;
    if (!interrupted) state = progress.parse(await command('begin', { effect: name }));
    if (state.pending?.action !== name) throw Error('Unresolved provider effect');
    const token = state.pending.token;
    if (!interrupted) await change();
    await ports.verifyBlock();
    await check();
    state = progress.parse(await command('complete', { effect: name, token }));
    if (state.phase !== name || state.pending) throw Error('Rotation effect not confirmed');
  }
  const starting = () => verify(prior.apiVersion, prior.webVersion);
  if (state.phase === 'claimed') {
    await starting();
    await transition('block', ports.block, starting);
  }
  await ports.verifyBlock();
  if (state.phase === 'block') {
    await starting();
    const paused = drained.parse(await read('schedules/pause', { releaseId }));
    await ports.capture(bound, paused.pauseId);
    state = await status();
  }
  const pauseId = z.uuid().parse(state.pauseId);
  async function closed() {
    await ports.verifyBlock();
    const pause = drained.parse(await read('schedules/status'));
    if (pause.pauseId !== pauseId || pause.captureState !== 'finished')
      throw Error('Unverified rotation capture');
  }
  await closed();
  if (state.phase === 'capture') {
    if (!state.pending) await starting();
    await ports.descriptions(bound.intended, pauseId);
    await closed();
    if (state.retirementPending) {
      z.object({
        releaseId: z.literal(releaseId),
        pauseId: z.literal(pauseId),
        remaining: z.literal(0),
      }).parse(await read('release/retire', { releaseId, pauseId }));
      state = await status();
    }
    if (state.retirementPending) throw Error('Signing retirement not confirmed');
    await transition(
      'deploy-api',
      () => ports.deploy(apiVersion),
      () => verify(apiVersion, prior.webVersion),
    );
  }
  if (mode === 'deploy' && state.phase === 'deploy-api') {
    await closed();
    if (!state.pending) await verify(apiVersion, prior.webVersion);
    await transition(
      'deploy-web',
      () => ports.deployWeb(webVersion),
      () => verify(apiVersion, webVersion),
    );
  }
  if (mode === 'recover' && state.phase === 'deploy-web') {
    if (!state.pending) await verify(apiVersion, webVersion);
    await transition(
      'recover-web',
      () => ports.deployWeb(prior.webVersion),
      () => verify(apiVersion, prior.webVersion),
    );
  }
  if (mode === 'recover' && state.phase !== 'rollback') {
    await closed();
    if (!state.pending) await verify(apiVersion, prior.webVersion);
    await transition(
      'rollback',
      () => ports.deploy(fallback),
      () => verify(fallback, prior.webVersion),
    );
  }
  const phase = mode === 'deploy' ? 'deploy-web' : 'rollback';
  if (state.phase !== phase || state.pending || state.retirementPending)
    throw Error('Unverified rotation phase');
  const serving = mode === 'deploy' ? bound.intended : { ...prior, apiVersion: fallback };
  if (mode === 'recover') await ports.descriptions(serving, pauseId);
  await closed();
  await verify(serving.apiVersion, serving.webVersion);
  const final = await status();
  if (final.phase !== phase || final.pending || final.pauseId !== pauseId)
    throw Error('Rotation changed');
  return { releaseId, phase, pauseId, ...serving, signingGeneration: plan.signingGeneration };
}
