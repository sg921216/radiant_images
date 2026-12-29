import { z } from '../packages/shared/src/validation';
import { sharingProof } from './release-probe';
import { drained } from './release-capture';
import {
  findDuplicatePageDescriptions,
  marketingPageSchema,
  pageDescriptionsSchema,
} from '../packages/shared/src/schemas/siteContent';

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
const serving = deployment.strip().extend({
  target: id,
  releaseId: id,
  apiBlocked: z.literal(true),
  webBlocked: z.literal(true),
  signingGeneration: digest.optional(),
});
const running = z.object({
  state: z.literal('running'),
  pauseId: z.null(),
  captureState: z.literal('idle'),
  writes: z.object({ state: z.literal('open') }),
});
export const releaseIntent = z.strictObject({
  target: id,
  releaseId: id,
  operation: z.enum(['first-install', 'publish-bounded-001', 'promote', 'activate-sharing']),
  schema: z.enum(['0003', '0004']),
  signingGeneration: digest.optional(),
  starting: versions,
  intended: deployment,
});
export type ReleaseIntent = z.infer<typeof releaseIntent>;
const service = z.enum(['api', 'web', 'recovery']);
const uploadTag = z.string().regex(/^[a-f0-9]{32}$/);
const ticket = z.strictObject({ tag: uploadTag, version: z.uuid().optional() });
const rotation = z.strictObject({
  scope: digest,
  uploads: z.partialRecord(service, ticket),
});
const rotationRequest = z.strictObject({
  releaseId: id,
  plan: releaseIntent,
  prior: deployment,
  scope: digest,
});
const rotationEffect = z.enum(['block', 'deploy-api', 'deploy-web', 'recover-web', 'rollback']);
export const rotationCommand = z.discriminatedUnion('action', [
  rotationRequest.extend({ action: z.literal('claim') }),
  rotationRequest.extend({ action: z.literal('status') }),
  rotationRequest.extend({ action: z.literal('reserve'), service }),
  rotationRequest.extend({ action: z.literal('bind'), service, tag: uploadTag, version: z.uuid() }),
  rotationRequest.extend({ action: z.literal('begin'), effect: rotationEffect }),
  rotationRequest.extend({ action: z.literal('complete'), effect: rotationEffect, token: id }),
]);
export class ReleaseConflict extends Error {}
export const releaseSchedules = ['*/5 * * * *', '0 3 * * *'] as const;

export type ReadDescriptions = (scope: {
  releaseId: string;
  target: string;
  pauseId: string;
  pair: ReleaseIntent['intended'];
}) => Promise<{ defaults: unknown; overrides: unknown }>;

const publication = z.object({
  defaults: pageDescriptionsSchema.refine((copy) => Object.values(copy).every(Boolean)),
  overrides: z.partialRecord(marketingPageSchema, pageDescriptionsSchema.valueType),
});
export function checkDescriptions(input: unknown) {
  const parsed = publication.safeParse(input);
  if (!parsed.success) throw Error('Incomplete release descriptions');
  const conflicts = findDuplicatePageDescriptions(parsed.data.defaults, parsed.data.overrides);
  if (conflicts.length)
    throw Error(
      'Duplicate page descriptions: ' + conflicts.map((group) => group.join(', ')).join(' / '),
    );
}

