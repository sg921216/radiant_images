import { TrialRunner, type Receipt, type TrialKey, type TrialPlan } from './live-mail-trial';

type Operation =
  | (TrialKey & { operation: 'start' | 'recover' | 'finish' })
  | (TrialKey & { operation: 'observe-receipt'; receipt: Receipt });

// The private operator entry supplies authenticated identities and an approved roster.
// Dispatch parameters from the caller can select a plan, never amend one.
export async function runTrialOperation(
  runner: TrialRunner,
  plan: TrialPlan,
  input: Operation,
  actor: string,
  operators: readonly string[],
) {
  if (
    !actor ||
    input.target !== plan.target ||
    input.trial !== plan.trial ||
    input.runId !== plan.runId ||
    input.candidateId !== plan.candidateId
  )
    throw Error('Unapproved trial identity');
  if (input.operation === 'observe-receipt') {
    await runner.observe(plan, actor, input.receipt);
    return 'observed';
  }
  if (!operators.includes(actor)) throw Error('Trial operator required');
  switch (input.operation) {
    case 'start':
      return runner.start(plan, async () => {
        for (const c of plan.cases) await runner.dispatch(plan, c.id);
      });
    case 'recover':
      return runner.recover(plan);
    case 'finish':
      return runner.finish(plan);
    default:
      throw Error('Unknown trial operation');
  }
}
