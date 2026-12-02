import { readFile } from 'node:fs/promises';

const { LIVE_TRIAL_ORIGIN, LIVE_TRIAL_TOKEN, GITHUB_EVENT_PATH, TRIAL_ACTOR_ID } = process.env;
if (!LIVE_TRIAL_ORIGIN || !LIVE_TRIAL_TOKEN || !GITHUB_EVENT_PATH || !TRIAL_ACTOR_ID)
  throw Error('Protected trial environment is incomplete');
const url = new URL(LIVE_TRIAL_ORIGIN);
if (url.protocol !== 'https:' || url.origin !== LIVE_TRIAL_ORIGIN)
  throw Error('Invalid protected trial origin');
const { inputs } = JSON.parse(await readFile(GITHUB_EVENT_PATH, 'utf8'));
const { operation, trial, runId, candidateId } = inputs;
let actor = TRIAL_ACTOR_ID;
if (
  process.env.TRIAL_TRIGGERING_ACTOR &&
  process.env.TRIAL_TRIGGERING_ACTOR !== process.env.GITHUB_ACTOR
) {
  const user = await fetch(
    new URL(
      '/users/' + encodeURIComponent(process.env.TRIAL_TRIGGERING_ACTOR),
      process.env.GITHUB_API_URL,
    ),
    { redirect: 'error' },
  );
  if (!user.ok) throw Error('Cannot verify the identity requesting the rerun');
  const identity = (await user.json()) as { id: number };
  if (!Number.isSafeInteger(identity.id) || identity.id <= 0) throw Error('Unknown GitHub actor');
  actor = String(identity.id);
}
const receipt = operation === 'observe-receipt' ? JSON.parse(inputs.receipt) : undefined;
if (
  receipt &&
  Object.keys(receipt).some(
    (k) => !['caseId', 'receivedAt', 'senderMatches', 'mailboxMatches', 'fieldsMatch'].includes(k),
  )
)
  throw Error('Unexpected receipt field');
const headers: Record<string, string> = {
  'Content-Type': 'application/json',
  Authorization: 'Bearer ' + LIVE_TRIAL_TOKEN,
};
if (process.env.TRIAL_ACCESS_ID && process.env.TRIAL_ACCESS_SECRET) {
  headers['CF-Access-Client-Id'] = process.env.TRIAL_ACCESS_ID;
  headers['CF-Access-Client-Secret'] = process.env.TRIAL_ACCESS_SECRET;
}
const response = await fetch(new URL('/trial', url), {
  method: 'POST',
  redirect: 'error',
  headers,
  body: JSON.stringify({ actor, operation, trial, runId, candidateId, receipt }),
});
if (!response.ok) throw Error('Protected trial returned HTTP ' + response.status);
const { outcome } = (await response.json()) as { outcome: string };
if (
  !['active', 'preparing', 'closing', 'waiting', 'observed', 'passed', 'failed'].includes(outcome)
)
  throw Error('Unexpected trial response');
console.log('Trial outcome:', outcome);
if (outcome === 'failed') process.exitCode = 1;
