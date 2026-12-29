import { createHash } from 'node:crypto';

export class TrialReadApprovalRequired extends Error {}

export type TrialKey = {
  target: string;
  trial: 'T071' | 'T073';
  runId: string;
  candidateId: string;
};
type Artifacts = {
  web: string;
  api: string;
  assets: string;
  delivery: string;
  webVersion: string;
  apiVersion: string;
};
type TrialCase = { id: string; tester: string; mailbox: string; summary?: string };
export type TrialPlan = TrialKey & {
  artifacts: Artifacts;
  isolationApproved: boolean;
  policyPublished: boolean;
  reviewerNotified?: boolean;
  cases: TrialCase[];
};
export type TargetState = {
  candidateId: string;
  artifacts: Artifacts;
  on: boolean;
  hold: string | null;
  sender: string;
  destination: string;
};
export type Dispatch = {
  caseId: string;
  startedAt: string;
  requestId: string;
  source: 'contact-form' | 'code-request' | 'direct-api';
  candidateId: string;
};
export type Receipt = {
  caseId: string;
  receivedAt: string;
  senderMatches: boolean;
  mailboxMatches: boolean;
  fieldsMatch?: boolean;
};
export type TrialStore = {
  read(key: string): Promise<{ version: string; value: string } | null>;
  write(key: string, previous: string | null, value: string): Promise<boolean>;
};
// All effects belong to the private target adapter. It fences by run, drains admitted
// work before cleanup and reconciles an interrupted dispatch without submitting it again.
export type TrialPort = {
  inspect(key: TrialKey): Promise<TargetState>;
  acquireHold(key: TrialKey): Promise<string>;
  setMode(key: TrialKey, on: boolean): Promise<void>;
  releaseHold(key: TrialKey): Promise<void>;
  dispatch(
    key: TrialKey,
    c: TrialCase,
    startedAt: string,
    fence: { hold: string; sender: string; destination: string | null },
  ): Promise<Dispatch | null>;
  reconcile(key: TrialKey, c: TrialCase): Promise<Dispatch | null>;
};
type RunCase = { startedAt: string; dispatch?: Dispatch; receipt?: Receipt };
type Claim = {
  identity: string;
  runId: string;
  roster: TrialCase[];
  artifacts: Artifacts;
  trial: TrialKey['trial'];
  candidateId: string;
  phase: 'preparing' | 'active' | 'closing';
  startedAt: string;
  hold: string | null;
  sender: string | null;
  destination: string | null;
  failed: boolean;
  sealedResult?: string;
  cases: Record<string, RunCase>;
};
type Outcome = 'passed' | 'failed';
type Environment = { store: TrialStore; port: TrialPort; now: () => Date };
const opaque = (v: string) =>
  typeof v === 'string' &&
  /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(v) &&
  !Object.hasOwn(Object.prototype, v);
const digest = (v: string) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const utc = (s: string) =>
  typeof s === 'string' && Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s;
