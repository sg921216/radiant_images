import { isDeepStrictEqual } from 'node:util';
import { z } from '../packages/shared/src/validation';
import {
  ReleaseOwner,
  releaseIntent,
  releaseSchedules,
  type ReleaseIntent,
  type ReleaseStore,
} from './release-owner';

const id = releaseIntent.shape.releaseId;
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const request = z.strictObject({
  releaseId: id,
  target: id,
  starting: releaseIntent.shape.starting,
  pair: z.strictObject({ api: sha, web: sha, assets: sha }),
  package: sha,
  tooling: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  bindings: sha,
  boundary: z.iso.datetime({ precision: 3 }),
});
export type Installation = z.infer<typeof request>;
type Service = 'api' | 'web';
export interface InstallationPorts {
  inspect(): Promise<unknown>;
  upload(service: Service, tag: string): Promise<string>;
  lookup(service: Service, tag: string): Promise<string>;
  block(): Promise<void>;
  verifyBlock(): Promise<void>;
  schedules(crons: string[]): Promise<void>;
  legacy(): Promise<unknown>;
  deploy(version: string): Promise<void>;
  handoff(plan: ReleaseIntent): Promise<unknown>;
  capture(plan: ReleaseIntent, pauseId: string): Promise<void>;
}
const reserved = z.strictObject({
  phase: z.literal('uploading'),
  request,
  pending: z
    .strictObject({ service: z.enum(['api', 'web']), tag: z.string().regex(/^[a-f0-9]{32}$/) })
    .nullable(),
  api: z.uuid().optional(),
  web: z.uuid().optional(),
});
function installationPlan(input: Installation, apiVersion: string, webVersion: string) {
  return releaseIntent.parse({
    releaseId: input.releaseId,
    target: input.target,
    starting: input.starting,
    operation: 'publish-bounded-001',
    schema: '0003',
    intended: {
      ...input.pair,
      apiVersion: z.uuid().parse(apiVersion),
      webVersion: z.uuid().parse(webVersion),
      sharingMode: 'off',
    },
  });
}
const allocated = z.strictObject({ request, plan: releaseIntent });
const installed = z.strictObject({ coordinator: z.literal(true), target: id, releaseId: id });

export async function installedPair(input: Installation, store: ReleaseStore) {
  const scope = request.parse(input);
  const prefix = 'release/' + scope.target;
  const marker = installed.parse(
    JSON.parse((await store.read(prefix + '/owner'))?.value ?? 'null'),
  );
  if (marker.target !== scope.target || marker.releaseId !== scope.releaseId)
    throw Error('Wrong installation owner');
  const receipt = await store.read(prefix + '/installations/' + scope.releaseId);
  const saved = allocated.parse(JSON.parse(receipt?.value ?? 'null'));
  const { apiVersion, webVersion } = saved.plan.intended;
  if (
    !isDeepStrictEqual(saved.request, scope) ||
    !isDeepStrictEqual(saved.plan, installationPlan(scope, apiVersion, webVersion))
  )
    throw Error('Conflicting installation receipt');
  return saved.plan;
}
const snapshot = z.object({
  ...releaseIntent.shape.starting.shape,
  schema: z.literal('0003'),
  crons: z.array(z.string()),
});
const normal = [...releaseSchedules];
const unavailable: ReleaseStore = {
  read: async () => {
    throw Error('Use the installed private coordinator');
  },
  write: async () => {
    throw Error('Use the installed private coordinator');
  },
};

