import { expect, test } from 'vitest';
import { trialConfigs } from '../prepare-live-mail-trial';

test('a dormant private target needs no operator identities and disables sending on its API', () => {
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
