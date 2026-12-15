import { z } from '../packages/shared/src/validation';

// The original Worker has no release binding. Use the same conditional store
// as the private mail trial, in a distinct namespace, until permanent handoff.
export interface ReleaseStore {
  read(key: string): Promise<{ version: string; value: string } | null>;
  write(key: string, previous: string | null, value: string): Promise<boolean>;
}

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const versions = z.strictObject({ apiVersion: id, webVersion: id });
const deployment = versions.extend({
  api: digest,
  web: digest,
  assets: digest,
  sharingMode: z.enum(['off', 'on']),
});
const intent = z.strictObject({
  target: id,
  releaseId: id,
  operation: z.enum(['first-install', 'publish-bounded-001', 'promote', 'activate-sharing']),
  schema: z.enum(['0003', '0004']),
  starting: versions,
  intended: deployment,
});
export type ReleaseIntent = z.infer<typeof intent>;

const action = z.enum([
  'block',
  'triggers',
  'deploy-api',
  'deploy-web',
  'capture',
  'resume',
  'open',
  'rollback',
]);
type Action = z.infer<typeof action>;
const result = versions.extend({ api: z.literal(true), web: z.literal(true) });
const legacyWork = z
  .strictObject({
    releaseId: id,
    schema: z.literal('0003'),
    from: z.iso.datetime(),
    through: z.iso.datetime(),
    webBlocked: z.literal(true),
    apiBlocked: z.literal(true),
    manualWritesBlocked: z.literal(true),
    cronsDisabled: z.literal(true),
    inventoryComplete: z.literal(true),
    admitted: z.array(id),
    outcomes: z.array(
      z.strictObject({
        id,
        result: z.enum(['committed', 'cancelled', 'failed', 'uncertain-no-replay']),
        reference: id,
      }),
    ),
  })
  .refine((work) => {
    const ids = new Set(work.admitted);
    return (
      Date.parse(work.from) < Date.parse(work.through) &&
      Date.parse(work.through) <= Date.now() &&
      ids.size === work.admitted.length &&
      work.outcomes.every((outcome) => ids.delete(outcome.id)) &&
      ids.size === 0
    );
  });
const recovery = z.strictObject({ pair: deployment, excludedKeys: z.array(z.string().min(1)) });
const clearance = z.strictObject({
  releaseId: id,
  pauseId: id,
  method: z.enum(['purged', 'expired']),
  keys: z.array(z.string().min(1)),
});
const record = z.strictObject({
  intent,
  phase: z.enum(['claimed', ...action.options, 'finished']),
  legacy: legacyWork.optional(),
  capture: z.strictObject({ pauseId: id }).optional(),
  writeResume: z.strictObject({ releaseId: id, pauseId: id }).optional(),
  recovery: recovery.optional(),
  clearance: clearance.optional(),
  pending: z.strictObject({ action, token: id }).nullable(),
  openedAt: z.iso.datetime().optional(),
  finished: z.strictObject({ at: z.iso.datetime(), result }).optional(),
});
type State = z.infer<typeof record>;
const marker = z.strictObject({ coordinator: z.literal(true), target: id, releaseId: id });
const same = (a: ReleaseIntent, b: ReleaseIntent) => JSON.stringify(a) === JSON.stringify(b);
const now = () => new Date().toISOString();

export class ReleaseOwner {
  private readonly key: string;
  private readonly plan: ReleaseIntent;
  constructor(
    private initial: ReleaseStore,
    private coordinator: ReleaseStore,
    plan: ReleaseIntent,
  ) {
    this.plan = intent.parse(plan);
    this.key = 'release/' + this.plan.target + '/owner';
  }

  private async read() {
    const row = await this.initial.read(this.key);
    if (!row) return null;
    const parsed = JSON.parse(row.value);
    const handed = marker.safeParse(parsed);
    if (handed.success) {
      if (handed.data.target !== this.plan.target) throw Error('Wrong release target');
      const active = await this.coordinator.read(this.key);
      if (!active) throw Error('Missing coordinator ownership after handoff');
      return {
        store: this.coordinator,
        version: active.version,
        state: record.parse(JSON.parse(active.value)),
      };
    }
    return { store: this.initial, version: row.version, state: record.parse(parsed) };
  }