const action = z.enum([
  'block',
  'triggers',
  'deploy-api',
  'deploy-web',
  'recover-web',
  'capture',
  'migrate',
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
const recovery = z.strictObject({
  pair: deployment,
  excludedKeys: z.array(z.string().min(1)),
  signingGeneration: digest.optional(),
  strategy: z.enum(['code', 'repair', 'backup', 'bookmark']).optional(),
  sourcePauseId: id.optional(),
});
const signing = z
  .strictObject({ approved: digest, retired: z.array(digest), pending: digest.optional() })
  .refine((s) => !s.retired.includes(s.approved) && (!s.pending || s.retired.includes(s.pending)));
const probe = deployment
  .extend({
    signingGeneration: digest,
    target: id,
    releaseId: id,
    pauseId: id,
    checkedAt: z.iso.datetime({ precision: 3 }),
    webBlocked: z.literal(true),
    apiBlocked: z.literal(true),
  })
  .and(sharingProof);
const opening = z.strictObject({
  openingId: id,
  state: z.enum(['requested', 'draining', 'held', 'confirmed', 'released']),
  outcome: z.enum(['open', 'blocked']).optional(),
});
const delivery = deployment.strip().extend({
  releaseId: id,
  senderProfileId: digest,
  destinationProfileId: digest,
  inquiryRunId: id,
  verificationRunId: id.optional(),
  deliveryDigest: digest.optional(),
  apiBlocked: z.literal(true),
  webBlocked: z.literal(true),
});
const clearanceScope = z.strictObject({
  releaseId: id,
  pauseId: id,
  keys: z.array(z.string().min(1)),
});
const clearanceTime = z.iso.datetime({ precision: 3 });
const verifiedScope = clearanceScope.extend({
  allVariants: z.literal(true),
  verifiedAt: clearanceTime,
});
const clearance = z.discriminatedUnion('method', [
  verifiedScope.extend({ method: z.literal('purged') }),
  verifiedScope.extend({
    method: z.literal('expired'),
    lastPossibleFillAt: clearanceTime,
    maximumLifetimeMs: z.int().nonnegative(),
  }),
]);
const promotionRequest = rotationRequest.extend({ schema: z.enum(['0003', '0004']) });
export type Promotion = z.infer<typeof promotionRequest>;
const promotionEffect = z.enum([
  'block',
  'migrate',
  'deploy-api',
  'deploy-web',
  'rollback',
  'recover-web',
  'resume',
  'open',
]);
export const promotionCommand = z.discriminatedUnion('action', [
  promotionRequest.extend({ action: z.literal('claim') }),
  promotionRequest.extend({ action: z.literal('status') }),
  promotionRequest.extend({ action: z.literal('reserve'), service }),
  promotionRequest.extend({
    action: z.literal('bind'),
    service,
    tag: uploadTag,
    version: z.uuid(),
  }),
  promotionRequest.extend({
    action: z.literal('begin'),
    effect: promotionEffect,
    pauseId: id.optional(),
    bookmark: z.string().min(1).max(256).optional(),
    defaults: publication.shape.defaults.optional(),
    openingId: id.optional(),
    probe: probe.optional(),
    delivery: delivery.optional(),
  }),
  promotionRequest.extend({
    action: z.literal('complete'),
    effect: promotionEffect,
    token: z.uuid(),
  }),
  promotionRequest.extend({ action: z.literal('opening') }),
  promotionRequest.extend({ action: z.literal('reject-api'), token: z.uuid() }),
  promotionRequest.extend({
    action: z.literal('reclosed'),
    token: z.uuid(),
    openingId: z.uuid(),
    apiBlocked: z.literal(true),
    webBlocked: z.literal(true),
  }),
  promotionRequest.extend({
    action: z.literal('confirm'),
    openingId: id,
    external: z.union([
      result,
      z.strictObject({ target: id, apiBlocked: z.literal(true), webBlocked: z.literal(true) }),
    ]),
  }),
  promotionRequest.extend({ action: z.literal('finish'), result }),
]);
const record = z.strictObject({
  intent: releaseIntent,
  rotation: rotation.optional(),
  promotion: rotation.extend({ rejectedApi: z.literal(true).optional() }).optional(),
  webUpload: z
    .strictObject({
      tag: z.string().regex(/^[a-f0-9]{32}$/),
      scope: digest,
      version: z.uuid().optional(),
    })
    .optional(),
  clearedAt: z.iso.datetime({ precision: 3 }).optional(),
  blockedAt: clearanceTime.optional(),
  signing: signing.optional(),
  previous: deployment.optional(),
  previousGeneration: digest.optional(),
  initialCutover: z.literal(true).optional(),
  legacyInquiry: z
    .strictObject({ pauseId: id, expiresAt: z.iso.datetime({ precision: 3 }).nullable() })
    .optional(),
  phase: z.enum(['claimed', ...action.options, 'finished']),
  legacy: legacyWork.optional(),
  schedules: z.tuple([z.literal(releaseSchedules[0]), z.literal(releaseSchedules[1])]).optional(),
  disabledAt: z.iso.datetime().optional(),
  capture: z
    .strictObject({
      pauseId: id,
      releaseId: id.optional(),
      runId: z.ulid().optional(),
      backup: z
        .string()
        .regex(/^backups\/[0-9A-HJKMNP-TV-Z]{26}\.json$/)
        .optional(),
      generation: z.number().int().nonnegative().optional(),
      checksum: digest.optional(),
      bookmark: z.string().min(1).max(256).optional(),
      rollbackStage: z
        .enum(['preparing', 'prepared', 'restoring', 'restored', 'finishing', 'finished'])
        .optional(),
    })
    .optional(),
  writeResume: z.strictObject({ releaseId: id, pauseId: id }).optional(),
  resumeAt: z.iso.datetime().optional(),
  probe: probe.optional(),
  opening: opening.optional(),
  delivery: delivery.optional(),
  recovery: recovery.optional(),
  // Read historical records without accepting their untimed proof for a new opening.
  clearance: z
    .union([clearance, clearanceScope.extend({ method: z.enum(['purged', 'expired']) })])
    .optional(),
  pending: z.strictObject({ action, token: id }).nullable(),
  openedAt: z.iso.datetime().optional(),
  finished: z.strictObject({ at: z.iso.datetime(), result }).optional(),
});
type State = z.infer<typeof record>;
const marker = z.strictObject({ coordinator: z.literal(true), target: id, releaseId: id });
const same = (a: ReleaseIntent, b: ReleaseIntent) => JSON.stringify(a) === JSON.stringify(b);
const now = () => new Date().toISOString();

function verifiedClearance(state: State, input: unknown, through: string) {
  const proof = clearance.safeParse(input);
  // A runner upgraded mid-closure can verify again under the existing resume hold.
  const blockedAt = state.blockedAt ?? state.resumeAt;
  if (!proof.success || !blockedAt) throw Error('Missing derivative cache clearance');
  const verified = proof.data;
  const keys = new Set(verified.keys);
  const at = Date.parse(verified.verifiedAt);
  if (
    verified.releaseId !== state.intent.releaseId ||
    verified.pauseId !== state.writeResume?.pauseId ||
    at < Date.parse(blockedAt) ||
    at > Date.parse(through) ||
    (verified.method === 'expired' &&
      at - Date.parse(verified.lastPossibleFillAt) < verified.maximumLifetimeMs) ||
    state.recovery?.excludedKeys.some((key) => !keys.has(key))
  )
    throw Error('Incomplete derivative cache clearance');
  return verified;
}

export class ReleaseOwner {
  private readonly key: string;
  private readonly plan: ReleaseIntent;
  constructor(
    private initial: ReleaseStore,
    private coordinator: ReleaseStore,
    plan: ReleaseIntent,
    private readonly readDescriptions?: ReadDescriptions,
  ) {
    this.plan = releaseIntent.parse(plan);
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
      const state = record.parse(JSON.parse(active.value));
      // Successor claims keep the original installation marker. The first
      // claim itself must match the release that transferred it.
      if (state.legacy && state.intent.releaseId !== handed.data.releaseId)
        throw new ReleaseConflict('Incorrect installation marker');
      return {
        store: this.coordinator,
        version: active.version,
        state,
      };
    }
    return { store: this.initial, version: row.version, state: record.parse(parsed) };
  }

  private async save(store: ReleaseStore, version: string | null, state: State) {
    if (!(await store.write(this.key, version, JSON.stringify(record.parse(state)))))
      throw Error('Concurrent release transition');
  }

  async claim(
    original: boolean,
    webUpload?: State['webUpload'],
    rotate?: {
      scope: string;
      prior: ReleaseIntent['intended'];
      generation: string;
    },
    promotion?: Promotion,
  ) {
    const row = await this.read();
    if (
      promotion &&
      (!row ||
        row.store !== this.coordinator ||
        row.state.phase !== 'finished' ||
        row.state.intent.schema !== promotion.schema ||
        (promotion.schema === '0004' &&
          row.state.signing?.approved !== this.plan.signingGeneration) ||
        JSON.stringify(row.state.recovery?.pair ?? row.state.intent.intended) !==
          JSON.stringify(promotion.prior))
    )
      throw new ReleaseConflict('Promotion requires the verified prior deployment');
    if (
      rotate &&
      (!row ||
        row.store !== this.coordinator ||
        row.state.phase !== 'finished' ||
        row.state.intent.schema !== '0004' ||
        row.state.signing?.approved !== rotate.generation ||
        rotate.generation === this.plan.signingGeneration ||
        JSON.stringify(row.state.recovery?.pair ?? row.state.intent.intended) !==
          JSON.stringify(rotate.prior))
    )
      throw new ReleaseConflict('Rotation requires the verified prior deployment');
    if (row && row.state.intent.target !== this.plan.target) throw Error('Wrong target');
    if (
      webUpload &&
      (!row ||
        row.store !== this.coordinator ||
        row.state.phase !== 'finished' ||
        row.state.intent.schema !== '0003' ||
        this.plan.operation !== 'publish-bounded-001' ||
        this.plan.schema !== '0003' ||
        this.plan.intended.sharingMode !== 'off' ||
        this.plan.intended.api !== (row.state.recovery?.pair ?? row.state.intent.intended).api ||
        JSON.stringify(versions.parse(this.plan.starting)) !==
          JSON.stringify(versions.strip().parse(this.plan.intended)))
    )
      throw new ReleaseConflict('Expected the qualified 001 deployment');
    if (row && row.state.phase !== 'finished') {
      if (!same(row.state.intent, this.plan)) throw Error('Another release owns this target');
      return;
    }
    let previous: State['previous'];
    let keys: State['signing'];
    if (row) {
      previous = row.state.recovery?.pair ?? row.state.intent.intended;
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
      if (this.plan.schema === '0004') {
        const prior = row.state.signing;
        const approved = this.plan.signingGeneration;
        if (
          !approved ||
          (row.state.intent.schema === '0004' && !prior) ||
          prior?.pending ||
          prior?.retired.includes(approved)
        )
          throw Error('Missing or retired signing generation');
        const rotate = prior && prior.approved !== approved;
        if (rotate && this.plan.operation !== 'promote')
          throw Error('Mode change cannot rotate a key');
        keys = rotate
          ? { approved, retired: [...prior.retired, prior.approved], pending: prior.approved }
          : { approved, retired: prior?.retired ?? [] };
      }
      const suspend = previous.sharingMode === 'on' && next.sharingMode === 'off';
      if (this.plan.operation === 'activate-sharing' || suspend) {
        if (
          this.plan.schema !== '0004' ||
          row.state.intent.schema !== '0004' ||
          (suspend ? this.plan.operation !== 'promote' : previous.sharingMode !== 'off') ||
          this.plan.signingGeneration !== row.state.signing?.approved ||
          next.apiVersion === previous.apiVersion ||
          next.sharingMode === previous.sharingMode ||
          previous.api !== next.api ||
          previous.web !== next.web ||
          previous.assets !== next.assets ||
          previous.webVersion !== next.webVersion
        )
          throw Error('A mode change must preserve the verified production pair');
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
      ...(rotate && { rotation: { scope: rotate.scope, uploads: {} } }),
      ...(promotion && { promotion: { scope: promotion.scope, uploads: {} } }),
      ...(webUpload && { webUpload }),
      ...(keys && { signing: keys, previous, previousGeneration: row?.state.signing?.approved }),
      ...(this.plan.schema === '0004' &&
        row?.state.intent.schema === '0003' && { initialCutover: true }),
      phase: 'claimed',
      pending: null,
    });
  }

  // Reserve each inactive upload once before the provider allocates a version.
  // The operator can only bind those IDs, never replace stored manifests or keys.
  private async allocate(
    row: { store: ReleaseStore; version: string; state: State },
    uploads: z.infer<typeof rotation>['uploads'],
    command: Extract<z.infer<typeof rotationCommand>, { action: 'reserve' | 'bind' }>,
  ) {
    const { state, store, version } = row;
    const repair = state.promotion && command.service === 'recovery';
    if (state.phase !== (repair ? 'capture' : 'claimed') || state.pending)
      throw new ReleaseConflict('Staging closed');
    const issued = uploads[command.service];
    if (command.action === 'reserve') {
      if (issued) return { ...issued, upload: false };
      const tag = crypto.randomUUID().replaceAll('-', '');
      uploads[command.service] = { tag };
      await this.save(store, version, state);
      return { tag, upload: true };
    }
    if (
      !issued ||
      issued.tag !== command.tag ||
      Object.values(this.plan.starting).includes(command.version) ||
      (issued.version && issued.version !== command.version) ||
      Object.values(uploads).some((other) => other !== issued && other.version === command.version)
    )
      throw new ReleaseConflict('Invalid upload reservation');
    issued.version = command.version;
    if (command.service === 'api') state.intent.intended.apiVersion = command.version;
    if (command.service === 'web') state.intent.intended.webVersion = command.version;
    await this.save(store, version, state);
    return { ...issued, upload: false };
  }

  async promote(
    command: z.infer<typeof promotionCommand>,
    runtime: {
      apiVersion: string;
      sharingMode: string;
      generation: string;
      delivery: string | undefined;
      original: boolean;
    },
  ) {
    const { action, prior, plan, scope, schema } = command;
    const reject = (): never => {
      throw new ReleaseConflict('Unverified promotion');
    };
    const modeOnly = prior.sharingMode !== plan.intended.sharingMode;
    const activation = modeOnly && plan.intended.sharingMode === 'on';
    if (
      plan.schema !== '0004' ||
      plan.operation !== (activation ? 'activate-sharing' : 'promote') ||
      plan.starting.apiVersion !== prior.apiVersion ||
      plan.starting.webVersion !== prior.webVersion ||
      plan.intended.apiVersion !== 'pending-api' ||
      plan.intended.webVersion !== (modeOnly ? prior.webVersion : 'pending-web') ||
      runtime.generation !== plan.signingGeneration ||
      (schema === '0003' && (modeOnly || prior.sharingMode !== 'off')) ||
      (modeOnly &&
        (plan.intended.api !== prior.api ||
          plan.intended.web !== prior.web ||
          plan.intended.assets !== prior.assets))
    )
      return reject();
    let row = await this.read();
    const previous = runtime.apiVersion === prior.apiVersion;
    const current = previous ? prior : plan.intended;
    if (runtime.original !== (schema === '0003' && previous)) return reject();
    const mismatch =
      runtime.sharingMode !== current.sharingMode ||
      (runtime.sharingMode === 'on' && runtime.delivery !== current.api);
    if (previous && mismatch) return reject();
    if (action === 'claim' && row?.state.phase === 'finished') {
      if (!previous || row.state.intent.releaseId === plan.releaseId) return reject();
      await this.claim(false, undefined, undefined, command);
      row = await this.read();
    }
    if (!row || row.store !== this.coordinator) return reject();
    const { state } = row;
    if (
      !state.promotion ||
      state.promotion.scope !== scope ||
      !!state.initialCutover !== (schema === '0003') ||
      JSON.stringify(state.previous) !== JSON.stringify(prior)
    )
      return reject();
    const { uploads } = state.promotion;
    const intended = {
      ...plan.intended,
      apiVersion: uploads.api?.version ?? 'pending-api',
      webVersion: uploads.web?.version ?? plan.intended.webVersion,
    };
    if (
      !same(state.intent, { ...plan, intended }) ||
      (!previous &&
        runtime.apiVersion !== uploads.api?.version &&
        !(
          state.recovery?.strategy === 'repair' && runtime.apiVersion === uploads.recovery?.version
        ))
    )
      return reject();
    if (action === 'reserve' || action === 'bind') {
      if (command.service === 'recovery') {
        if (
          !state.initialCutover ||
          previous ||
          mismatch ||
          state.recovery ||
          !state.writeResume ||
          !state.capture ||
          state.writeResume.pauseId === state.capture.pauseId
        )
          return reject();
        return this.allocate(row, uploads, command);
      }
      if (!previous || (modeOnly && command.service === 'web')) return reject();
      return this.allocate(row, uploads, command);
    }
    const status = (s: State) => ({
      phase: s.phase,
      pending: s.pending,
      uploads: s.promotion!.uploads,
      pauseId: s.capture?.pauseId,
      opening: s.opening,
      recovered: !!s.recovery && s.pending?.action !== 'rollback',
      admitted: !!s.writeResume,
      expiresAt: s.legacyInquiry?.expiresAt,
    });
    if (action === 'status') return status(state);
    // A confirmed version with the wrong flag cannot resume. Keep it
    // under the same closure and permit only a return to the prior API.
    if (action === 'reject-api') {
      if (
        schema !== '0004' ||
        previous ||
        state.pending?.action !== 'deploy-api' ||
        state.pending.token !== command.token ||
        state.writeResume ||
        state.phase !== 'capture'
      )
        return reject();
      state.promotion.rejectedApi = true;
      state.phase = 'deploy-api';
      state.pending = null;
      await this.save(row.store, row.version, state);
      return status(state);
    }
    if (
      !previous &&
      (mismatch || state.promotion.rejectedApi) &&
      !(command.action === 'begin' && command.effect === 'rollback' && !state.writeResume)
    )
      return reject();
    if (action === 'claim') return status(state);
    if (state.phase === 'finished' || !uploads.api?.version || (!modeOnly && !uploads.web?.version))
      return reject();
    const bound = new ReleaseOwner(
      this.initial,
      this.coordinator,
      state.intent,
      this.readDescriptions,
    );
    const serving = state.recovery?.pair ?? intended;
    if (action === 'begin' || action === 'complete') {
      const { effect } = command;
      const begin = action === 'begin';
      const repair = state.initialCutover && uploads.recovery?.version;
      if (effect === 'resume' && uploads.recovery && !state.recovery) return reject();
      const expected = {
        block: state.phase === 'claimed' ? prior : serving,
        migrate: prior,
        'deploy-api': begin ? prior : intended,
        'deploy-web': intended,
        'recover-web': intended,
        rollback: begin ? intended : serving,
        resume: serving,
        open: serving,
      };
      if (runtime.apiVersion !== expected[effect].apiVersion) return reject();
      if (!begin) await bound.complete(effect, command.token);
      else if (effect === 'migrate') {
        if (
          !state.initialCutover ||
          state.phase !== 'capture' ||
          state.pending ||
          state.writeResume ||
          !state.capture?.bookmark ||
          command.bookmark !== state.capture.bookmark ||
          state.legacyInquiry?.pauseId !== state.capture.pauseId
        )
          return reject();
        await this.save(row.store, row.version, {
          ...state,
          pending: { action: effect, token: crypto.randomUUID() },
        });
      } else {
        if (effect === 'deploy-web' && state.phase !== 'deploy-api') return reject();
        if (
          effect === 'rollback' &&
          (state.recovery ||
            (repair
              ? state.phase !== 'capture' || !state.writeResume
              : schema !== '0004' ||
                !(
                  state.phase === 'deploy-api' ||
                  state.phase === 'recover-web' ||
                  (state.phase === 'capture' && state.writeResume && modeOnly)
                )))
        )
          return reject();
        await bound.begin(
          effect,
          effect === 'rollback'
            ? {
                pair: repair ? { ...intended, apiVersion: repair } : prior,
                excludedKeys: [],
                strategy: repair ? 'repair' : 'code',
                sourcePauseId: state.capture?.pauseId,
                signingGeneration: plan.signingGeneration,
              }
            : command,
        );
      }
    } else {
      if (runtime.apiVersion !== serving.apiVersion) return reject();
      if (command.action === 'reclosed') {
        if (
          state.phase !== 'resume' ||
          state.pending?.action !== 'open' ||
          state.pending.token !== command.token ||
          state.opening?.state !== 'held' ||
          state.opening.openingId !== command.openingId
        )
          return reject();
        await this.save(row.store, row.version, {
          ...state,
          phase: 'block',
          blockedAt: now(),
          pending: null,
        });
      }
      if (action === 'opening') await bound.beginOpening();
      if (action === 'confirm') await bound.confirmOpening(command.openingId, command.external);
      if (action === 'finish') await bound.finish(command.result);
    }
    const saved = await this.read();
    if (!saved || !same(saved.state.intent, state.intent)) return reject();
    return status(saved.state);
  }

  async rotate(
    command: z.infer<typeof rotationCommand>,
    runtime: {
      apiVersion: string;
      sharingMode: string;
      generation: string;
      delivery: string | undefined;
    },
  ) {
    const { action, prior, scope, plan } = command;
    const reject = () => {
      throw new ReleaseConflict('Unverified signing rotation');
    };
    if (
      plan.operation !== 'promote' ||
      plan.schema !== '0004' ||
      !plan.signingGeneration ||
      plan.intended.apiVersion !== 'pending-api' ||
      plan.intended.webVersion !== 'pending-web' ||
      prior.apiVersion !== plan.starting.apiVersion ||
      prior.webVersion !== plan.starting.webVersion ||
      plan.intended.sharingMode !== prior.sharingMode ||
      runtime.sharingMode !== prior.sharingMode
    )
      return reject();
    let row = await this.read();
    if (action === 'claim' && row?.state.phase === 'finished') {
      // A refusal must leave the last verified deployment available for the next claim.
      if (
        runtime.apiVersion !== prior.apiVersion ||
        (runtime.sharingMode === 'on' && runtime.delivery !== prior.api)
      )
        return reject();
      await this.claim(false, undefined, { scope, prior, generation: runtime.generation });
      row = await this.read();
    }
    if (!row || row.store !== this.coordinator || row.state.phase === 'finished') return reject();
    const { state } = row;
    const request = state.rotation;
    if (
      !request ||
      request.scope !== scope ||
      !state.signing ||
      !state.previousGeneration ||
      state.signing.approved !== plan.signingGeneration ||
      JSON.stringify(state.previous) !== JSON.stringify(prior)
    )
      return reject();
    const { uploads } = request;
    const intended = {
      ...plan.intended,
      apiVersion: uploads.api?.version ?? 'pending-api',
      webVersion: uploads.web?.version ?? 'pending-web',
    };
    if (!same(state.intent, { ...plan, intended })) return reject();
    const original = runtime.apiVersion === prior.apiVersion;
    const recovered = runtime.apiVersion === uploads.recovery?.version;
    if (
      runtime.sharingMode === 'on' &&
      runtime.delivery !== (original || recovered ? prior.api : intended.api)
    )
      return reject();
    if (
      original
        ? runtime.generation !== state.previousGeneration
        : (!recovered && runtime.apiVersion !== uploads.api?.version) ||
          runtime.generation !== state.signing.approved
    )
      return reject();
    if (action === 'reserve' || action === 'bind') {
      if (!original) return reject();
      return this.allocate(row, uploads, command);
    }
    const bound = new ReleaseOwner(this.initial, this.coordinator, state.intent);
    if (action === 'begin' || action === 'complete') {
      const { effect } = command;
      if (effect !== 'block' && state.signing.pending) return reject();
      if (!uploads.api?.version || !uploads.web?.version || !uploads.recovery?.version)
        return reject();
      const expected = {
        block: prior.apiVersion,
        'deploy-api': action === 'begin' ? prior.apiVersion : intended.apiVersion,
        'deploy-web': intended.apiVersion,
        'recover-web': intended.apiVersion,
        rollback: action === 'begin' ? intended.apiVersion : uploads.recovery.version,
      };
      if (runtime.apiVersion !== expected[effect]) return reject();
      if (action === 'begin') {
        if (effect === 'deploy-web' && state.phase !== 'deploy-api') return reject();
        if (
          effect === 'rollback' &&
          !['deploy-api', 'recover-web', 'capture'].includes(state.phase)
        )
          return reject();
        await bound.begin(
          effect,
          effect === 'rollback'
            ? {
                pair: { ...prior, apiVersion: uploads.recovery.version },
                excludedKeys: [],
                strategy: 'code',
                sourcePauseId: state.capture?.pauseId,
                signingGeneration: state.signing.approved,
              }
            : undefined,
        );
      } else await bound.complete(effect, command.token);
    }
    const current = (await bound.owned()).state;
    return {
      phase: current.phase,
      pending: current.pending,
      pauseId: current.capture?.pauseId,
      uploads: current.rotation!.uploads,
      retirementPending: !!current.signing?.pending,
    };
  }

  // The API serving the previously verified pair remains in place. Reserve
  // ownership before uploading, then bind the provider-assigned web ID once.
  async reserveWeb(
    scope: string,
    observedWebVersion: string,
    binding?: { tag: string; webVersion: string },
  ) {
    const row = await this.read();
    if (!row || row.store !== this.coordinator)
      throw new ReleaseConflict('Missing permanent owner');
    const { state, version, store } = row;
    if (
      observedWebVersion !== this.plan.starting.webVersion &&
      (binding ||
        state.intent.releaseId !== this.plan.releaseId ||
        observedWebVersion !== state.webUpload?.version)
    )
      throw new ReleaseConflict('Serving web version changed');
    if (state.phase === 'finished' && !binding && state.intent.releaseId !== this.plan.releaseId) {
      const tag = crypto.randomUUID().replaceAll('-', '');
      await this.claim(false, { tag, scope });
      return { tag, upload: true };
    }
    const ticket = state.webUpload;
    const original = {
      ...state.intent,
      intended: { ...state.intent.intended, webVersion: state.intent.starting.webVersion },
    };
    if (!ticket || ticket.scope !== scope || !same(original, this.plan))
      throw new ReleaseConflict('Conflicting web upload');
    if (binding) {
      if (
        binding.tag !== ticket.tag ||
        state.phase !== 'claimed' ||
        state.pending ||
        Object.values(this.plan.starting).includes(binding.webVersion) ||
        (ticket.version && ticket.version !== binding.webVersion)
      )
        throw new ReleaseConflict('Unexpected web version');
      ticket.version = binding.webVersion;
      state.intent.intended.webVersion = binding.webVersion;
      await this.save(store, version, state);
    }
    return { tag: ticket.tag, upload: false, webVersion: ticket.version };
  }

  async predecessorStatus() {
    const row = await this.read();
    if (
      !row ||
      row.store !== this.coordinator ||
      !same(row.state.intent, this.plan) ||
      (row.state.webUpload && row.state.webUpload.version !== this.plan.intended.webVersion)
    )
      throw new ReleaseConflict('Unverified predecessor ownership');
    const { phase, pending, capture, clearedAt, finished } = row.state;
    return { phase, pending, pauseId: capture?.pauseId, clearedAt, soleFrom: finished?.at };
  }

  async beginPredecessor(
    effect: 'block' | 'deploy-web' | 'resume' | 'open',
    pauseId?: string,
    clearedAt?: string,
  ) {
    const { state } = await this.owned();
    if (
      this.plan.operation !== 'publish-bounded-001' ||
      this.plan.schema !== '0003' ||
      (effect === 'open' &&
        (!clearedAt || !state.resumeAt || clearedAt < state.resumeAt || clearedAt > now()))
    )
      throw new ReleaseConflict('Unverified predecessor transition');
    await this.begin(effect, { pauseId, clearedAt });
  }

  async confirmPredecessor(effect: 'block' | 'deploy-web' | 'resume' | 'open', token: string) {
    if (this.plan.operation !== 'publish-bounded-001' || this.plan.schema !== '0003')
      throw new ReleaseConflict('Unexpected release');
    await this.complete(effect, token);
  }

  async reclosePredecessor(token: string) {
    const { store, state, version } = await this.owned();
    if (
      store !== this.coordinator ||
      this.plan.operation !== 'publish-bounded-001' ||
      this.plan.schema !== '0003' ||
      state.phase !== 'resume' ||
      state.pending?.action !== 'open' ||
      state.pending.token !== token
    )
      throw new ReleaseConflict('Stale predecessor opening');
    // Internal writes may already have resumed. Preserve writeResume so
    // the next capture must use a new pause, even after a lost reply.
    delete state.clearedAt;
    await this.save(store, version, { ...state, phase: 'block', blockedAt: now(), pending: null });
  }

  private async owned() {
    const row = await this.read();
    if (!row || row.state.phase === 'finished' || !same(row.state.intent, this.plan))
      throw new ReleaseConflict('Release owner or manifest mismatch');
    return row;
  }

  // The 001 -> V1 schema transition runs exactly once. After an ambiguous
  // provider reply only a verified 0004 read may complete the intent.
  async migrate(port: {
    control: (route: string, body?: object) => Promise<Response>;
    inspect: () => Promise<unknown>;
    apply: () => Promise<void>;
  }) {
    const { store, state, version } = await this.owned();
    const { target, releaseId, starting } = this.plan;
    const point = state.capture;
    if (
      store !== this.coordinator ||
      !state.initialCutover ||
      this.plan.schema !== '0004' ||
      this.plan.operation !== 'promote' ||
      state.phase !== 'capture' ||
      state.writeResume ||
      state.recovery ||
      (state.pending && state.pending.action !== 'migrate') ||
      !point?.runId ||
      point.releaseId !== releaseId ||
      point.backup !== 'backups/' + point.runId + '.json' ||
      !point.checksum ||
      point.generation === undefined ||
      !point.bookmark ||
      state.legacyInquiry?.pauseId !== point.pauseId
    )
      throw Error('Migration requires the verified initial cutover point');
    const { pauseId, bookmark } = point;
    const sameClosure = z.object({ releaseId: z.literal(releaseId), pauseId: z.literal(pauseId) });
    async function confirm(schema: '0003' | '0004') {
      const observed = sameClosure.extend({
        schema: z.literal(schema),
        target: z.literal(target),
        apiVersion: z.literal(starting.apiVersion),
        webVersion: z.literal(starting.webVersion),
        apiBlocked: z.literal(true),
        webBlocked: z.literal(true),
        ...(schema === '0003' && { bookmark: z.literal(bookmark) }),
      });
      const response = await port.control('schedules/status');
      const status = drained.extend({
        pauseId: z.literal(pauseId),
        captureState: z.literal('finished'),
      });
      if (
        response.status !== 200 ||
        !status.safeParse(await response.json()).success ||
        !observed.safeParse(await port.inspect()).success
      )
        throw Error('Migration closure or database checkpoint changed');
    }
    let pending = state.pending;
    if (!pending) {
      await confirm('0003');
      const proof = await port.control('release/captured', { releaseId, pauseId, plan: this.plan });
      if (proof.status !== 200 || !sameClosure.safeParse(await proof.json()).success)
        throw Error('Migration recovery copy unavailable');
      pending = { action: 'migrate', token: crypto.randomUUID() };
      await this.save(store, version, { ...state, pending });
      await port.apply();
    }
    await confirm('0004');
    await this.complete('migrate', pending.token);
  }

  async checkpoint() {
    const { state } = await this.owned();
    return { phase: state.phase, pending: state.pending?.action, disabledAt: state.disabledAt };
  }

  async beginOpening() {
    const { store, state, version } = await this.owned();
    if (this.plan.schema !== '0004' || state.phase !== 'resume' || state.pending)
      throw Error('Expected a resumed V1 release');
    if (!state.opening) {
      state.opening = { openingId: crypto.randomUUID(), state: 'requested' };
      await this.save(store, version, state);
    }
    return { releaseId: this.plan.releaseId, openingId: state.opening.openingId };
  }

  // Verify the two blocked hosts and the serving Worker's own read before
  // recording intent. A lost POST reply can be resolved from live status.
  async resumeDeployment(
    pauseId: string,
    control: (route: string, body?: object) => Promise<Response>,
    observe: () => Promise<unknown>,
  ) {
    const { state } = await this.owned();
    const { releaseId, target } = this.plan;
    const expected = state.recovery?.pair ?? this.plan.intended;
    const retry = state.pending?.action === 'resume';
    if (
      state.capture?.pauseId !== pauseId ||
      (state.pending && !retry) ||
      (retry &&
        (state.writeResume?.pauseId !== pauseId || state.writeResume.releaseId !== releaseId))
    )
      throw Error('Unverified resume closure');

    async function read(route: string) {
      const response = await control(route);
      if (response.status !== 200) throw Error('Private release read unavailable');
      return response.json();
    }
    async function verifyPair() {
      const observed = serving.safeParse(await observe());
      const mode = deployment
        .pick({ apiVersion: true, sharingMode: true })
        .safeParse(await read('release/mode'));
      if (
        !observed.success ||
        observed.data.target !== target ||
        observed.data.releaseId !== releaseId ||
        observed.data.signingGeneration !== state.signing?.approved ||
        JSON.stringify(deployment.strip().parse(observed.data)) !== JSON.stringify(expected) ||
        !mode.success ||
        mode.data.apiVersion !== expected.apiVersion ||
        mode.data.sharingMode !== expected.sharingMode
      )
        throw Error('Unverified deployment before opening');
    }
    await verifyPair();
    const status = await read('schedules/status');
    const open = running.safeParse(status).success;
    if (!open) {
      const hold = drained.safeParse(status);
      if (!hold.success || hold.data.pauseId !== pauseId || hold.data.captureState !== 'finished')
        throw Error('Resume requires the verified capture and both drains');
    } else if (!retry) throw Error('Unexpected open admissions');

    const resume = async () => {
      if (!open) {
        const response = await control('schedules/resume', { releaseId, pauseId });
        if (response.status !== 200) throw Error('Resume refused');
      }
      await verifyPair();
      if (!running.safeParse(await read('schedules/status')).success)
        throw Error('Cannot confirm both admissions reopened');
      return true;
    };
    if (retry) return this.reconcile('resume', resume);
    await this.perform(
      'resume',
      async () => {
        await resume();
      },
      { pauseId },
    );
  }

  async retireSigningKey(control: (route: string, body: object) => Promise<Response>) {
    const { state } = await this.owned();
    if (
      state.phase !== 'capture' ||
      !state.capture ||
      state.pending ||
      !state.signing?.retired.length
    )
      throw Error('Signing retirement requires a verified capture');
    const releaseId = this.plan.releaseId,
      pauseId = state.capture.pauseId;
    const response = await control('release/retire', { releaseId, pauseId });
    if (response.status !== 200) throw Error('Signing retirement incomplete');
    const proof = z
      .object({ releaseId: id, pauseId: id, remaining: z.literal(0) })
      .parse(await response.json());
    const after = (await this.owned()).state;
    if (
      proof.releaseId !== releaseId ||
      proof.pauseId !== pauseId ||
      after.capture?.pauseId !== pauseId ||
      after.signing?.approved !== state.signing.approved ||
      after.signing.pending
    )
      throw Error('Unverified signing retirement');
  }

  async confirmOpening(openingId: string, external: unknown) {
    const { store, state, version } = await this.owned();
    const attempt = state.opening;
    if (!attempt || attempt.openingId !== openingId || state.pending)
      throw Error('Unresolved opening attempt');
    const expected = state.recovery?.pair ?? this.plan.intended;
    const blocked = state.phase === 'block';
    if (blocked) {
      const closure = z
        .object({ target: id, apiBlocked: z.literal(true), webBlocked: z.literal(true) })
        .parse(external);
      if (closure.target !== this.plan.target) throw Error('Wrong closure target');
    } else {
      const checks = result.parse(external);
      if (
        state.phase !== 'open' ||
        checks.apiVersion !== expected.apiVersion ||
        checks.webVersion !== expected.webVersion
      )
        throw Error('Unverified public deployment');
    }
    const outcome = blocked ? 'blocked' : 'open';
    if (attempt.state === 'released' && attempt.outcome === outcome) return;
    if (!['held', 'draining', 'confirmed'].includes(attempt.state))
      throw Error('Settings hold missing');
    state.opening = { openingId, state: 'confirmed', outcome };
    await this.save(store, version, state);
  }

  async handoff() {
    const row = await this.owned();
    if (row.store === this.coordinator) return;
    if (
      row.state.phase !== 'deploy-api' ||
      row.state.pending ||
      row.state.legacy?.releaseId !== this.plan.releaseId
    )
      throw new ReleaseConflict('Staged API or legacy outcomes not confirmed');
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

  // The bookmark is obtained by the runner, outside the Worker. Only reserve
  // or seal this capture here. Never accept a replacement owner record over HTTP.
  async recordCapture(pauseId: string, sealed: boolean, inspectedVersion: string) {
    const { store, state, version } = await this.owned();
    if (store !== this.coordinator) throw new ReleaseConflict('Incomplete ownership transfer');
    if (version !== inspectedVersion)
      throw new ReleaseConflict('Capture changed during verification');
    if (state.capture?.pauseId === pauseId) {
      if (state.phase === 'capture' && !state.pending && sealed) return;
      if (state.pending?.action !== 'capture') throw new ReleaseConflict('Unrelated capture');
      if (sealed) await this.save(store, version, { ...state, phase: 'capture', pending: null });
      return;
    }
    if (sealed || state.pending || !['block', 'deploy-api'].includes(state.phase))
      throw new ReleaseConflict('Unexpected capture phase');
    this.prepareCapture(state, pauseId);
    state.pending = { action: 'capture', token: crypto.randomUUID() };
    await this.save(store, version, state);
  }

  private prepareCapture(state: State, pauseId: string) {
    if (state.opening && state.opening.state !== 'released')
      throw Error('Resolve Settings hold before recovery');
    if (state.writeResume?.pauseId === pauseId) throw Error('Fresh recovery point required');
    state.capture = { pauseId };
  }

  // Persist intent before the provider call. On interruption the only way to
  // advance is to read back the provider outcome under the exact same owner.
  async perform(
    action: Exclude<Action, 'migrate'>,
    change: () => Promise<void>,
    evidence?: unknown,
    beforeOpening?: () => Promise<void>,
  ) {
    const pending = await this.begin(action, evidence, beforeOpening);
    await change();
    await this.complete(action, pending.token);
  }

  private async begin(
    action: Exclude<Action, 'migrate'>,
    evidence?: unknown,
    beforeOpening?: () => Promise<void>,
  ) {
    const { store, state, version } = await this.owned();
    if (state.webUpload && !state.webUpload.version)
      throw new ReleaseConflict('Web upload pending');
    if (state.pending) throw Error('Reconcile the pending operation first');
    const initial = store === this.initial;
    const modeOnly =
      this.plan.operation === 'activate-sharing' ||
      (state.previous?.sharingMode === 'on' && this.plan.intended.sharingMode === 'off');
    if (
      state.initialCutover &&
      !state.writeResume &&
      ((action === 'deploy-api' && state.phase !== 'migrate') ||
        (action === 'deploy-web' && state.phase !== 'deploy-api'))
    )
      throw Error('Verified migration required before the first V1 deployment');
    const allowed: Record<typeof action, State['phase'][]> = {
      block: initial ? ['claimed'] : ['claimed', 'open', 'resume'],
      triggers: ['block'],
      'deploy-api': initial ? ['triggers'] : ['capture', 'migrate'],
      'deploy-web': initial || modeOnly ? [] : ['capture', 'deploy-api'],
      'recover-web': state.rotation
        ? ['deploy-web']
        : state.promotion && !modeOnly && !state.initialCutover
          ? ['deploy-web', ...(state.writeResume ? ['capture' as const] : [])]
          : [],
      capture: initial ? [] : ['block', 'deploy-api'],
      rollback: initial ? [] : ['capture', 'migrate', 'deploy-api', 'deploy-web', 'recover-web'],
      resume: initial
        ? []
        : [
            modeOnly ? 'deploy-api' : 'deploy-web',
            'rollback',
            ...(state.promotion && state.writeResume && (state.recovery || state.initialCutover)
              ? ['capture' as const]
              : []),
          ],
      open: initial ? [] : ['resume'],
    };
    if (!allowed[action].includes(state.phase)) throw Error('Unexpected release phase');
    // A request interrupted before the hold was installed has no Settings
    // fence to release. Installing the hold also advances the record version.
    if (action === 'block' && state.opening?.state === 'requested') delete state.opening;
    if (
      this.plan.schema === '0004' &&
      ['deploy-api', 'deploy-web', 'resume', 'rollback', 'open'].includes(action)
    ) {
      if (
        !state.signing ||
        state.signing.pending ||
        state.signing.approved !== this.plan.signingGeneration
      )
        throw Error('Signing retirement pending or unverified');
      if (state.initialCutover && !state.legacyInquiry)
        throw Error('Unverified legacy inquiry expiry');
      if (
        (action === 'resume' || action === 'open') &&
        state.legacyInquiry?.expiresAt &&
        Date.parse(state.legacyInquiry.expiresAt) > Date.now()
      )
        throw Error('Legacy inquiry claims still active');
    }
    if (initial && action === 'deploy-api') {
      const work = legacyWork.safeParse(evidence);
      if (!work.success || work.data.releaseId !== this.plan.releaseId)
        throw Error('Legacy workload not reconciled');
      state.legacy = work.data;
    }
    if (action === 'capture') {
      const { pauseId } = z.object({ pauseId: id }).parse(evidence);
      this.prepareCapture(state, pauseId);
    }
    if (action === 'rollback') {
      const restored = recovery.parse(evidence);
      if (this.plan.schema === '0004') {
        if (!state.signing || restored.signingGeneration !== state.signing.approved)
          throw Error('Recovery requires the approved signing generation');
        const prior = state.previous;
        if (modeOnly && (!prior || JSON.stringify(prior) !== JSON.stringify(restored.pair)))
          throw Error('Mode recovery requires the previous verified deployment');
        if (state.writeResume) {
          if (
            !state.capture ||
            restored.sourcePauseId !== state.capture.pauseId ||
            (restored.strategy !== 'code' && restored.strategy !== 'repair')
          )
            throw Error('Post-resume recovery must preserve the latest drained data');
          if (
            restored.strategy === 'code' &&
            (state.initialCutover ||
              !prior ||
              prior.api !== restored.pair.api ||
              prior.web !== restored.pair.web ||
              prior.assets !== restored.pair.assets ||
              prior.sharingMode !== restored.pair.sharingMode)
          )
            throw Error('Incompatible rollback on the current schema');
          if (
            restored.strategy === 'repair' &&
            (restored.pair.apiVersion === prior?.apiVersion ||
              restored.pair.sharingMode !== this.plan.intended.sharingMode)
          )
            throw Error('Repair requires a compatible V1 deployment');
        }
        if (
          prior &&
          state.previousGeneration !== state.signing.approved &&
          prior.sharingMode === 'on' &&
          (restored.pair.api !== prior.api ||
            restored.pair.web !== prior.web ||
            restored.pair.assets !== prior.assets ||
            restored.pair.webVersion !== prior.webVersion ||
            restored.pair.sharingMode !== 'on' ||
            restored.pair.apiVersion === prior.apiVersion)
        )
          throw Error('Unqualified signing rollback');
      }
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
      // A compatible rollback can have different defaults from the candidate.
      // Check the serving archive again before marking any writes as admitted.
      if (this.plan.schema === '0004') {
        if (!this.readDescriptions) throw Error('Missing release description reader');
        checkDescriptions(
          await this.readDescriptions({
            releaseId: this.plan.releaseId,
            target: this.plan.target,
            pauseId,
            pair: deployment.parse(state.recovery?.pair ?? this.plan.intended),
          }),
        );
      }
      state.writeResume = { releaseId: this.plan.releaseId, pauseId };
      state.resumeAt = now();
      delete state.clearedAt;
      delete state.clearance;
      delete state.probe;
      delete state.opening;
      delete state.delivery;
    }
    if (action === 'open' && this.plan.schema === '0004') {
      const observed = z.object({ probe }).safeParse(evidence);
      if (!observed.success) throw Error('Missing private release probe');
      const actual = observed.data.probe;
      const expected = state.recovery?.pair ?? this.plan.intended;
      if (
        actual.signingGeneration !== state.signing?.approved ||
        (state.recovery &&
          state.previousGeneration &&
          state.previousGeneration !== state.signing.approved &&
          expected.sharingMode === 'on' &&
          (!('retired' in actual) || !actual.retired))
      )
        throw Error('Missing signing controls for the recovered deployment');
      if (
        !state.resumeAt ||
        actual.checkedAt < state.resumeAt ||
        actual.checkedAt > now() ||
        actual.target !== this.plan.target ||
        actual.releaseId !== this.plan.releaseId ||
        actual.pauseId !== state.writeResume?.pauseId ||
        JSON.stringify(deployment.strip().parse(actual)) !== JSON.stringify(expected)
      )
        throw Error('Stale or mismatched production probe');
      state.probe = actual;
      const verified = z.object({ openingId: id, delivery }).parse(evidence);
      const match = verified.delivery;
      if (
        state.opening?.state !== 'held' ||
        state.opening.openingId !== verified.openingId ||
        match.releaseId !== this.plan.releaseId ||
        JSON.stringify(deployment.strip().parse(match)) !== JSON.stringify(expected) ||
        (expected.sharingMode === 'on'
          ? !match.verificationRunId || match.deliveryDigest !== expected.api
          : !!match.verificationRunId)
      )
        throw Error('Missing final delivery match under Settings hold');
      state.delivery = match;
    }
    if (action === 'open' && state.recovery?.excludedKeys.length) {
      state.clearance = verifiedClearance(
        state,
        this.plan.schema === '0004'
          ? z.object({ clearance: z.unknown() }).parse(evidence).clearance
          : evidence,
        now(),
      );
    }
    // A failed summary read-back is safe to retry. It must not leave an
    // indeterminate edge request or run until the entire proof has passed.
    if (action === 'open') await beforeOpening?.();
    if (
      action === 'open' &&
      this.plan.schema === '0003' &&
      evidence &&
      typeof evidence === 'object' &&
      'clearedAt' in evidence
    )
      state.clearedAt = z.iso.datetime({ precision: 3 }).parse(evidence.clearedAt);
    const pending = { action, token: crypto.randomUUID() };
    await this.save(store, version, { ...state, pending });
    return pending;
  }

  async reconcile(action: Exclude<Action, 'migrate'>, verified: () => Promise<boolean>) {
    const { state } = await this.owned();
    if (state.pending?.action !== action || (await verified()) !== true)
      throw Error('Provider outcome unverified');
    await this.complete(action, state.pending.token);
  }

  private async complete(action: Action, token: string) {
    const { store, state, version } = await this.owned();
    if (state.pending?.token !== token || state.pending.action !== action)
      throw new ReleaseConflict('Stale provider completion');
    await this.save(store, version, {
      ...state,
      pending: null,
      phase: action,
      ...(action === 'block' && { blockedAt: now() }),
      ...(action === 'triggers' && { disabledAt: now() }),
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
      (this.plan.schema === '0004' &&
        (state.opening?.state !== 'released' ||
          state.opening.outcome !== 'open' ||
          !state.delivery ||
          !state.probe)) ||
      !state.openedAt ||
      !checks.success ||
      checks.data.apiVersion !== expected.apiVersion ||
      checks.data.webVersion !== expected.webVersion
    )
      throw Error('Both external checks and the deployed pair must be confirmed');
    // An older runner may have opened traffic with undated evidence before a restart.
    // Keep its claim until clearance can be proven for the original opening.
    if (state.recovery?.excludedKeys.length)
      verifiedClearance(state, state.clearance, state.openedAt);
    await this.save(store, version, {
      ...state,
      phase: 'finished',
      finished: { at: now(), result: checks.data },
    });
  }
}
