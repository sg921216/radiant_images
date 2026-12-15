import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env';
import { runScheduled, SettledScheduleFailure, type StepJournal } from '../scheduled';
import { ulid } from 'ulid';
import { verifyScheduledBackup } from './backup';
import { productionRuntime } from './runtime';
import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const operation = z.strictObject({
  operationId: id,
  kind: z.enum(['client-edit', 'settings', 'mail', 'media', 'application']),
});
const closure = z.strictObject({
  releaseId: id,
  pauseId: id,
  captureState: z.enum(['idle', 'held', 'finished']),
});
const deployment = z.object({ apiVersion: id, sharingMode: z.enum(['off', 'on']) });
type Deployment = z.infer<typeof deployment>;
const claim = z.object({
  intent: z.object({ target: id, releaseId: id, intended: deployment }),
  recovery: z.object({ pair: deployment }).optional(),
  phase: z.string(),
  writeResume: z.object({ releaseId: id, pauseId: id }).optional(),
});

type Run = { runId: string; cron: string; state: 'queued' | 'active' };
const steps = ['maintenance', 'backup', 'history', 'health'] as const;
const journal = z.object({
  occurrence: z.number().int().nonnegative(),
  step: z.enum(steps).nullable(),
  completed: z.array(z.enum(steps)),
  backup: z
    .string()
    .regex(/^backups\/[0-9A-HJKMNP-TV-Z]{26}\.json$/)
    .optional(),
});
type OwnerRecord = { version: string; value: string };

async function verifyStep(env: Env, runId: string, step: (typeof steps)[number]) {
  if (step === 'history')
    return !!(await env.DB.withSession('first-primary')
      .prepare(
        "SELECT 1 FROM audit_events WHERE id=?1 AND request_id=?1 AND actor='system' AND action='scheduled.history' AND outcome='ok'",
      )
      .bind(runId)
      .first());
  const key = step === 'health' ? 'health/latest.json' : 'operations/' + step + '.json';
  const object = await env.RECOVERY.get(key);
  if (!object || object.size > 4096 || object.customMetadata?.runId !== runId) return false;
  const record = await object.json();
  if (step === 'health')
    return z
      .object({
        at: z.iso.datetime(),
        gmail: z.string(),
        failures: z.record(z.string(), z.number()),
      })
      .safeParse(record).success;
  if (
    !z
      .object({ version: z.literal(1), status: z.literal('ok'), finishedAt: z.iso.datetime() })
      .safeParse(record).success
  )
    return false;
  return step !== 'backup' || verifyScheduledBackup(env, runId);
}

// One coordinator for the single recovery ledger, shared by both cron schedules.
// The R2 status records remain the durable source of completion/failure evidence.
export class ScheduledOperations extends DurableObject<Env> {
  private tail: Promise<void> = Promise.resolve();
  private pending = 0;

  private admission() {
    const kv = this.ctx.storage.kv;
    const saved = kv.get('admission');
    if (saved === null) return null;
    if (saved !== undefined) return closure.parse(saved);
    if (!this.env.RELEASE_START_CLOSED) return null;
    const first = closure.parse({
      releaseId: this.env.RELEASE_START_CLOSED,
      pauseId: crypto.randomUUID(),
      captureState: 'idle',
    });
    kv.put('admission', first);
    return first;
  }

  beginWrite(kind: z.infer<typeof operation>['kind']) {
    if (this.admission()) return null;
    const item = operation.parse({ operationId: crypto.randomUUID(), kind });
    this.ctx.storage.kv.put('write/' + item.operationId, item);
    return item.operationId;
  }

  finishWrite(operationId: string) {
    const kv = this.ctx.storage.kv;
    if (!kv.get('settling/' + id.parse(operationId))) kv.delete('write/' + operationId);
  }

  private writes() {
    return Array.from(this.ctx.storage.kv.list({ prefix: 'write/' }), ([key, value]) => {
      const item = operation.parse(value);
      if ('write/' + item.operationId !== key) throw Error('invalid_write');
      return item;
    });
  }

  private snapshot(operator: boolean) {
    const paused = this.admission();
    const outstanding = this.writes();
    const scheduledRuns = this.runs();
    const queued = scheduledRuns.filter((run) => run.state === 'queued').length;
    return {
      pauseId: paused?.pauseId ?? null,
      state: paused ? (scheduledRuns.length ? 'draining' : 'paused') : 'running',
      queued,
      active: scheduledRuns.length - queued,
      scheduledRuns,
      captureState: paused?.captureState ?? 'idle',
      writes: {
        state: paused ? (outstanding.length ? 'draining' : 'closed') : 'open',
        active: outstanding.length,
        ...(operator && paused && { outstanding }),
      },
    };
  }

  async control(
    target: string,
    route: string,
    operator: boolean,
    body: unknown,
    deployed?: Deployment,
  ) {
    // Malformed private records must not surface in RPC error logs.
    try {
      return await this.applyControl(target, route, operator, body, deployed);
    } catch {
      return { status: 503, body: { error: 'release_control_unavailable' } };
    }
  }