  private async save(store: ReleaseStore, version: string | null, state: State) {
    if (!(await store.write(this.key, version, JSON.stringify(record.parse(state)))))
      throw Error('Concurrent release transition');
  }

  async claim(original: boolean) {
    const row = await this.read();
    if (row && row.state.intent.target !== this.plan.target) throw Error('Wrong target');
    if (row && row.state.phase !== 'finished') {
      if (!same(row.state.intent, this.plan)) throw Error('Another release owns this target');
      return;
    }
    if (row) {
      const previous = row.state.recovery?.pair ?? row.state.intent.intended;
      if (
        original ||
        row.store !== this.coordinator ||
        !row.state.finished ||
        !row.state.openedAt ||
        previous.apiVersion !== this.plan.starting.apiVersion ||
        previous.webVersion !== this.plan.starting.webVersion ||
        row.state.finished.result.apiVersion !== this.plan.starting.apiVersion ||
        row.state.finished.result.webVersion !== this.plan.starting.webVersion ||
        row.state.intent.releaseId === this.plan.releaseId
      )
        throw Error('Invalid successor release');
      const next = this.plan.intended;
      if (this.plan.operation === 'activate-sharing') {
        if (
          this.plan.schema !== '0004' ||
          row.state.intent.schema !== '0004' ||
          previous.sharingMode !== 'off' ||
          next.sharingMode !== 'on' ||
          previous.api !== next.api ||
          previous.web !== next.web ||
          previous.assets !== next.assets ||
          previous.webVersion !== next.webVersion
        )
          throw Error('Activation requires the verified off production pair');
      } else if (
        next.sharingMode === 'on' &&
        (this.plan.operation !== 'promote' ||
          previous.sharingMode !== 'on' ||
          this.plan.schema !== '0004' ||
          row.state.intent.schema !== '0004')
      )
        throw Error('Ordinary promotion cannot enable sharing');
    } else if (
      !original ||
      this.plan.schema !== '0003' ||
      !['first-install', 'publish-bounded-001'].includes(this.plan.operation) ||
      this.plan.intended.sharingMode !== 'off'
    )
      throw Error('Original target requires first installation');
    await this.save(row?.store ?? this.initial, row?.version ?? null, {
      intent: this.plan,
      phase: 'claimed',
      pending: null,
    });
  }

  private async owned() {
    const row = await this.read();
    if (!row || row.state.phase === 'finished' || !same(row.state.intent, this.plan))
      throw Error('Release owner or manifest mismatch');
    return row;
  }

  async handoff() {
    const row = await this.owned();
    if (row.store === this.coordinator) return;
    if (
      row.state.phase !== 'deploy-api' ||
      row.state.pending ||
      row.state.legacy?.releaseId !== this.plan.releaseId
    )
      throw Error('Staged API or legacy outcomes not confirmed');
    const stored = await this.coordinator.read(this.key);
    if (!stored) await this.save(this.coordinator, null, row.state);
    const verified = await this.coordinator.read(this.key);
    if (
      !verified ||
      JSON.stringify(record.parse(JSON.parse(verified.value))) !== JSON.stringify(row.state)
    )
      throw Error('Coordinator did not confirm the same owner');
    const value = JSON.stringify({
      coordinator: true,
      target: this.plan.target,
      releaseId: this.plan.releaseId,
    });
    if (!(await this.initial.write(this.key, row.version, value)))
      throw Error('Handoff requires reconciliation');
  }