function manifests(a: Artifacts) {
  return [a.web, a.api, a.assets, a.delivery, a.webVersion, a.apiVersion];
}
function pinnedArtifacts({
  web,
  api,
  assets,
  delivery,
  webVersion,
  apiVersion,
}: Artifacts): Artifacts {
  return { web, api, assets, delivery, webVersion, apiVersion };
}
function identity(p: TrialPlan) {
  if (
    p.target !== 'live-mail-trial' ||
    !['T071', 'T073'].includes(p.trial) ||
    !opaque(p.runId) ||
    !opaque(p.candidateId)
  )
    throw Error('Invalid trial identity');
  const roster = p.cases.map((c) => [c.id, c.tester, c.mailbox, c.summary ?? null]);
  return createHash('sha256')
    .update(
      JSON.stringify([p.target, p.trial, p.runId, p.candidateId, manifests(p.artifacts), roster]),
    )
    .digest('hex');
}
function approved(p: TrialPlan) {
  // The policy changed during the open Google review. T072 also needs the notification.
  return (
    p.isolationApproved === true &&
    (p.trial === 'T071' || (p.policyPublished === true && p.reviewerNotified === true))
  );
}
function validate(p: TrialPlan) {
  if (!approved(p)) throw Error('Trial approval missing');
  if (
    !manifests(p.artifacts).slice(0, 4).every(digest) ||
    (p.trial === 'T073' && p.artifacts.delivery !== p.artifacts.api) ||
    !opaque(p.artifacts.webVersion) ||
    !opaque(p.artifacts.apiVersion)
  )
    throw Error('Invalid candidate manifests');
  if (
    p.cases.length < 10 ||
    new Set(p.cases.map((c) => c.id)).size !== p.cases.length ||
    !p.cases.every(
      (c) => opaque(c.id) && c.id.length <= 80 && opaque(c.tester) && digest(c.mailbox),
    )
  )
    throw Error('Invalid original roster');
  if (
    p.trial === 'T073' &&
    (!p.cases.every((c) => c.summary && opaque(c.summary)) ||
      new Set(p.cases.map((c) => c.summary)).size !== p.cases.length)
  )
    throw Error('Distinct summaries required');
}
function sameBuild(p: TrialPlan, s: TargetState) {
  return (
    s.candidateId === p.candidateId &&
    JSON.stringify(manifests(s.artifacts)) === JSON.stringify(manifests(p.artifacts))
  );
}
function held(p: TrialPlan, s: TargetState, c: Claim) {
  return (
    sameBuild(p, s) &&
    !!c.hold &&
    s.hold === c.hold &&
    s.sender === c.sender &&
    (p.trial === 'T073' || s.destination === c.destination)
  );
}
function ownerKey(p: TrialKey) {
  return 'live-mail-trials/' + p.target + '/owner';
}
function resultKey(p: TrialKey) {
  return 'live-mail-trials/' + p.target + '/runs/' + p.runId + '/result';
}
function caseKey(p: TrialKey, id: string) {
  return 'live-mail-trials/' + p.target + '/cases/' + id;
}
function parseClaim(raw: { value: string } | null): Claim | null {
  return raw ? JSON.parse(raw.value) : null;
}
function qualified(
  p: Pick<TrialPlan, 'candidateId' | 'trial'>,
  c: Pick<TrialCase, 'id'>,
  row: RunCase | undefined,
  startedAt: string,
  finishedAt: string,
) {
  const d = row?.dispatch,
    r = row?.receipt;
  if (
    !row ||
    !d ||
    !r ||
    d.caseId !== c.id ||
    d.candidateId !== p.candidateId ||
    !opaque(d.requestId) ||
    !utc(row.startedAt) ||
    !utc(d.startedAt) ||
    !utc(r.receivedAt) ||
    row.startedAt < startedAt ||
    r.receivedAt > finishedAt ||
    Date.parse(d.startedAt) < Date.parse(row.startedAt) ||
    d.source !== (p.trial === 'T071' ? 'contact-form' : 'code-request') ||
    r.caseId !== c.id ||
    r.senderMatches !== true ||
    r.mailboxMatches !== true ||
    (p.trial === 'T071' && r.fieldsMatch !== true)
  )
    return false;
  const elapsed = Date.parse(r.receivedAt) - Date.parse(d.startedAt);
  return elapsed >= 0 && elapsed <= 300000;
}
// Recheck the individual observations exported by finish before promoting the archive.
function hasReceipts(
  result: Pick<TrialKey, 'trial' | 'candidateId'> & {
    started: number;
    startedAt: string;
    finishedAt: string;
    cases: { id: string; admittedAt: string; dispatch?: Dispatch; receipt?: Receipt }[];
  },
  trial: TrialKey['trial'],
) {
  if (
    result.trial !== trial ||
    !opaque(result.candidateId) ||
    !utc(result.startedAt) ||
    !utc(result.finishedAt) ||
    !Array.isArray(result.cases) ||
    result.cases.length !== result.started ||
    result.started < 10
  )
    return false;
  const ids = new Set<string>(),
    requests = new Set<string>();
  for (const row of result.cases) {
    if (
      !row ||
      !opaque(row.id) ||
      !row.dispatch ||
      !row.receipt ||
      !qualified(
        result,
        row,
        { ...row, startedAt: row.admittedAt },
        result.startedAt,
        result.finishedAt,
      ) ||
      ids.has(row.id) ||
      requests.has(row.dispatch.requestId)
    )
      return false;
    ids.add(row.id);
    requests.add(row.dispatch.requestId);
  }
  return true;
}
export const hasInquiryReceipts = (result: Parameters<typeof hasReceipts>[0]) =>
  hasReceipts(result, 'T071');
export const hasVerificationReceipts = (result: Parameters<typeof hasReceipts>[0]) =>
  hasReceipts(result, 'T073');

