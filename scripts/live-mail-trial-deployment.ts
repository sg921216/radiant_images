import { TrialConfiguration } from './live-mail-trial-configuration';
import { trialStore } from './live-mail-trial-store';

export type DeploymentBindings = {
  RECOVERY: R2Bucket;
  TRIAL_ACCOUNT_ID: string;
  TRIAL_DEPLOY_TOKEN: string;
  TRIAL_WEB_WORKER: string;
  TRIAL_API_WORKER: string;
};
type Change = {
  kind: 'sender' | 'binding';
  service: 'web' | 'api';
  previousVersion: string;
  version: string;
  restoreRun?: string;
};
type Deployment = { versions: { version_id: string; percentage: number }[]; created_on: string };
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
export async function deployTrialVersion(
  env: DeploymentBindings,
  id: string,
  expectedVersion: string,
  call: typeof fetch = fetch,
) {
  if (!uuid.test(id) || !/^[a-f\d]{32}$/.test(env.TRIAL_ACCOUNT_ID) || !env.TRIAL_DEPLOY_TOKEN)
    throw Error('Invalid deployment configuration');
  const prefix = 'live-mail-trials/live-mail-trial/changes/' + id;
  const plan = await env.RECOVERY.get(prefix + '.json');
  if (!plan) throw Error('Unregistered change');
  const change = await plan.json<Change>();
  if (
    !['sender', 'binding'].includes(change.kind) ||
    !['web', 'api'].includes(change.service) ||
    (change.kind === 'sender' && change.service !== 'api') ||
    !uuid.test(change.version) ||
    change.version !== expectedVersion ||
    !uuid.test(change.previousVersion) ||
    change.version === change.previousVersion
  )
    throw Error('Invalid version change');
  const service = change.service === 'web' ? env.TRIAL_WEB_WORKER : env.TRIAL_API_WORKER;
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(service)) throw Error('Invalid designated Worker');
  const url =
    'https://api.cloudflare.com/client/v4/accounts/' +
    env.TRIAL_ACCOUNT_ID +
    '/workers/scripts/' +
    service +
    '/deployments';
  const headers = {
    Authorization: 'Bearer ' + env.TRIAL_DEPLOY_TOKEN,
    'Content-Type': 'application/json',
  };
  async function active() {
    const response = await call(url, { headers, redirect: 'manual' }).catch(() => null);
    if (!response?.ok) {
      const failure = await response?.json<{ errors?: { code?: number }[] }>().catch(() => null);
      const code = failure?.errors?.[0]?.code;
      await env.RECOVERY.put(
        prefix + '/last-read-failure.json',
        JSON.stringify({
          httpStatus: response?.status ?? null,
          providerCode: Number.isSafeInteger(code) ? code : null,
        }),
      );
      throw Error('Unable to verify active deployment');
    }
    const { success, result } = await response.json<{
      success: boolean;
      result: { deployments: Deployment[] };
    }>();
    const latest = result?.deployments
      ?.slice()
      .sort((a, b) => b.created_on.localeCompare(a.created_on))[0]?.versions;
    if (!success || latest?.length !== 1 || latest[0]?.percentage !== 100)
      throw Error('Unverified active version');
    return latest[0].version_id;
  }
  const storage = trialStore(env.RECOVERY);
  const gate = new TrialConfiguration(storage);
  const edit = 'deployment-' + id;
  const identity = JSON.stringify([
    change.kind,
    service,
    change.previousVersion,
    change.version,
    change.restoreRun ?? null,
  ]);
  async function refused(): Promise<never> {
    await gate.endEdit(edit);
    throw Error('Registered deployment was refused');
  }
  const rejected = await storage.read(prefix + '/rejected');
  if (rejected) {
    if (rejected.value !== identity) throw Error('Deployment registration changed');
    return refused();
  }
  const done = await storage.read(prefix + '/done');
  if (done) {
    if (done.value !== identity) throw Error('Deployment registration changed');
    await gate.endEdit(edit);
    return 'deployed';
  }
  if (change.restoreRun !== undefined) {
    const row = await storage.read('live-mail-trials/live-mail-trial/owner');
    const claim = row && JSON.parse(row.value);
    const pinned =
      change.service === 'api' ? claim?.artifacts?.apiVersion : claim?.artifacts?.webVersion;
    if (
      !change.restoreRun ||
      claim?.runId !== change.restoreRun ||
      claim?.phase !== 'closing' ||
      claim?.failed !== true ||
      change.kind !== 'binding' ||
      change.version !== pinned
    )
      throw Error('Version is not the failed owner’s original candidate');
  }
  await gate.admitDeployment(edit, change.kind, change.restoreRun);
  const current = await active();
  const sent = await storage.read(prefix + '/submitted');
  const cancelled = 'cancelled:' + identity;
  if (sent?.value === cancelled) return refused();
  if (sent && sent.value !== identity) throw Error('Deployment registration changed');
  if (!sent && current !== change.previousVersion) {
    if (await storage.write(prefix + '/submitted', null, cancelled)) return refused();
    throw Error('Starting version changed');
  }
  if (!sent && (await storage.write(prefix + '/submitted', null, identity))) {
    const response = await call(url, {
      method: 'POST',
      headers,
      redirect: 'manual',
      body: JSON.stringify({
        strategy: 'percentage',
        versions: [{ version_id: change.version, percentage: 100 }],
      }),
    });
    if ([400, 401, 403, 404, 422].includes(response.status)) {
      const failure = await response.json<{ success?: boolean }>().catch(() => null);
      if (failure?.success === false) {
        await storage.write(prefix + '/rejected', null, identity);
        return refused();
      }
    }
    if (!response.ok) throw Error('Deployment requires reconciliation');
  }
  if ((await active()) !== change.version) throw Error('Deployment requires reconciliation');
  if (
    !(await storage.write(prefix + '/done', null, identity)) &&
    (await storage.read(prefix + '/done'))?.value !== identity
  )
    throw Error('Conflicting deployment result');
  await gate.endEdit(edit);
  return 'deployed';
}