  private async applyControl(
    target: string,
    route: string,
    operator: boolean,
    body: unknown,
    deployed?: Deployment,
  ) {
    const refuse = (status: number) => ({ status, body: { error: 'release_control_refused' } });
    if (route === 'schedules/status') return { status: 200, body: this.snapshot(operator) };
    if (!operator) return refuse(403);
    const parsed = z
      .object({
        releaseId: id,
        pauseId: id.optional(),
        operationId: id.optional(),
        runId: id.optional(),
      })
      .safeParse(body);
    if (!parsed.success) return refuse(400);
    const { releaseId, pauseId } = parsed.data;
    const owner = this.readRelease('release/' + target + '/owner');
    const current = owner ? claim.parse(JSON.parse(owner.value)) : null;
    if (
      !current ||
      current.intent.target !== target ||
      current.intent.releaseId !== releaseId ||
      current.phase === 'finished'
    )
      return refuse(409);
    const paused = this.admission();
    if (paused && paused.releaseId !== releaseId) return refuse(409);
    const kv = this.ctx.storage.kv;
    if (route === 'schedules/pause') {
      if (!paused)
        kv.put('admission', { releaseId, pauseId: crypto.randomUUID(), captureState: 'idle' });
      const snapshot = this.snapshot(operator);
      return {
        status: snapshot.state === 'paused' && !snapshot.writes.active ? 200 : 202,
        body: snapshot,
      };
    }
    if (!paused || paused.pauseId !== pauseId || paused.releaseId !== releaseId) return refuse(409);
    if (route === 'schedules/reconcile') {
      const { runId } = parsed.data;
      if (!runId) return refuse(400);
      const key = 'disposition/' + pauseId + '/scheduled/' + runId;
      const prior = kv.get<string>(key);
      if (prior) return { status: 200, body: { runId, disposition: prior } };
      const entry = this.runs().find((item) => item.runId === runId);
      if (!entry) return refuse(409);
      const runKey = 'scheduled/' + runId;
      const saved = journal.safeParse(kv.get(runKey));
      if (!saved.success) return refuse(503);
      const { completed, backup, step } = saved.data;
      const issued = step ? [...completed, step] : completed;
      const count = entry.cron === '0 3 * * *' ? 4 : 1;
      if (
        issued.length > count ||
        issued.some((name, i) => steps[i] !== name) ||
        (entry.state === 'queued' && issued.length) ||
        backup !== (issued.includes('backup') ? 'backups/' + runId + '.json' : undefined)
      )
        return refuse(503);
      for (const effect of issued)
        if (!(await verifyStep(this.env, runId, effect))) return refuse(503);
      if (
        this.admission()?.pauseId !== pauseId ||
        this.readRelease('release/' + target + '/owner')?.version !== owner?.version
      )
        return refuse(409);
      const settled = kv.get<string>(key);
      if (settled) return { status: 200, body: { runId, disposition: settled } };
      if (JSON.stringify(journal.parse(kv.get(runKey))) !== JSON.stringify(saved.data))
        return refuse(409);
      const disposition = issued.length === count ? 'completed' : 'cancelled';
      this.ctx.storage.transactionSync(() => {
        kv.put(key, disposition);
        kv.delete(runKey);
      });
      return { status: 200, body: { runId, disposition } };
    }
    if (route === 'recovery/reconcile-write') {
      const { operationId } = parsed.data;
      if (!operationId) return refuse(400);
      const key = 'disposition/' + pauseId + '/' + operationId;
      const prior = kv.get<string>(key);
      if (prior) return { status: 200, body: { operationId, disposition: prior } };
      const entry = this.writes().find((item) => item.operationId === operationId);
      if (!entry) return refuse(409);
      // Only this D1-only handler commits an audit keyed by its admission.
      // Never replay an external effect, or infer its outcome from elapsed time.
      if (entry.kind !== 'client-edit') return refuse(503);
      kv.put('settling/' + operationId, true);
      const primary = this.env.DB.withSession('first-primary');
      const [, proof] = await primary.batch<{ action: string; outcome: string }>([
        primary
          .prepare(
            "INSERT INTO audit_events (id,actor,action,outcome,request_id) VALUES (?1,'system','client.edit_cancelled','error',?1) ON CONFLICT(id) DO NOTHING",
          )
          .bind(operationId),
        primary
          .prepare('SELECT action,outcome FROM audit_events WHERE id=?1 AND request_id=?1')
          .bind(operationId),
      ]);
      const row = proof?.results[0];
      const disposition =
        row?.action === 'client.edited' && row.outcome === 'ok'
          ? 'completed'
          : row?.action === 'client.edit_cancelled' && row.outcome === 'error'
            ? 'cancelled'
            : null;
      if (!disposition) return refuse(503);
      if (
        this.admission()?.pauseId !== pauseId ||
        this.readRelease('release/' + target + '/owner')?.version !== owner?.version
      )
        return refuse(409);
      this.ctx.storage.transactionSync(() => {
        kv.put(key, disposition);
        kv.delete('write/' + operationId);
        kv.delete('settling/' + operationId);
      });
      return { status: 200, body: { operationId, disposition } };
    }
    if (this.writes().length || this.runs().length) return refuse(409);
    if (route === 'recovery/capture/begin' || route === 'recovery/capture/finish') {
      const begin = route.endsWith('begin');
      if (!begin && paused.captureState === 'idle') return refuse(409);
      if (paused.captureState !== 'finished')
        kv.put('admission', { ...paused, captureState: begin ? 'held' : 'finished' });
      return { status: 200, body: this.snapshot(operator) };
    }
    if (route === 'schedules/resume') {
      const expected = current.recovery?.pair ?? current.intent.intended;
      if (!deployment.safeParse(deployed).success) return refuse(503);
      if (
        deployed?.apiVersion !== expected.apiVersion ||
        deployed.sharingMode !== expected.sharingMode ||
        paused.captureState === 'held' ||
        current?.writeResume?.releaseId !== releaseId ||
        current.writeResume.pauseId !== pauseId
      )
        return refuse(409);
      for (const [key] of kv.list({ prefix: 'disposition/' + pauseId + '/' })) kv.delete(key);
      kv.put('admission', null);
      return { status: 200, body: this.snapshot(operator) };
    }
    return refuse(404);
  }

