import { TrialRunner, type Receipt, type TrialPlan, type TrialPort } from './live-mail-trial';
import { runTrialOperation } from './live-mail-trial-operation';
import { trialStore } from './live-mail-trial-store';
import { withTrialConfiguration } from './live-mail-trial-configuration';

type Bindings = {
  RECOVERY: R2Bucket;
  TRIAL_CONTROL: TrialPort;
  TRIAL_TOKEN: string;
  OPERATOR_IDS: string;
  TRIAL_TARGET: string;
};
const reply = (status: number, outcome: string) =>
  Response.json({ outcome }, { status, headers: { 'Cache-Control': 'no-store' } });
export default {
  async fetch(request: Request, env: Bindings): Promise<Response> {
    if (request.method !== 'POST' || new URL(request.url).pathname !== '/trial')
      return reply(404, 'unavailable');
    if (
      env.TRIAL_TARGET !== 'live-mail-trial' ||
      !env.OPERATOR_IDS ||
      !env.TRIAL_TOKEN ||
      !env.TRIAL_CONTROL ||
      !env.RECOVERY
    )
      return reply(503, 'unavailable');
    if (
      request.headers.has('Origin') ||
      request.headers.get('Authorization') !== 'Bearer ' + env.TRIAL_TOKEN
    )
      return reply(403, 'refused');
    let input;
    try {
      input = await request.json<{
        actor: string;
        trial: 'T071' | 'T073';
        runId: string;
        candidateId: string;
        operation: 'start' | 'recover' | 'finish' | 'observe-receipt';
        receipt?: Receipt;
      }>();
    } catch {
      return reply(400, 'invalid');
    }
    if (
      !input ||
      !/^\d+$/.test(input.actor) ||
      !['T071', 'T073'].includes(input.trial) ||
      !['start', 'recover', 'finish', 'observe-receipt'].includes(input.operation) ||
      ![input.runId, input.candidateId].every(
        (v) => typeof v === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(v),
      )
    )
      return reply(400, 'invalid');
    const operators = env.OPERATOR_IDS.split(',')
      .map((v) => v.trim())
      .filter(Boolean);
    if (input.operation !== 'observe-receipt' && !operators.includes(input.actor))
      return reply(403, 'refused');
    try {
      const record = await env.RECOVERY.get(
        'live-mail-trials/live-mail-trial/plans/' + input.runId + '.json',
      );
      if (!record) return reply(409, 'unregistered');
      const plan = await record.json<TrialPlan>();
      const key = {
        target: 'live-mail-trial',
        trial: input.trial,
        runId: input.runId,
        candidateId: input.candidateId,
      };
      const store = trialStore(env.RECOVERY);
      const runner = new TrialRunner({
        store,
        port: withTrialConfiguration(store, env.TRIAL_CONTROL),
        now: () => new Date(),
      });
      const operation =
        input.operation === 'observe-receipt'
          ? { ...key, operation: input.operation, receipt: input.receipt! }
          : { ...key, operation: input.operation };
      if (
        input.operation === 'observe-receipt' &&
        !plan.cases.some((c) => c.id === input.receipt?.caseId && c.tester === input.actor)
      )
        return reply(403, 'refused');
      const outcome = await runTrialOperation(runner, plan, operation, input.actor, operators);
      return reply(200, outcome);
    } catch {
      return reply(409, 'trial requires reconciliation or valid inputs');
    }
  },
};