// The provider assigns version IDs on upload. Reserve the same target key as
// ReleaseOwner before uploading either inactive version. Interrupted uploads
// can only be reconciled by their unique provider tag, never blindly repeated.
async function allocate(
  input: Installation,
  store: ReleaseStore,
  ports: InstallationPorts,
  inspect: () => Promise<void>,
) {
  const key = 'release/' + input.target + '/owner';
  const receipt = 'release/' + input.target + '/installations/' + input.releaseId;
  const first = await store.read(key);
  const current = first && JSON.parse(first.value);
  if (first && current?.phase !== 'uploading') {
    const saved = await store.read(receipt);
    if (!saved) throw Error('Another release owns this target');
    const recovered = allocated.parse(JSON.parse(saved.value));
    const marker = installed.safeParse(current);
    const { apiVersion, webVersion } = recovered.plan.intended;
    if (!isDeepStrictEqual(recovered.plan, installationPlan(input, apiVersion, webVersion)))
      throw Error('Conflicting installation receipt');
    if (
      !isDeepStrictEqual(recovered.request, input) ||
      (marker.success
        ? marker.data.target !== input.target || marker.data.releaseId !== input.releaseId
        : !isDeepStrictEqual(current.intent, recovered.plan))
    )
      throw Error('Different release already owns the target');
    return { plan: recovered.plan, transferred: marker.success };
  }
  const state = reserved.parse(
    first ? current : { phase: 'uploading', request: input, pending: null },
  );
  if (!isDeepStrictEqual(state.request, input)) throw Error('Installation inputs changed');
  let version = first?.version ?? null;
  async function save(value: unknown) {
    const body = JSON.stringify(value);
    if (!(await store.write(key, version, body))) throw Error('Concurrent installation');
    const row = await store.read(key);
    if (!row || row.value !== body) throw Error('Unverified installation claim');
    version = row.version;
  }
  await inspect();
  if (!first) {
    if (await store.read(receipt)) throw Error('Reused installation identifier');
    await save(state);
  }
  for (const service of ['api', 'web'] as const) {
    if (state[service]) continue;
    if (state.pending && state.pending.service !== service)
      throw Error('Unexpected pending upload');
    const retry = !!state.pending;
    if (!state.pending) {
      state.pending = { service, tag: crypto.randomUUID().replaceAll('-', '') };
      await save(state);
    }
    await inspect();
    const upload = retry ? ports.lookup : ports.upload;
    const value = z.uuid().parse(await upload(service, state.pending.tag));
    if (
      value === input.starting.apiVersion ||
      value === input.starting.webVersion ||
      value === state.api
    )
      throw Error('Expected distinct inactive versions');
    state[service] = value;
    state.pending = null;
    await save(state);
  }
  const plan = installationPlan(input, state.api!, state.web!);
  const payload = JSON.stringify({ request: input, plan });
  if (
    !(await store.write(receipt, null, payload)) &&
    (await store.read(receipt))?.value !== payload
  )
    throw Error('Conflicting installation receipt');
  await save({ intent: plan, phase: 'claimed', schedules: normal, pending: null });
  return { plan, transferred: false };
}

export async function installPredecessor(
  input: Installation,
  store: ReleaseStore,
  ports: InstallationPorts,
) {
  const scope = request.parse(input);
  if (Date.parse(scope.boundary) >= Date.now()) throw Error('Unverified legacy boundary');
  async function inspect(apiVersion: string, crons: string[]) {
    const current = snapshot.parse(await ports.inspect());
    if (
      current.apiVersion !== apiVersion ||
      current.webVersion !== scope.starting.webVersion ||
      !isDeepStrictEqual([...current.crons].sort(), [...crons].sort())
    )
      throw Error('Unexpected deployment or cron inventory');
  }
  const initial = () => inspect(scope.starting.apiVersion, normal);
  const { plan, transferred } = await allocate(scope, store, ports, initial);
  const verifyStage = async () => {
    await ports.verifyBlock();
    await inspect(plan.intended.apiVersion, []);
  };
  if (!transferred) {
    const owner = new ReleaseOwner(store, unavailable, plan);
    let point = await owner.checkpoint();
    if (point.phase === 'claimed') {
      await initial();
      if (point.pending)
        await owner.reconcile('block', async () => {
          await ports.verifyBlock();
          return true;
        });
      else await owner.perform('block', ports.block);
      point = await owner.checkpoint();
    }
    await ports.verifyBlock();
    if (point.phase === 'block') {
      if (point.pending) {
        await owner.reconcile('triggers', async () => {
          await inspect(scope.starting.apiVersion, []);
          return true;
        });
      } else {
        await initial();
        await owner.perform('triggers', async () => {
          await ports.schedules([]);
          await inspect(scope.starting.apiVersion, []);
        });
      }
      point = await owner.checkpoint();
    }
    if (point.phase === 'triggers') {
      if (point.pending) {
        await owner.reconcile('deploy-api', async () => {
          await verifyStage();
          return true;
        });
      } else {
        await inspect(scope.starting.apiVersion, []);
        const record = await ports.legacy();
        const range = z
          .object({ from: z.literal(scope.boundary), through: z.iso.datetime() })
          .safeParse(record);
        if (
          !range.success ||
          !point.disabledAt ||
          Date.parse(range.data.through) < Date.parse(point.disabledAt)
        )
          throw Error('Awaiting complete legacy outcomes through trigger closure');
        await owner.perform(
          'deploy-api',
          async () => {
            await ports.verifyBlock();
            await inspect(scope.starting.apiVersion, []);
            await ports.deploy(plan.intended.apiVersion);
            await verifyStage();
          },
          record,
        );
      }
    }
    await verifyStage();
  }
  await ports.verifyBlock();
  const current = snapshot.parse(await ports.inspect());
  const disabled = current.crons.length === 0;
  await inspect(plan.intended.apiVersion, disabled ? [] : normal);
  const { pauseId } = z
    .strictObject({ releaseId: z.literal(scope.releaseId), pauseId: id })
    .parse(await ports.handoff(plan));
  if (disabled) {
    await verifyStage();
    await ports.schedules(normal);
  }
  await ports.verifyBlock();
  await inspect(plan.intended.apiVersion, normal);
  await ports.capture(plan, pauseId);
  return {
    releaseId: scope.releaseId,
    pauseId,
    apiVersion: plan.intended.apiVersion,
    webVersion: scope.starting.webVersion,
  };
}
