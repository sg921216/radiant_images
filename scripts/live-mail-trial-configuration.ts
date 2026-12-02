import type { TrialPort, TrialStore } from './live-mail-trial';

type Change = 'settings' | 'sender' | 'binding';
type State = {
  edits: Record<string, Change>;
  hold: { runId: string; id: string } | null;
  enabledRun?: string;
  cleanedRun?: string;
};
const key = 'live-mail-trials/live-mail-trial/configuration';

// The operator and every trial-only writer share this record in the recovery bucket.
// A lost write acknowledgement keeps its admission visible until the outcome is reconciled.
export class TrialConfiguration {
  constructor(private readonly store: TrialStore) {}
  private async update<T>(change: (s: State) => T) {
    for (;;) {
      const prior = await this.store.read(key);
      const state: State = prior ? JSON.parse(prior.value) : { edits: {}, hold: null };
      const result = change(state);
      if (await this.store.write(key, prior?.version ?? null, JSON.stringify(state))) return result;
    }
  }
  async beginEdit(kind: Change) {
    const id = crypto.randomUUID();
    return this.update((s) => {
      if (s.hold) throw Error('Trial configuration held');
      s.edits[id] = kind;
      return id;
    });
  }
  async admitDeployment(id: string, kind: 'sender' | 'binding', restoreRun?: string) {
    return this.update((s) => {
      if (s.edits[id] === kind) return false;
      const restoring =
        restoreRun && s.hold?.runId === restoreRun && s.cleanedRun === restoreRun && !s.enabledRun;
      if (
        (restoreRun ? !restoring : s.hold) ||
        Object.values(s.edits).some((edit) => edit !== 'settings')
      )
        throw Error('Trial configuration held');
      s.edits[id] = kind;
      return true;
    });
  }
  async endEdit(id: string) {
    await this.update((s) => {
      delete s.edits[id];
    });
  }
  async hold(runId: string) {
    return this.update((s) => {
      if (s.hold && s.hold.runId !== runId) throw Error('Different run holds configuration');
      s.hold ??= { runId, id: crypto.randomUUID() };
      return { id: s.hold.id, ready: Object.keys(s.edits).length === 0 };
    });
  }
  async current(runId: string) {
    const row = await this.store.read(key);
    if (!row) return null;
    const s: State = JSON.parse(row.value);
    return s.hold?.runId === runId && !Object.keys(s.edits).length ? s.hold.id : null;
  }
  async enabled() {
    const row = await this.store.read(key);
    if (!row) return false;
    const state: State = JSON.parse(row.value);
    return Boolean(state.enabledRun && state.enabledRun === state.hold?.runId);
  }
  async setMode(runId: string, on: boolean) {
    await this.update((s) => {
      if ((s.hold && s.hold.runId !== runId) || (s.enabledRun && s.enabledRun !== runId))
        throw Error('Different run owns the mode');
      if (on) {
        if (!s.hold || Object.keys(s.edits).length) throw Error('Configuration is not held');
        s.enabledRun = runId;
        delete s.cleanedRun;
      } else {
        delete s.enabledRun;
        s.cleanedRun = runId;
      }
    });
  }
  async release(runId: string) {
    await this.update((s) => {
      if (s.enabledRun || (s.hold && (s.hold.runId !== runId || Object.keys(s.edits).length)))
        throw Error('Configuration hold cannot be released');
      s.hold = null;
      delete s.cleanedRun;
    });
  }
}

export function withTrialConfiguration(store: TrialStore, target: TrialPort): TrialPort {
  const configuration = new TrialConfiguration(store);
  const joined = (local: string, remote: string) => JSON.stringify([local, remote]);
  return {
    async inspect(key) {
      const state = await target.inspect(key);
      const local = await configuration.current(key.runId);
      return { ...state, hold: local && state.hold ? joined(local, state.hold) : state.hold };
    },
    async acquireHold(key) {
      const reservation = await configuration.hold(key.runId);
      while (!(await configuration.current(key.runId)))
        await new Promise((resolve) => setTimeout(resolve, 1000));
      const remote = await target.acquireHold(key);
      if (!remote) throw Error('Target hold missing');
      return joined(reservation.id, remote);
    },
    setMode: (key, on) => target.setMode(key, on),
    async dispatch(key, item, at, fence) {
      const [local, remote] = JSON.parse(fence.hold) as [string, string];
      if (!local || (await configuration.current(key.runId)) !== local)
        throw Error('Trial configuration changed');
      return target.dispatch(key, item, at, { ...fence, hold: remote });
    },
    reconcile: (key, item) => target.reconcile(key, item),
    async releaseHold(key) {
      await target.releaseHold(key);
      await configuration.release(key.runId);
    },
  };
}
