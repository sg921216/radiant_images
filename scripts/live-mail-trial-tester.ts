import {
  TrialReadApprovalRequired,
  TrialRunner,
  type Dispatch,
  type TrialPlan,
} from './live-mail-trial';
import { withTrialConfiguration } from './live-mail-trial-configuration';
import { trialStore } from './live-mail-trial-store';
import {
  privateTrialPort,
  readTrialSharing,
  trialPrefix,
  type TargetBindings,
} from './live-mail-trial-target';
import { sha256 } from '../apps/api/src/services/crypto';

export type TesterTarget = TargetBindings & {
  TRIAL_RUN_ID: string;
  TRIAL_CANDIDATE_ID: string;
  TRIAL_TESTER_ID: string;
};
export async function testerCases(env: TesterTarget) {
  const store = trialStore(env.RECOVERY);
  const object = await env.RECOVERY.get(trialPrefix + 'plans/' + env.TRIAL_RUN_ID + '.json');
  const plan = await object?.json<TrialPlan>();
  if (
    !plan ||
    plan.trial !== 'T071' ||
    plan.target !== env.TRIAL_TARGET ||
    plan.runId !== env.TRIAL_RUN_ID ||
    plan.candidateId !== env.TRIAL_CANDIDATE_ID ||
    plan.cases.length !== 10 ||
    !plan.cases.every((c) => c.tester === env.TRIAL_TESTER_ID)
  )
    throw Error('Invalid tester roster');
  type Progress = { startedAt: string; dispatch?: Dispatch };
  const raw = await store.read(trialPrefix + 'owner');
  const claim =
    raw &&
    (JSON.parse(raw.value) as {
      runId: string;
      candidateId: string;
      phase: string;
      failed: boolean;
      cases: Record<string, Progress>;
    } | null);
  const active = Boolean(
    claim &&
    claim.runId === plan.runId &&
    claim.candidateId === plan.candidateId &&
    claim.phase === 'active' &&
    !claim.failed,
  );
  const completed = active ? plan.cases.filter((c) => claim!.cases[c.id]?.dispatch).length : 0;
  const next = active ? plan.cases.find((c) => !claim!.cases[c.id]?.dispatch) : undefined;
  const lastDispatch = completed
    ? claim!.cases[plan.cases[completed - 1]!.id]?.dispatch
    : undefined;
  const readyAt = completed === 5 && lastDispatch ? Date.parse(lastDispatch.startedAt) + 601000 : 0;
  const journal = (id: string) => trialPrefix + 'runs/' + plan.runId + '/dispatch/' + id;
  async function approvalRequired() {
    if (env.TRIAL_OWNER_TOKEN) return false;
    try {
      await readTrialSharing(env, plan!);
      return false;
    } catch (error) {
      if (error instanceof TrialReadApprovalRequired) return true;
      throw error;
    }
  }
  let inbound: { request: Request; startedAt: string } | undefined;
  let actual: Response | undefined;
  const port = privateTrialPort(env, async (target, _candidate, id) => {
    if (!inbound || next?.id !== id) throw Error('Different case');
    actual = await target.submit(inbound.request, inbound.startedAt);
    return null;
  });
  const runner = new TrialRunner({
    store,
    port: withTrialConfiguration(store, port),
    now: () => new Date(),
  });
  return {
    plan,
    async status() {
      const attempted = next && (await store.read(journal(next.id))) !== null;
      return {
        active,
        completed,
        next: next?.id ?? null,
        readyAt,
        attempted: Boolean(attempted),
        approvalRequired: Boolean(active && next && (await approvalRequired())),
        webVersion: plan.artifacts.webVersion,
      };
    },
    async prepare(id: string) {
      if (!active || next?.id !== id || (await store.read(journal(id))))
        throw Error('Case unavailable');
      await runner.prepareContact(plan, id);
    },
    async pageTicket() {
      if (
        !active ||
        !next ||
        !claim?.cases[next.id] ||
        (await store.read(journal(next.id))) ||
        (await approvalRequired())
      )
        return null;
      const ticket = crypto.randomUUID();
      const key = journal(next.id) + '/pages/' + (await sha256(ticket));
      await store.write(
        key,
        null,
        JSON.stringify({ expiresAt: Date.now() + 15 * 60000, web: plan.artifacts.webVersion }),
      );
      return ticket;
    },
    async submit(id: string, request: Request, pageHeader: string) {
      if (!active || id !== next?.id || !claim?.cases[id] || readyAt > Date.now())
        throw Error('Case unavailable');
      const [ticket, startedAt] = pageHeader.split(' ');
      if (
        !ticket ||
        !/^[a-f0-9-]{36}$/.test(ticket) ||
        !startedAt ||
        !Number.isFinite(Date.parse(startedAt)) ||
        new Date(startedAt).toISOString() !== startedAt ||
        startedAt < claim.cases[id]!.startedAt ||
        Date.parse(startedAt) > Date.now() + 1000
      )
        throw Error('Contact document and request start required');
      const key = journal(id) + '/pages/' + (await sha256(ticket));
      const entry = await store.read(key);
      const page = entry && JSON.parse(entry.value);
      if (
        !entry ||
        !page ||
        page.expiresAt <= Date.now() ||
        page.web !== plan.artifacts.webVersion ||
        !(await store.write(key, entry.version, 'null'))
      )
        throw Error('Contact document expired');
      inbound = { request, startedAt };
      await runner.submitPreparedContact(plan, id);
      if (!actual) throw Error('Response unavailable');
      return actual;
    },
    async observed(input: {
      caseId: string;
      requestId: string;
      startedAt: string;
      webVersion: string;
    }) {
      const { caseId, requestId, startedAt, webVersion } = input;
      const row = claim?.cases[caseId];
      if (
        !active ||
        !plan.cases.some((c) => c.id === caseId) ||
        !row ||
        webVersion !== plan.artifacts.webVersion ||
        !/^[a-f0-9-]{36}$/.test(requestId) ||
        !Number.isFinite(Date.parse(startedAt)) ||
        new Date(startedAt).toISOString() !== startedAt ||
        Date.parse(startedAt) < Date.parse(row.startedAt) ||
        Date.parse(startedAt) > Date.now()
      )
        throw Error('Invalid browser observation');
      const path = journal(caseId);
      const reservation = await store.read(path);
      const attempt =
        reservation &&
        (JSON.parse(reservation.value) as { requestId: string; browserStartedAt?: string } | null);
      if (
        attempt?.requestId !== requestId ||
        (attempt.browserStartedAt ?? (await store.read(path + '/browser-start'))?.value) !==
          startedAt ||
        (await env.API_CONTROL.settled(requestId)) !== 202
      )
        throw Error('Response does not match the case');
      const observation: Dispatch = {
        caseId,
        candidateId: plan.candidateId,
        requestId,
        startedAt,
        source: 'contact-form',
      };
      const key = path + '/observed',
        value = JSON.stringify(observation);
      if (!(await store.write(key, null, value)) && (await store.read(key))?.value !== value)
        throw Error('Conflicting browser observation');
      await runner.confirmContact(plan, caseId);
    },
  };
}
