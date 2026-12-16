import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env';
import { runScheduled, SettledScheduleFailure, type StepJournal } from '../scheduled';
import { ulid } from 'ulid';
import { verifyScheduledBackup } from './backup';
import { editReceipts } from './mutation';
import { effectCommitted, scheduledEffect, type RecordEffect } from './scheduledEffects';
import { releaseRecovery, verifiedCapture } from './releaseRecovery';
import { retireSessionGeneration } from './sessionShare';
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
const generation = z.string().regex(/^[a-f0-9]{64}$/);
const deployment = z.object({
  apiVersion: id,
  sharingMode: z.enum(['off', 'on']),
  generation: generation.optional(),
});
const settingsAttempt = z.strictObject({ releaseId: id, openingId: id });
const opening = z.object({
  openingId: id,
  state: z.enum(['requested', 'draining', 'held', 'confirmed', 'released']),
  outcome: z.enum(['open', 'blocked']).optional(),
});
type Deployment = z.infer<typeof deployment>;
const claim = z.object({
  intent: z.object({
    target: id,
    releaseId: id,
    intended: deployment,
    starting: z.object({ apiVersion: id }).optional(),
    signingGeneration: generation.optional(),
    schema: z.enum(['0003', '0004']).optional(),
  }),
  previousGeneration: generation.optional(),
  opening: opening.optional(),
  capture: z.object({ pauseId: id }).optional(),
  initialCutover: z.literal(true).optional(),
  legacyInquiry: z
    .strictObject({ pauseId: id, expiresAt: z.iso.datetime({ precision: 3 }).nullable() })
    .optional(),
  signing: z
    .object({ approved: generation, retired: z.array(generation), pending: generation.optional() })
    .optional(),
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
  progress: z
    .strictObject({
      sequence: z.number().int().positive(),
      pending: scheduledEffect.nullable(),
      backupIssued: z.boolean(),
    })
    .optional(),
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
  private recoveryBusy = false;

  protected utcNow() {
    return Date.now();
  }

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
    if (kind === 'settings' && this.ctx.storage.kv.get('settingsHold') !== undefined) return null;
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
    if (this.recoveryBusy) return refuse(409);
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
    if (route === 'release/settings/hold' || route === 'release/settings/release') {
      const attempt = settingsAttempt.safeParse(body);
      if (!attempt.success) return refuse(400);
      const { openingId } = attempt.data;
      const slot = current.opening;
      if (!owner || current.intent.schema !== '0004' || slot?.openingId !== openingId)
        return refuse(409);
      const held = kv.get('settingsHold');
      if (held !== undefined) {
        const active = settingsAttempt.parse(held);
        if (active.releaseId !== releaseId || active.openingId !== openingId) return refuse(409);
      }
      // A coordinator operation owns both the hold and the corresponding
      // claim transition. No external I/O can interleave with admission.
      const release = route.endsWith('/release');
      if (release) {
        if (slot.state === 'released' && held === undefined)
          return { status: 200, body: attempt.data };
        if (
          slot.state !== 'confirmed' ||
          !slot.outcome ||
          current.phase !== (slot.outcome === 'open' ? 'open' : 'block')
        )
          return refuse(409);
        if (held === undefined) return refuse(503);
      } else {
        if (
          paused ||
          current.phase !== 'resume' ||
          !['requested', 'draining', 'held'].includes(slot.state)
        )
          return refuse(409);
        if ((slot.state === 'requested') !== (held === undefined)) return refuse(503);
      }
      const draining = !release && this.writes().some((item) => item.kind === 'settings');
      const next = release ? 'released' : draining ? 'draining' : 'held';
      if (next !== slot.state) {
        const value = JSON.parse(owner.value);
        value.opening.state = next;
        this.ctx.storage.transactionSync(() => {
          if (release) kv.delete('settingsHold');
          else kv.put('settingsHold', attempt.data);
          kv.put('release/' + target + '/owner', {
            version: crypto.randomUUID(),
            value: JSON.stringify(value),
          });
        });
      }
      return { status: draining ? 202 : 200, body: attempt.data };
    }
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
      for (const effect of completed)
        if (!(await verifyStep(this.env, runId, effect))) return refuse(503);
      const progress = saved.data.progress;
      let finished = completed.length;
      if (step) {
        if (
          progress?.pending &&
          !(await effectCommitted(
            this.env,
            progress.pending,
            [runId, step, progress.sequence].join('-'),
          ))
        )
          return refuse(503);
        if (
          progress?.backupIssued &&
          (step !== 'backup' || !(await verifyScheduledBackup(this.env, runId)))
        )
          return refuse(503);
        if (await verifyStep(this.env, runId, step)) finished++;
        else if (!progress) return refuse(503);
      } else if (progress) return refuse(503);
      if (
        this.admission()?.pauseId !== pauseId ||
        this.readRelease('release/' + target + '/owner')?.version !== owner?.version
      )
        return refuse(409);
      const settled = kv.get<string>(key);
      if (settled) return { status: 200, body: { runId, disposition: settled } };
      if (JSON.stringify(journal.parse(kv.get(runKey))) !== JSON.stringify(saved.data))
        return refuse(409);
      const disposition = finished === count ? 'completed' : 'cancelled';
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
      // Never infer the outcome of an external effect from a missing audit.
      if (entry.kind !== 'client-edit' && entry.kind !== 'settings') return refuse(503);
      const receipt = editReceipts[entry.kind];
      kv.put('settling/' + operationId, true);
      const primary = this.env.DB.withSession('first-primary');
      const [, proof] = await primary.batch<{ action: string; outcome: string }>([
        primary
          .prepare(
            "INSERT INTO audit_events (id,actor,action,outcome,request_id) VALUES (?1,'system',?2,'error',?1) ON CONFLICT(id) DO NOTHING",
          )
          .bind(operationId, receipt.cancelled),
        primary
          .prepare('SELECT action,outcome FROM audit_events WHERE id=?1 AND request_id=?1')
          .bind(operationId),
      ]);
      const row = proof?.results[0];
      const disposition =
        row?.action === receipt.saved && row.outcome === 'ok'
          ? 'completed'
          : row?.outcome === 'error' &&
              (row.action === receipt.cancelled || row.action === receipt.saved)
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
    if (
      route === 'recovery/capture/copy' ||
      route === 'recovery/capture/verify' ||
      route === 'recovery/rollback'
    ) {
      if (!owner || !deployed || !pauseId) return refuse(503);
      const key = 'release/' + target + '/owner';
      this.recoveryBusy = true;
      try {
        return await releaseRecovery(
          this.env,
          route,
          body,
          JSON.parse(owner.value),
          paused,
          deployed.apiVersion,
          (value) => kv.put(key, { version: crypto.randomUUID(), value: JSON.stringify(value) }),
        );
      } finally {
        this.recoveryBusy = false;
      }
    }
    if (owner) {
      const point = JSON.parse(owner.value).capture;
      const protectedResume = route === 'schedules/resume' && current.intent.schema !== undefined;
      if ((protectedResume || route === 'release/retire') && paused.captureState !== 'finished')
        return refuse(409);
      if (
        (protectedResume || route === 'release/retire' || route === 'recovery/capture/finish') &&
        !verifiedCapture(point, releaseId, paused.pauseId)
      )
        return refuse(409);
      if (
        route === 'schedules/resume' &&
        point?.rollbackStage &&
        point.rollbackStage !== 'finished'
      )
        return refuse(409);
    }
    if (current.initialCutover && route === 'schedules/resume') {
      if (!current.legacyInquiry) return refuse(503);
      const { expiresAt } = current.legacyInquiry;
      if (expiresAt && this.utcNow() < Date.parse(expiresAt)) return refuse(409);
    }
    if (
      route === 'release/retire' ||
      (route === 'schedules/resume' && current.intent.schema === '0004')
    ) {
      const { signing } = current;
      if (
        !owner ||
        !signing ||
        current.intent.schema !== '0004' ||
        signing.retired.includes(signing.approved) ||
        (signing.pending && !signing.retired.includes(signing.pending))
      )
        return refuse(503);
      if (route === 'release/retire') {
        // Retirement is performed on the outgoing API, before deployment.
        // Pin even an idempotent retry to that version and generation.
        const outgoing = current.previousGeneration;
        if (!deployed?.generation || !outgoing || !current.intent.starting) return refuse(503);
        if (
          current.phase !== 'capture' ||
          deployed.apiVersion !== current.intent.starting.apiVersion ||
          deployed.generation !== outgoing ||
          current.intent.signingGeneration !== signing.approved ||
          !signing.retired.includes(outgoing) ||
          (signing.pending && signing.pending !== outgoing)
        )
          return refuse(409);
        if (signing.pending)
          await retireSessionGeneration(this.env.DB, signing.pending, new Date());
      } else {
        if (!deployed?.generation) return refuse(503);
        if (signing.pending || deployed.generation !== signing.approved) return refuse(409);
      }
      // Recheck the primary even on a retry or a restored database. A later
      // restore must not revive credentials covered by an earlier receipt.
      const remaining = await this.env.DB.withSession('first-primary')
        .prepare(
          `SELECT count(*) AS n FROM client_session_links l WHERE l.generation_id<>?
          AND (l.retired_at IS NULL OR l.token_hash IS NOT NULL OR l.recipient_hash IS NOT NULL
          OR EXISTS (SELECT 1 FROM client_session_codes WHERE link_id=l.id)
          OR EXISTS (SELECT 1 FROM client_session_grants WHERE link_id=l.id))`,
        )
        .bind(signing.approved)
        .first<number>('n');
      if (remaining !== 0) return refuse(503);
      const key = 'release/' + target + '/owner';
      if (this.admission()?.pauseId !== pauseId || this.readRelease(key)?.version !== owner.version)
        return refuse(409);
      if (route === 'release/retire') {
        if (signing.pending) {
          const value = JSON.parse(owner.value);
          delete value.signing.pending;
          kv.put(key, { version: crypto.randomUUID(), value: JSON.stringify(value) });
        }
        return { status: 200, body: { releaseId, pauseId, remaining } };
      }
    }
    if (route === 'recovery/capture/begin' || route === 'recovery/capture/finish') {
      const begin = route.endsWith('begin');
      // The first coordinator record can exist before R2 has acknowledged
      // handoff. Only its owner can reserve that staged API's first capture.
      if (begin && current.phase === 'deploy-api' && current.capture?.pauseId !== pauseId)
        return refuse(409);
      if (!begin && paused.captureState === 'idle') return refuse(409);
      if (current.initialCutover && !current.legacyInquiry) {
        if (!owner || !begin || paused.captureState !== 'idle') return refuse(503);
        // Legacy and V1 hash different inputs. Save only the last deadline
        // outside D1 before migration, even if a later restore clears claims.
        const last = await this.env.DB.withSession('first-primary')
          .prepare(
            `SELECT max(expires_at) AS expiresAt,
            count(*) FILTER (WHERE strftime('%Y-%m-%dT%H:%M:%fZ',expires_at) IS NOT expires_at) AS invalid
           FROM inquiry_dedupe`,
          )
          .first();
        const parsed = z
          .object({ expiresAt: z.iso.datetime({ precision: 3 }).nullable(), invalid: z.literal(0) })
          .safeParse(last);
        if (!parsed.success) return refuse(503);
        const key = 'release/' + target + '/owner';
        if (
          this.readRelease(key)?.version !== owner.version ||
          this.admission()?.pauseId !== pauseId
        )
          return refuse(409);
        const value = JSON.parse(owner.value);
        value.legacyInquiry = { pauseId, expiresAt: parsed.data.expiresAt };
        kv.put(key, { version: crypto.randomUUID(), value: JSON.stringify(value) });
      }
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

  releasePause(releaseId: string) {
    const pause = this.admission();
    if (!pause || pause.releaseId !== releaseId || this.recoveryBusy) return null;
    return this.snapshot(true);
  }

  readRelease(key: string) {
    if (!/^release\/[a-zA-Z0-9_-]{1,128}\/owner$/.test(key)) throw Error('invalid_release_key');
    return this.ctx.storage.kv.get<OwnerRecord>(key) ?? null;
  }

  writeRelease(key: string, previous: string | null, value: string, requireOpen = false) {
    if (this.recoveryBusy) return false;
    return this.ctx.storage.transactionSync(() => {
      if (requireOpen && this.admission()) return false;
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
    const key = 'scheduled/' + runId;
    const kv = this.ctx.storage.kv;
    // Only one provider mutation can be in flight. A lost reply leaves its
    // claim intact, including when the error handler tries to publish status.
    const recordEffect: RecordEffect = async (effect, dispatch) => {
      const current = kv.get<Run & z.infer<typeof journal>>(key);
      if (!current || current.state !== 'active' || !current.step || current.progress?.pending)
        throw Error('scheduled_effect_unavailable');
      const progress = {
        sequence: (current.progress?.sequence ?? 0) + 1,
        pending: effect,
        backupIssued:
          current.progress?.backupIssued === true ||
          (effect.kind === 'put' && effect.key === current.backup),
      };
      kv.put(key, { ...current, progress });
      const result = await dispatch([runId, current.step, progress.sequence].join('-'));
      // A replacement runner can settle a verified effect while its original
      // reply is in flight. Never resurrect the run or issue the next write.
      const after = kv.get<Run & z.infer<typeof journal>>(key);
      if (!after || after.progress?.sequence !== progress.sequence || after.step !== current.step)
        throw Error('scheduled_effect_settled');
      kv.put(key, { ...current, progress: { ...progress, pending: null } });
      return result;
    };
    await runScheduled(cron, { ...this.env, recordEffect }, productionRuntime, step, runId);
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
