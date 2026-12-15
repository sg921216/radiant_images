import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv, Env } from '../../env';
import { ApiFault, jsonBody, validate } from '../../middleware/validate';
import { isOwner } from '../../services/session';
import { ownerShare } from '../../services/sessionShare';
import type { Runtime } from '../../services/runtime';
import type { TrialKey, TrialPlan } from '../../../../../scripts/live-mail-trial';
import { TrialConfiguration } from '../../../../../scripts/live-mail-trial-configuration';
import { trialStore } from '../../../../../scripts/live-mail-trial-store';

const prefix = 'live-mail-trials/live-mail-trial/';
const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const scopeSchema = z.strictObject({ runId: id, candidateId: id, probeClient: id, apiVersion: id });
type Scope = z.infer<typeof scopeSchema>;
type Grant = { scope: Scope; sessionId: string; expiresAt: string };
const unavailable = () => new ApiFault(404, 'not_found', 'Trial authorization is unavailable.');
const changed = () =>
  new ApiFault(409, 'trial_scope_changed', 'Reload and review the registered inquiry trial.');

async function registeredScope(env: Env, runId: string): Promise<Scope> {
  if (
    env.TRIAL_TARGET !== 'live-mail-trial' ||
    !env.TRIAL_PROBE_CLIENT ||
    !id.safeParse(runId).success
  )
    throw unavailable();
  const file = await env.RECOVERY.get(prefix + 'plans/' + runId + '.json');
  const plan = await file?.json<TrialPlan>();
  if (
    !plan ||
    plan.target !== env.TRIAL_TARGET ||
    plan.trial !== 'T071' ||
    plan.runId !== runId ||
    plan.isolationApproved !== true
  )
    throw unavailable();
  return scopeSchema.parse({
    runId,
    candidateId: plan.candidateId,
    probeClient: env.TRIAL_PROBE_CLIENT,
    apiVersion: plan.artifacts.apiVersion,
  });
}
function sameScope(a: Scope, b: Scope) {
  return (
    a.runId === b.runId &&
    a.candidateId === b.candidateId &&
    a.apiVersion === b.apiVersion &&
    a.probeClient === b.probeClient
  );
}
export function trialReadRoutes(runtime: Runtime) {
  const routes = new Hono<AppEnv>();
  routes.get('/:runId', async (c) => c.json(await registeredScope(c.env, c.req.param('runId'))));
  routes.post('/:runId', async (c) => {
    const scope = await registeredScope(c.env, c.req.param('runId'));
    const requested = validate(scopeSchema, await jsonBody(c.req.raw));
    if (!sameScope(scope, requested)) throw changed();
    const owner = c.get('owner');
    const expiresAt = new Date(
      Math.min(runtime.now().getTime() + 3600000, Date.parse(owner.expiresAt)),
    ).toISOString();
    const grant: Grant = { scope, sessionId: owner.id, expiresAt };
    await c.env.RECOVERY.put(
      prefix + 'read-approvals/' + scope.runId + '.json',
      JSON.stringify(grant),
    );
    return c.json({ expiresAt });
  });
  return routes;
}

// This method is exposed only on the private TrialApi service binding.
export async function inquirySharingMode(env: Env, key: TrialKey, probeClient: string, now: Date) {
  if (key.trial !== 'T071' || key.target !== 'live-mail-trial') throw unavailable();
  const scope = await registeredScope(env, key.runId);
  if (
    key.candidateId !== scope.candidateId ||
    probeClient !== scope.probeClient ||
    env.TRIAL_VERSION?.id !== scope.apiVersion
  )
    throw changed();
  const item = await env.RECOVERY.get(prefix + 'read-approvals/' + scope.runId + '.json');
  const grant = await item?.json<Grant>();
  if (!grant || !sameScope(grant.scope, scope) || !(Date.parse(grant.expiresAt) > now.getTime()))
    throw unavailable();
  // The approval expires within the authenticated owner's inactivity window. Never
  // refresh that session from the controller. Logout removes the session immediately.
  const email = await env.DB.prepare(
    'SELECT owner_email FROM sessions WHERE id=? AND absolute_expires_at>?',
  )
    .bind(grant.sessionId, now.toISOString())
    .first<string>('owner_email');
  if (!email || !isOwner(env, email)) throw unavailable();
  const gate = new TrialConfiguration(trialStore(env.RECOVERY));
  const share = await ownerShare(
    { ...env, SESSION_SHARING_ENABLED: String(await gate.enabled()) },
    scope.probeClient,
  );
  return { sharingEnabled: share.sharingEnabled };
}
