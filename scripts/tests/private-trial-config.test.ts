import { expect, test } from 'vitest';
import { unstable_readConfig } from 'wrangler';
import { trialConfigs } from '../prepare-live-mail-trial';

const inventory = {
  accountId: '0'.repeat(32),
  apiWorker: 'trial-api',
  webWorker: 'trial-web',
  controlWorker: 'trial-control',
  operatorWorker: 'trial-operator',
  webOrigin: 'https://web.example.invalid',
  apiOrigin: 'https://api.example.invalid',
  databaseName: 'trial-db',
  databaseId: '00000000-0000-0000-0000-000000000001',
  mediaBucket: 'trial-media',
  recoveryBucket: 'trial-recovery',
  probeClient: 'synthetic',
  operatorIds: [],
};
test('mail setup rejects production and synthetic rehearsal resources even before packaging', () => {
  const production = unstable_readConfig({ config: 'apps/api/wrangler.acceptance.toml' });
  const id = production.d1_databases.find(
    (row: { binding: string }) => row.binding === 'DB',
  )!.database_id!;
  for (const change of [
    { databaseId: id.toUpperCase() },
    { mediaBucket: 'radiant-images-media' },
    { recoveryBucket: 'ri-private-candidate-qa-recovery' },
    { apiWorker: 'ri-cutover-rehearsal-qa-api' },
    { webWorker: 'ri-disposable-recovery-qa-web' },
    { operatorWorker: 'radiant-images-api' },
  ])
    expect.soft(() => trialConfigs({ ...inventory, ...change })).toThrow(/isolated/i);
});

test('a dormant private target needs no operator identities and disables sending on its API', () => {
  const configs = trialConfigs({ ...inventory, liveSending: false });
  expect(configs.api.vars).toMatchObject({ TRIAL_LIVE_SENDING: 'disabled' });
  expect(configs.operator.vars.OPERATOR_IDS).toBe('');
  for (const config of Object.values(configs)) {
    expect(config.routes).toEqual([]);
    expect(config.preview_urls).toBe(false);
    expect(config.workers_dev).toBe(false);
  }
  expect(() => trialConfigs({ ...inventory, liveSending: true })).toThrow();
  expect(trialConfigs(inventory).api.vars.TRIAL_LIVE_SENDING).toBe('disabled');
  expect(trialConfigs({ ...inventory, operatorIds: ['123'] }).api.vars.TRIAL_LIVE_SENDING).toBe(
    'disabled',
  );
  expect(
    trialConfigs({ ...inventory, operatorIds: ['123'], liveSending: true }).api.vars
      .TRIAL_LIVE_SENDING,
  ).toBe('enabled');
});

test('a manual tester run shares the private target and creates no hostname before Access is configured', () => {
  const tester = {
    worker: 'trial-tester',
    runId: 'inquiries',
    candidateId: 'candidate',
    testerId: '123',
    email: 'tester@example.invalid',
    issuer: 'https://test.cloudflareaccess.com',
    audience: 'a'.repeat(64),
  };
  const config = trialConfigs({ ...inventory, tester });
  expect(config.tester).toMatchObject({
    routes: [],
    workers_dev: false,
    preview_urls: false,
    assets: { run_worker_first: true },
    vars: { TRIAL_RUN_ID: 'inquiries', TRIAL_CANDIDATE_ID: 'candidate' },
  });
  expect(config.operator.vars.TRIAL_TESTER_RUN_ID).toBe('inquiries');
  expect(config.tester!.services).toEqual(config.control.services);
  expect(() =>
    trialConfigs({ ...inventory, tester: { ...tester, worker: inventory.apiWorker } }),
  ).toThrow();
});