  // Persist intent before the provider call. On interruption the only way to
  // advance is to read back the provider outcome under the exact same owner.
  async perform(action: Action, change: () => Promise<void>, evidence?: unknown) {
    const { store, state, version } = await this.owned();
    if (state.pending) throw Error('Reconcile the pending operation first');
    const initial = store === this.initial;
    const allowed: Record<Action, State['phase'][]> = {
      block: initial ? ['claimed'] : ['claimed', 'open', 'resume'],
      triggers: ['block'],
      'deploy-api': initial ? ['triggers'] : ['capture'],
      'deploy-web': initial ? [] : ['capture', 'deploy-api'],
      capture: initial ? [] : ['block', 'deploy-api'],
      rollback: initial ? [] : ['capture', 'deploy-api', 'deploy-web'],
      resume: initial ? [] : ['deploy-web', 'rollback'],
      open: initial ? [] : ['resume'],
    };
    if (!allowed[action].includes(state.phase)) throw Error('Unexpected release phase');
    if (initial && action === 'deploy-api') {
      const work = legacyWork.safeParse(evidence);
      if (!work.success || work.data.releaseId !== this.plan.releaseId)
        throw Error('Legacy workload not reconciled');
      state.legacy = work.data;
    }
    if (action === 'capture') {
      const { pauseId } = z.object({ pauseId: id }).parse(evidence);
      if (state.writeResume?.pauseId === pauseId) throw Error('Fresh recovery point required');
      state.capture = { pauseId };
    }
    if (action === 'rollback') {
      const restored = recovery.parse(evidence);
      if (!state.capture || state.capture.pauseId === state.writeResume?.pauseId)
        throw Error('Cannot restore a point from before writes resumed');
      if (
        this.plan.operation === 'publish-bounded-001' &&
        (restored.pair.api !== this.plan.intended.api ||
          restored.pair.web !== this.plan.intended.web ||
          restored.pair.assets !== this.plan.intended.assets ||
          restored.pair.sharingMode !== 'off')
      )
        throw Error('Unqualified predecessor fallback');
      state.recovery = restored;
    }
    if (action === 'resume') {
      const { pauseId } = z.object({ pauseId: id }).parse(evidence);
      if (state.capture?.pauseId !== pauseId) throw Error('Mismatched resume closure');
      state.writeResume = { releaseId: this.plan.releaseId, pauseId };
    }
    if (action === 'open' && state.recovery?.excludedKeys.length) {
      const verified = clearance.parse(evidence);
      const keys = new Set(verified.keys);
      if (
        verified.releaseId !== this.plan.releaseId ||
        verified.pauseId !== state.writeResume?.pauseId ||
        state.recovery.excludedKeys.some((key) => !keys.has(key))
      )
        throw Error('Incomplete derivative cache clearance');
      state.clearance = verified;
    }
    const pending = { action, token: crypto.randomUUID() };
    await this.save(store, version, { ...state, pending });
    await change();
    await this.complete(action, pending.token);
  }

  async reconcile(action: Action, verified: () => Promise<boolean>) {
    const { state } = await this.owned();
    if (state.pending?.action !== action || (await verified()) !== true)
      throw Error('Provider outcome unverified');
    await this.complete(action, state.pending.token);
  }

  private async complete(action: Action, token: string) {
    const { store, state, version } = await this.owned();
    if (state.pending?.token !== token || state.pending.action !== action)
      throw Error('Stale provider completion');
    await this.save(store, version, {
      ...state,
      pending: null,
      phase: action,
      ...(action === 'open' && { openedAt: now() }),
    });
  }

  async finish(external: unknown) {
    const { store, state, version } = await this.owned();
    const checks = result.safeParse(external);
    const expected = state.recovery?.pair ?? this.plan.intended;
    if (
      store !== this.coordinator ||
      state.pending ||
      state.phase !== 'open' ||
      !state.openedAt ||
      !checks.success ||
      checks.data.apiVersion !== expected.apiVersion ||
      checks.data.webVersion !== expected.webVersion
    )
      throw Error('Both external checks and the deployed pair must be confirmed');
    await this.save(store, version, {
      ...state,
      phase: 'finished',
      finished: { at: now(), result: checks.data },
    });
  }
}