  readRelease(key: string) {
    if (!/^release\/[a-zA-Z0-9_-]{1,128}\/owner$/.test(key)) throw Error('invalid_release_key');
    return this.ctx.storage.kv.get<OwnerRecord>(key) ?? null;
  }

  writeRelease(key: string, previous: string | null, value: string) {
    return this.ctx.storage.transactionSync(() => {
      if ((this.readRelease(key)?.version ?? null) !== previous) return false;
      this.ctx.storage.kv.put(key, { version: crypto.randomUUID(), value });
      return true;
    });
  }

  private runs() {
    return Array.from(this.ctx.storage.kv.list<Run>({ prefix: 'scheduled/' }), ([key, run]) => {
      if (
        !run ||
        key !== 'scheduled/' + run.runId ||
        !['queued', 'active'].includes(run.state) ||
        !['*/5 * * * *', '0 3 * * *'].includes(run.cron)
      )
        throw Error('unreadable_schedule');
      return { runId: run.runId, cron: run.cron, state: run.state };
    });
  }

  protected async execute(cron: string, step: StepJournal, runId: string): Promise<void> {
    await runScheduled(cron, this.env, productionRuntime, step, runId);
  }

  async run(cron: string, occurrence?: number): Promise<void> {
    if (cron !== '*/5 * * * *' && cron !== '0 3 * * *') throw new Error('unsupported_schedule');
    if (this.admission()) return;
    const kv = this.ctx.storage.kv;
    const lastKey = 'last-occurrence/' + cron;
    if (occurrence !== undefined) {
      if (!Number.isSafeInteger(occurrence) || occurrence < 0) throw Error('invalid_occurrence');
      const latest = kv.get<number>(lastKey);
      if (latest !== undefined && occurrence <= latest) return;
    }
    if (this.pending >= 2 || this.runs().length !== this.pending)
      throw new Error('scheduled_operations_busy');
    const runId = ulid();
    const key = 'scheduled/' + runId;
    const run = { runId, cron, occurrence: occurrence ?? Date.now(), step: null, completed: [] };
    this.ctx.storage.transactionSync(() => {
      kv.put(key, { ...run, state: 'queued' });
      if (occurrence !== undefined) kv.put(lastKey, occurrence);
    });
    this.pending++;
    const operation = this.tail
      .then(async () => {
        if (kv.get<Run>(key)?.state !== 'queued') return;
        // A previous job with an uncertain outcome still owns the provider records.
        if (this.runs().some((item) => item.state === 'active'))
          throw Error('scheduled_operations_busy');
        kv.put(key, { ...run, state: 'active' });
        await this.execute(
          cron,
          async (step, effect) => {
            const before = kv.get<Run & z.infer<typeof journal>>(key);
            if (!before) return; // Already settled during the preceding step boundary.
            if (before.step !== null || steps[before.completed.length] !== step)
              throw Error('invalid_step');
            const claimed = {
              ...before,
              step,
              ...(step === 'backup' && { backup: 'backups/' + runId + '.json' }),
            };
            kv.put(key, claimed);
            try {
              await effect();
            } catch (error) {
              if (error instanceof SettledScheduleFailure) kv.delete(key);
              throw error;
            }
            if (!kv.get(key)) return; // An operator settled a lost reply.
            kv.put(key, {
              ...claimed,
              step: null,
              completed: [...before.completed, step],
            });
          },
          runId,
        );
      })
      .finally(() => {
        const last = kv.get<Run & z.infer<typeof journal>>(key);
        if (last?.state === 'active' && last.step === null) kv.delete(key);
        this.pending--;
      });
    // Keep failure visible to the caller without poisoning the next invocation.
    this.tail = operation.catch(() => undefined);
    await operation;
  }
}