export class TrialRunner {
  constructor(private readonly env: Environment) {}
  private async owner(p: TrialPlan) {
    const raw = await this.env.store.read(ownerKey(p)),
      claim = parseClaim(raw);
    if (!raw || claim?.identity !== identity(p)) throw Error('Different trial owner or roster');
    return { claim, version: raw.version };
  }
  private async change<T>(p: TrialPlan, update: (c: Claim) => T): Promise<T> {
    for (;;) {
      const { claim, version } = await this.owner(p);
      const result = update(claim);
      if (await this.env.store.write(ownerKey(p), version, JSON.stringify(claim))) return result;
    }
  }
  private async result(p: TrialPlan) {
    const id = identity(p);
    const raw = await this.env.store.read(resultKey(p));
    if (!raw) return null;
    const result = JSON.parse(raw.value);
    if (result.identity !== id || !['passed', 'failed'].includes(result.status))
      throw Error('Run ID already bound to different evidence');
    return result as { identity: string; status: Outcome };
  }
  async start(p: TrialPlan, onReady?: () => Promise<void>): Promise<string> {
    const id = identity(p),
      previous = await this.result(p);
    if (previous) return this.resumeHandoff(p, previous.status);
    validate(p);
    const raw = await this.env.store.read(ownerKey(p)),
      current = parseClaim(raw);
    if (current) {
      if (current.runId !== p.runId) return 'waiting';
      if (current.identity !== id) throw Error('Run identity mismatch');
      return current.phase;
    }
    const completed = await this.result(p);
    if (completed) return completed.status;
    for (const item of p.cases) {
      const old = await this.env.store.read(caseKey(p, item.id));
      if (old && old.value !== id) throw Error('Case ID already registered to another run');
    }
    const before = await this.env.port.inspect(p);
    if (!sameBuild(p, before) || before.on !== false || before.hold !== null) {
      if ((await this.env.store.read(ownerKey(p)))?.version !== raw?.version)
        return this.start(p, onReady);
      throw Error('Starting candidate is not verified off and available');
    }
    const c: Claim = {
      identity: id,
      runId: p.runId,
      trial: p.trial,
      candidateId: p.candidateId,
      artifacts: pinnedArtifacts(p.artifacts),
      roster: p.cases.map(({ id, tester, mailbox, summary }) => ({
        id,
        tester,
        mailbox,
        ...(summary ? { summary } : {}),
      })),
      phase: 'preparing',
      startedAt: this.env.now().toISOString(),
      failed: false,
      hold: null,
      sender: null,
      destination: null,
      cases: {},
    };
    if (!(await this.env.store.write(ownerKey(p), raw?.version ?? null, JSON.stringify(c))))
      return this.start(p, onReady);
    for (const item of p.cases) {
      const key = caseKey(p, item.id);
      if (
        !(await this.env.store.write(key, null, id)) &&
        (await this.env.store.read(key))?.value !== id
      )
        throw Error('Case ID already registered to another run');
    }
    const hold = await this.env.port.acquireHold(p);
    const state = await this.env.port.inspect(p);
    if (
      !hold ||
      hold !== state.hold ||
      state.on !== false ||
      !sameBuild(p, state) ||
      !digest(state.sender) ||
      (p.trial === 'T071' &&
        (!digest(state.destination) || p.cases.some((c) => c.mailbox !== state.destination)))
    )
      throw Error('Unverified delivery configuration');
    await this.change(p, (c) => {
      if (c.phase !== 'preparing') throw Error('Trial already closing');
      c.hold = hold;
      c.sender = state.sender;
      c.destination = p.trial === 'T071' ? state.destination : null;
    });
    if (p.trial === 'T073') await this.env.port.setMode(p, true);
    const ready = await this.env.port.inspect(p);
    await this.change(p, (c) => {
      if (c.phase !== 'preparing' || !held(p, ready, c) || ready.on !== (p.trial === 'T073'))
        throw Error('Trial mode or configuration drift');
      c.phase = 'active';
    });
    await onReady?.();
    return 'active';
  }
  private async unchanged(p: TrialPlan, c: Claim) {
    if (!approved(p)) return false;
    try {
      const state = await this.env.port.inspect(p);
      return held(p, state, c) && state.on === (p.trial === 'T073');
    } catch (error) {
      if (error instanceof TrialReadApprovalRequired) throw error;
      return false;
    }
  }
  private async activeCase(p: TrialPlan, caseId: string) {
    const original = p.cases.find((c) => c.id === caseId);
    const { claim } = await this.owner(p);
    if (!original || claim.phase !== 'active') throw Error('Case not open for dispatch');
    if (!(await this.unchanged(p, claim))) {
      await this.close(p, true);
      if (!approved(p)) throw Error('Trial approval missing');
      throw Error('Delivery configuration changed');
    }
    return { original, claim };
  }
  async prepareContact(p: TrialPlan, caseId: string) {
    if (p.trial !== 'T071') throw Error('Inquiries only');
    await this.activeCase(p, caseId);
    const now = this.env.now();
    await this.change(p, (c) => {
      const index = p.cases.findIndex((item) => !c.cases[item.id]?.dispatch);
      if (c.phase !== 'active' || c.failed || p.cases[index]?.id !== caseId)
        throw Error('Different next case');
      if (index > 0 && index % 5 === 0) {
        const previous = c.cases[p.cases[index - 1]!.id]!.dispatch!;
        if (now.getTime() < Date.parse(previous.startedAt) + 601000)
          throw Error('Wait for the next batch');
      }
      c.cases[caseId] ??= { startedAt: now.toISOString() };
    });
  }
  async submitPreparedContact(p: TrialPlan, caseId: string) {
    if (p.trial !== 'T071') throw Error('Inquiries only');
    const { original, claim } = await this.activeCase(p, caseId);
    const row = claim.cases[caseId];
    if (!row || row.dispatch || claim.failed) throw Error('Case is not ready');
    await this.forward(p, original, row.startedAt, claim);
  }
  async confirmContact(p: TrialPlan, caseId: string) {
    if (p.trial !== 'T071') throw Error('Inquiries only');
    const { original, claim } = await this.activeCase(p, caseId);
    if (!claim.cases[caseId]) throw Error('Case is not ready');
    const observation = await this.env.port.reconcile(p, original);
    if (observation?.source !== 'contact-form') throw Error('Browser observation missing');
    await this.recordDispatch(p, caseId, observation);
  }
  async dispatch(p: TrialPlan, caseId: string) {
    const { original, claim } = await this.activeCase(p, caseId);
    const startedAt = this.env.now().toISOString();
    const admitted = await this.change(p, (c) => {
      if (c.phase !== 'active' || c.failed) throw Error('Dispatch sealed');
      if (c.cases[caseId]) return false;
      c.cases[caseId] = { startedAt };
      return true;
    });
    if (!admitted) return;
    await this.forward(p, original, startedAt, claim);
  }
  private async forward(p: TrialPlan, original: TrialCase, startedAt: string, claim: Claim) {
    const observation = await this.env.port.dispatch(p, original, startedAt, {
      hold: claim.hold!,
      sender: claim.sender!,
      destination: claim.destination,
    });
    if (observation) await this.recordDispatch(p, original.id, observation);
  }
  private async recordDispatch(p: TrialPlan, id: string, observation: Dispatch) {
    await this.change(p, (c) => {
      const item = c.cases[id];
      if (
        !item ||
        !utc(observation.startedAt) ||
        Date.parse(observation.startedAt) < Date.parse(item.startedAt) ||
        observation.caseId !== id ||
        observation.candidateId !== p.candidateId ||
        !opaque(observation.requestId)
      )
        throw Error('Dispatch identity mismatch');
      const { caseId, startedAt, candidateId, source, requestId } = observation;
      if (!['contact-form', 'direct-api', 'code-request'].includes(source))
        throw Error('Unknown dispatch source');
      const record = { caseId, startedAt, candidateId, source, requestId };
      if (item.dispatch && JSON.stringify(item.dispatch) !== JSON.stringify(record))
        throw Error('Dispatch conflict');
      item.dispatch = record;
    });
  }
  async observe(p: TrialPlan, actor: string, receipt: Receipt) {
    const c = p.cases.find((c) => c.id === receipt.caseId);
    if (
      !c ||
      c.tester !== actor ||
      !utc(receipt.receivedAt) ||
      typeof receipt.senderMatches !== 'boolean' ||
      typeof receipt.mailboxMatches !== 'boolean' ||
      (p.trial === 'T071' && typeof receipt.fieldsMatch !== 'boolean')
    )
      throw Error('Invalid receipt or tester');
    const r: Receipt = {
      caseId: c.id,
      receivedAt: receipt.receivedAt,
      senderMatches: receipt.senderMatches,
      mailboxMatches: receipt.mailboxMatches,
      ...(p.trial === 'T071' ? { fieldsMatch: receipt.fieldsMatch! } : {}),
    };
    const conflict = await this.change(p, (claim) => {
      const row = claim.cases[c.id];
      if (claim.phase !== 'active' || !row?.dispatch)
        throw Error('Case not dispatched or observations sealed');
      if (row.receipt && JSON.stringify(row.receipt) !== JSON.stringify(r)) {
        claim.failed = true;
        return true;
      }
      row.receipt = r;
      return false;
    });
    if (conflict) throw Error('Conflicting observation');
  }
  private async reconcile(p: TrialPlan, c: Claim) {
    for (const original of p.cases) {
      const row = c.cases[original.id];
      if (row && !row.dispatch) {
        const observation = await this.env.port.reconcile(p, original);
        if (observation) await this.recordDispatch(p, original.id, observation);
      }
    }
  }
  async recover(p: TrialPlan): Promise<string> {
    const previous = await this.result(p);
    if (previous) return this.resumeHandoff(p, previous.status);
    const { claim } = await this.owner(p);
    if (claim.phase === 'closing') return this.close(p, false);
    if (claim.phase === 'preparing' || !(await this.unchanged(p, claim)))
      return this.close(p, true);
    await this.reconcile(p, claim);
    return 'active';
  }
  async finish(p: TrialPlan): Promise<Outcome> {
    const previous = await this.result(p);
    if (previous) return this.resumeHandoff(p, previous.status);
    const { claim } = await this.owner(p);
    return this.close(
      p,
      claim.phase === 'preparing' ||
        (claim.phase === 'active' && !(await this.unchanged(p, claim))),
    );
  }
  private async close(p: TrialPlan, failed: boolean): Promise<Outcome> {
    await this.change(p, (c) => {
      c.failed ||= failed;
      c.phase = 'closing';
    });
    await this.reconcile(p, (await this.owner(p)).claim);
    const original = (await this.owner(p)).claim;
    const beforeOff = await this.env.port.inspect(p).catch(() => null);
    if (!beforeOff || !held(p, beforeOff, original))
      await this.change(p, (c) => {
        c.failed = true;
      });
    await this.env.port.setMode(p, false);
    const off = await this.env.port.inspect(p);
    if (off.on !== false || !sameBuild(p, off)) throw Error('Off cleanup unverified');
    const { claim } = await this.owner(p);
    const finishedAt = this.env.now().toISOString();
    const matched = p.cases.filter((c) =>
      qualified(p, c, claim.cases[c.id], claim.startedAt, finishedAt),
    ).length;
    const started = Object.values(claim.cases).filter((c) => c.dispatch).length;
    const requests = new Set(Object.values(claim.cases).map((c) => c.dispatch?.requestId));
    const status: Outcome =
      !claim.failed &&
      approved(p) &&
      held(p, off, claim) &&
      matched === p.cases.length &&
      requests.size === matched
        ? 'passed'
        : 'failed';
    const result = {
      identity: claim.identity,
      status,
      trial: p.trial,
      target: p.target,
      runId: p.runId,
      candidateId: p.candidateId,
      ...pinnedArtifacts(p.artifacts),
      deliveryDigest: p.artifacts.delivery,
      senderProfileId: claim.sender,
      ...(p.trial === 'T071'
        ? { destinationProfileId: claim.destination }
        : {
            summaryCount: new Set(
              p.cases.filter((c) => claim.cases[c.id]?.dispatch).map((c) => c.summary),
            ).size,
          }),
      started,
      receivedWithinFiveMinutes: matched,
      startedAt: claim.startedAt,
      finishedAt,
      startMode: 'off',
      endMode: 'off',
      cases: p.cases.map(({ id }) => ({
        id,
        admittedAt: claim.cases[id]?.startedAt,
        dispatch: claim.cases[id]?.dispatch,
        receipt: claim.cases[id]?.receipt,
      })),
    };
    const sealed = await this.change(p, (c) => {
      if (
        !c.sealedResult ||
        (status === 'failed' && JSON.parse(c.sealedResult).status === 'passed')
      )
        c.sealedResult = JSON.stringify(result);
      return c.sealedResult;
    });
    if (!(await this.env.store.write(resultKey(p), null, sealed))) {
      const stored = await this.env.store.read(resultKey(p));
      if (stored?.value !== sealed) throw Error('Conflicting immutable result');
    }
    return this.resumeHandoff(p, JSON.parse(sealed).status as Outcome);
  }
  private async resumeHandoff(p: TrialPlan, status: Outcome): Promise<Outcome> {
    const raw = await this.env.store.read(ownerKey(p));
    const claim = parseClaim(raw);
    if (raw && claim?.identity === identity(p)) {
      const stored = await this.env.store.read(resultKey(p));
      if (claim.phase !== 'closing' || !claim.sealedResult || stored?.value !== claim.sealedResult)
        throw Error('Result and trial state disagree');
      const state = await this.env.port.inspect(p);
      if (state.on !== false || !sameBuild(p, state)) throw Error('Off handoff unverified');
      await this.env.port.releaseHold(p);
      if (!(await this.env.store.write(ownerKey(p), raw.version, 'null')))
        throw Error('Handoff needs reconciliation');
    }
    return status;
  }
}
