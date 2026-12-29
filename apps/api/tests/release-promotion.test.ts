import { env } from 'cloudflare:workers';
import { applyD1Migrations, evictDurableObject, reset } from 'cloudflare:test';
import { beforeEach, expect, test } from 'vitest';
import { defaultDescriptions } from '@radiant/shared/schemas/siteContent';
import { controlFixture } from './helpers/release';
import { sessionGeneration } from '../src/services/sessionShare';
import { seedLocalDatabase } from '../src/db/seedData';
import { captureInstallation } from '../../../scripts/release-capture';
import { promoteDeployment } from '../../../scripts/release-promotion-runner';
import { trialStore } from '../../../scripts/live-mail-trial-store';
import type { ReleaseIntent } from '../../../scripts/release-owner';

beforeEach(async () => {
  await seedLocalDatabase(env.DB, true);
});

async function setup(from: 'on' | 'off', to: 'on' | 'off', initial = false) {
  const starting = { apiVersion: crypto.randomUUID(), webVersion: crypto.randomUUID() };
  const prior = {
    ...starting,
    api: '1'.repeat(64),
    web: '2'.repeat(64),
    assets: '3'.repeat(64),
    sharingMode: from,
  };
  const releaseId = 'publish',
    target = 'studio',
    key = 'release/studio/owner';
  const signingGeneration = await sessionGeneration(env);
  const plan: ReleaseIntent = {
    target,
    releaseId,
    starting,
    signingGeneration,
    schema: '0004',
    operation: from === 'off' && to === 'on' ? 'activate-sharing' : 'promote',
    intended: {
      ...prior,
      ...(from === to && { api: '4'.repeat(64), web: '5'.repeat(64), assets: '6'.repeat(64) }),
      sharingMode: to,
      apiVersion: 'pending-api',
      webVersion: from === to ? 'pending-web' : starting.webVersion,
    },
  };
  const api = (version: string, mode: string, delivery: string) =>
    controlFixture({
      version,
      enabled: String(mode === 'on'),
      ...(mode === 'on' && { delivery }),
      ...(initial && version === starting.apiVersion && { startClosed: 'old' }),
    });
  let ops = await api(starting.apiVersion, from, prior.api);
  const at = new Date().toISOString();
  const old = {
    intent: {
      ...plan,
      operation: initial ? 'publish-bounded-001' : 'promote',
      schema: initial ? '0003' : '0004',
      releaseId: 'old',
      intended: prior,
      signingGeneration: initial ? undefined : signingGeneration,
    },
    phase: 'finished',
    pending: null,
    openedAt: at,
    finished: { at, result: { ...starting, api: true, web: true } },
    ...(!initial && { signing: { approved: signingGeneration, retired: [] } }),
  };
  await trialStore(env.RECOVERY).write(
    key,
    null,
    JSON.stringify({ coordinator: true, target, releaseId: 'old' }),
  );
  await ops.stub().writeRelease(key, null, JSON.stringify(old));
  const input = {
    releaseId,
    plan,
    prior,
    scope: 'b'.repeat(64),
    schema: initial ? ('0003' as const) : ('0004' as const),
  };
  const record = async () => JSON.parse((await ops.stub().readRelease(key))!.value);
  const command = (action: string, fields: object = {}, token?: string) =>
    ops.call('release/promotion', { ...input, action, ...fields }, token);
  const capture = (bound: ReleaseIntent, pauseId: string) =>
    captureInstallation(
      bound,
      pauseId,
      ops.call,
      {
        CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
        D1_DATABASE_ID: crypto.randomUUID(),
        CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
      },
      async () => Response.json({ success: true, result: { bookmark: 'native' } }),
    );
  return {
    input,
    command,
    record,
    capture,
    get ops() {
      return ops;
    },
    async switchApi(version: string, mode: string, digest: string) {
      ops = await api(version, mode, digest);
    },
  };
}

test.each([
  ['off', 'on'],
  ['on', 'off'],
  ['on', 'on'],
  ['off', 'off'],
] as const)(
  'private promotion from %s to %s reserves only matching inactive versions and retains ownership',
  async (from, to) => {
    const f = await setup(from, to);
    const { plan, prior } = f.input;
    const before = await f.record();
    expect((await f.command('claim', {}, f.ops.reader)).status).toBe(403);
    expect((await f.command('claim', { prior: { ...prior, assets: 'e'.repeat(64) } })).status).toBe(
      409,
    );
    if (from === 'off' && to === 'on')
      expect((await f.command('claim', { plan: { ...plan, operation: 'promote' } })).status).toBe(
        409,
      );
    expect(await f.record()).toEqual(before);
    expect((await f.command('claim')).status).toBe(200);
    const rival = { releaseId: 'rival', plan: { ...plan, releaseId: 'rival' } };
    expect((await f.command('claim', rival)).status).toBe(409);
    expect((await f.command('reserve', { service: 'api', scope: 'f'.repeat(64) })).status).toBe(
      409,
    );
    expect((await f.command('begin', { effect: 'block' })).status).toBe(409);
    if (from !== to) expect((await f.command('reserve', { service: 'web' })).status).toBe(409);
    const reserve = () => f.command('reserve', { service: 'api' });
    const first = await (await reserve()).json<{ tag: string; upload: boolean }>();
    expect(first.upload).toBe(true);
    await evictDurableObject(f.ops.stub());
    expect(await (await reserve()).json()).toMatchObject({ tag: first.tag, upload: false });
    const bind = (version: string) =>
      f.command('bind', { service: 'api', tag: first.tag, version });
    expect((await bind(prior.apiVersion)).status).toBe(409);
    const version = crypto.randomUUID();
    expect((await bind(version)).status).toBe(200);
    expect((await bind(crypto.randomUUID())).status).toBe(409);
    expect((await f.record()).intent.intended.apiVersion).toBe(version);
    expect((await f.command('begin', { effect: 'deploy-api' })).status).toBe(409);
  },
);

test('protected activation checks the deployed mode, capture and held delivery before releasing ownership', async () => {
  const f = await setup('off', 'on');
  const { releaseId, plan } = f.input;
  const ok = async (action: string, fields: object = {}) => {
    const res = await f.command(action, fields);
    expect(res.status, action + ' ' + Reflect.get(fields, 'effect')).toBe(200);
    return res.json<{
      tag: string;
      pending: { token: string };
      opening: { openingId: string };
      phase: string;
    }>();
  };
  await ok('claim');
  const tag = (await ok('reserve', { service: 'api' })).tag;
  const version = crypto.randomUUID();
  await ok('bind', { service: 'api', tag, version });
  const begin = async (effect: string, fields: object = {}) =>
    (await ok('begin', { effect, ...fields })).pending.token;
  const complete = (effect: string, token: string) => ok('complete', { effect, token });
  const block = await begin('block');
  expect(
    (await f.command('complete', { effect: 'block', token: crypto.randomUUID() })).status,
  ).toBe(409);
  await complete('block', block);
  await f.ops.call('schedules/pause', { releaseId });
  const { pauseId } = await f.ops.status();
  expect((await f.command('begin', { effect: 'deploy-api' })).status).toBe(409);
  const intended = { ...plan.intended, apiVersion: version };
  await f.capture({ ...plan, intended }, pauseId);
  const deploy = await begin('deploy-api');
  await f.switchApi(version, 'off', intended.api);
  expect((await f.command('complete', { effect: 'deploy-api', token: deploy })).status).toBe(409);
  expect((await f.ops.status()).state).toBe('paused');
  await f.switchApi(version, 'on', intended.api);
  await complete('deploy-api', deploy);
  const resume = await begin('resume', { pauseId, defaults: defaultDescriptions });
  expect((await f.ops.call('schedules/resume', { releaseId, pauseId })).status).toBe(200);
  await evictDurableObject(f.ops.stub());
  await complete('resume', resume);
  const { openingId } = (await ok('opening')).opening;
  const attempt = { releaseId, openingId };
  const evidence = {
    effect: 'open',
    openingId,
    probe: {
      ...intended,
      releaseId,
      target: plan.target,
      pauseId,
      signingGeneration: plan.signingGeneration,
      checkedAt: new Date().toISOString(),
      apiBlocked: true,
      webBlocked: true,
      ownerActivity: true,
      issued: 0,
      sent: 0,
      shared: true,
      view: 'verification_required',
      revoked: 'not_available',
    },
    delivery: {
      ...intended,
      releaseId,
      apiBlocked: true,
      webBlocked: true,
      inquiryRunId: 'inquiry',
      verificationRunId: 'verification',
      deliveryDigest: intended.api,
      senderProfileId: '7'.repeat(64),
      destinationProfileId: '8'.repeat(64),
    },
  };
  expect((await f.command('begin', evidence)).status).toBe(409);
  expect((await f.ops.call('release/settings/hold', attempt)).status).toBe(200);
  expect(
    (
      await f.command('begin', {
        ...evidence,
        delivery: { ...evidence.delivery, deliveryDigest: '0'.repeat(64) },
      })
    ).status,
  ).toBe(409);
  const opening = await begin('open', evidence);
  await evictDurableObject(f.ops.stub());
  expect(await f.ops.stub().beginWrite('settings')).toBeNull();
  await complete('open', opening);
  const result = { apiVersion: version, webVersion: intended.webVersion, api: true, web: true };
  expect((await f.command('finish', { result })).status).toBe(409);
  await ok('confirm', { openingId, external: result });
  expect((await f.ops.call('release/settings/release', attempt)).status).toBe(200);
  expect((await ok('finish', { result })).phase).toBe('finished');
  expect(await f.record()).toMatchObject({ delivery: evidence.delivery, finished: { result } });
});

async function exercise(from: 'on' | 'off', to: 'on' | 'off', initial = false) {
  if (initial) {
    await reset();
    await applyD1Migrations(
      env.DB,
      env.TEST_MIGRATIONS.filter((m) => /^000[1-3]_/.test(m.name)),
    );
    await seedLocalDatabase(env.DB, true, '001');
  }
  const f = await setup(from, to, initial);
  const { input } = f;
  const { plan, prior, releaseId } = input;
  const active = { ...plan.starting };
  const actions: string[] = [];
  let schema = input.schema,
    blocked = false;
  const tags = new Map<string, string>();
  const losses = new Set<string>();
  const interrupt = (action: string) => {
    actions.push(action);
    if (losses.delete(action)) throw Error('lost ' + action);
  };
  const run = (choice: 'deploy' | 'recover' | 'repair' = 'deploy') =>
    promoteDeployment(input, choice, {
      apiOrigin: env.API_ORIGIN,
      control: async (route, body) => {
        if (route === 'release/settings/hold') interrupt('before-hold');
        const response = await f.ops.call(route, body);
        if (route === 'schedules/resume') interrupt('resume');
        return response;
      },
      inspect: async () => ({ ...active, schema, crons: ['*/5 * * * *', '0 3 * * *'] }),
      preflight: async () => interrupt('preflight'),
      block: async () => {
        blocked = true;
        interrupt('block');
      },
      verifyBlock: async () => {
        if (!blocked) throw Error('not closed');
      },
      verifyOpen: async () => {
        if (blocked) throw Error('not open');
      },
      capture: async (bound, pauseId) => {
        expect(blocked).toBe(true);
        await f.capture(bound, pauseId);
        interrupt('capture');
      },
      descriptions: async () => {
        expect(blocked).toBe(true);
        return defaultDescriptions;
      },
      upload: async (service, tag) => {
        const version = crypto.randomUUID();
        tags.set(tag, version);
        interrupt('upload-' + service);
        return version;
      },
      lookup: async (_, tag) => tags.get(tag)!,
      bookmark: async () => 'native',
      migrate: async () => {
        await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
        schema = '0004';
        interrupt('migrate');
      },
      deploy: async (version) => {
        const pair = version === prior.apiVersion ? prior : plan.intended;
        await f.switchApi(
          version,
          losses.delete('wrong-mode') ? 'off' : pair.sharingMode,
          pair.api,
        );
        active.apiVersion = version;
        interrupt('deploy-api');
      },
      deployWeb: async (version) => {
        active.webVersion = version;
        interrupt('deploy-web');
      },
      checkSite: async (stage) => {
        expect(blocked).toBe(stage === 'private');
        interrupt(stage);
      },
      verifyRestoredImages: async (opening) => {
        expect(opening).toMatchObject({
          ...active,
          target: plan.target,
          releaseId,
          apiOrigin: env.API_ORIGIN,
        });
        expect(blocked).toBe(false);
        expect(await f.record()).toMatchObject({ phase: 'open', opening: { state: 'held' } });
        interrupt('images');
      },
      probe: async (pair) => {
        expect((await f.ops.status()).state).toBe('running');
        interrupt('probe');
        return {
          sharingMode: pair.sharingMode,
          ownerActivity: true,
          issued: 0,
          sent: 0,
          ...(pair.sharingMode === 'on'
            ? { shared: true, view: 'verification_required', revoked: 'not_available' }
            : { owner: 'session_sharing_off', clients: Array(4).fill('not_available') }),
        };
      },
      delivery: async (pair, openingId) => {
        expect((await f.record()).opening).toMatchObject({ openingId, state: 'held' });
        interrupt('delivery');
        return {
          ...pair,
          releaseId,
          apiBlocked: true,
          webBlocked: true,
          inquiryRunId: 'inquiry',
          ...(pair.sharingMode === 'on' && {
            verificationRunId: 'verification',
            deliveryDigest: pair.api,
          }),
          senderProfileId: '7'.repeat(64),
          destinationProfileId: '8'.repeat(64),
        };
      },
      open: async () => {
        interrupt('before-open');
        blocked = false;
        interrupt('open');
      },
    });
  return {
    run,
    f,
    actions,
    losses,
    active,
    get blocked() {
      return blocked;
    },
  };
}

test.each([
  ['off', 'on'],
  ['on', 'off'],
  ['on', 'on'],
  ['off', 'off'],
] as const)(
  'promotion runner reconciles interrupted %s to %s without duplicating effects',
  async (from, to) => {
    const g = await exercise(from, to);
    for (const action of [
      'upload-api',
      'block',
      'deploy-api',
      ...(from === to ? ['deploy-web'] : []),
      'resume',
      'open',
    ]) {
      g.losses.add(action);
      await expect(g.run()).rejects.toThrow('lost ' + action);
      await evictDurableObject(g.f.ops.stub());
    }
    expect((await g.f.record()).opening.state).toBe('held');
    expect((await g.run()).phase).toBe('finished');
    expect(g.blocked).toBe(false);
    for (const name of ['upload-api', 'block', 'deploy-api', 'resume', 'probe', 'open', 'external'])
      expect(
        g.actions.filter((a) => a === name),
        name,
      ).toHaveLength(1);
    expect(g.actions.filter((a) => a === 'deploy-web')).toHaveLength(from === to ? 1 : 0);
    expect(await g.f.record()).toMatchObject({
      phase: 'finished',
      finished: { result: g.active },
      opening: { state: 'released' },
    });
  },
  20000,
);
test.each(['probe', 'before-hold', 'delivery', 'external', 'images'])(
  'failed %s keeps the latest data and recovers only the verified version pair',
  async (failure) => {
    const g = await exercise(failure === 'delivery' ? 'off' : 'on', 'on');
    const { prior } = g.f.input;
    g.losses.add(failure);
    await expect(g.run()).rejects.toThrow('lost ' + failure);
    expect(g.blocked).toBe(true);
    expect((await g.f.ops.status()).state).toBe('paused');
    const interrupted = await g.f.record();
    expect(interrupted.phase).toBe('capture');
    expect(interrupted.capture.pauseId).not.toBe(interrupted.writeResume.pauseId);
    await evictDurableObject(g.f.ops.stub());
    await expect(g.run()).rejects.toThrow();
    expect((await g.run('recover')).phase).toBe('finished');
    expect(g.active).toEqual(g.f.input.plan.starting);
    expect(await g.f.record()).toMatchObject({
      recovery: { pair: prior, strategy: 'code' },
      delivery: { api: prior.api },
    });
  },
  20000,
);
test('initial cutover reconciles migration against the captured bookmark before deploying V1', async () => {
  const g = await exercise('off', 'off', true);
  g.losses.add('migrate');
  await expect(g.run()).rejects.toThrow('lost migrate');
  expect(g.blocked).toBe(true);
  await evictDurableObject(g.f.ops.stub());
  expect((await g.run()).phase).toBe('finished');
  expect(g.actions.filter((a) => a === 'migrate')).toHaveLength(1);
  expect(g.actions.indexOf('capture')).toBeLessThan(g.actions.indexOf('migrate'));
  expect(g.actions.indexOf('migrate')).toBeLessThan(g.actions.indexOf('deploy-api'));
}, 20000);

test('wrong-mode activation keeps both admissions closed and permits only recovery of the prior off version', async () => {
  const g = await exercise('off', 'on');
  g.losses.add('wrong-mode');
  await expect(g.run()).rejects.toThrow();
  expect(g.blocked).toBe(true);
  expect((await g.f.ops.status()).state).toBe('paused');
  expect(g.actions).not.toContain('resume');
  await evictDurableObject(g.f.ops.stub());
  expect((await g.run('recover')).phase).toBe('finished');
  expect(g.active).toEqual(g.f.input.plan.starting);
  expect(g.actions.filter((a) => a === 'probe')).toHaveLength(1);
}, 20000);
test('a changed sender on a restarted upload refuses before deployment or closure', async () => {
  const g = await exercise('on', 'on');
  g.losses.add('upload-web');
  await expect(g.run()).rejects.toThrow('lost upload-web');
  g.losses.add('preflight');
  await expect(g.run()).rejects.toThrow('lost preflight');
  expect(g.actions).not.toContain('block');
  expect(g.active).toEqual(g.f.input.plan.starting);
}, 20000);
test.each(['deploy-web', 'deploy-api', 'resume', 'open'])(
  'interrupted recovery reconciles %s without repeating the previous update',
  async (step) => {
    const g = await exercise('on', 'on');
    g.losses.add('probe');
    await expect(g.run()).rejects.toThrow('lost probe');
    g.losses.add(step);
    await expect(g.run('recover')).rejects.toThrow('lost ' + step);
    await evictDurableObject(g.f.ops.stub());
    expect((await g.run('recover')).phase).toBe('finished');
    expect(g.actions.filter((a) => a === 'deploy-api')).toHaveLength(2);
    expect(g.actions.filter((a) => a === 'deploy-web')).toHaveLength(2);
    expect(g.active).toEqual(g.f.input.plan.starting);
  },
  20000,
);
test('a second delivery mismatch on the recovered pair requires another fresh check without redeployment', async () => {
  const g = await exercise('off', 'on');
  for (const choice of ['deploy', 'recover'] as const) {
    g.losses.add('delivery');
    await expect(g.run(choice)).rejects.toThrow('lost delivery');
    expect(g.blocked).toBe(true);
    expect((await g.f.ops.status()).state).toBe('paused');
    await evictDurableObject(g.f.ops.stub());
  }
  expect((await g.run('recover')).phase).toBe('finished');
  expect(g.actions.filter((a) => a === 'deploy-api')).toHaveLength(2);
  expect(g.actions.filter((a) => a === 'delivery')).toHaveLength(3);
}, 20000);

test('a lost opening request keeps Settings closed until verified reclosure', async () => {
  const g = await exercise('off', 'on');
  g.losses.add('before-open');
  await expect(g.run()).rejects.toThrow('lost before-open');
  expect(g.blocked).toBe(true);
  expect(await g.f.ops.stub().beginWrite('settings')).toBeNull();
  await evictDurableObject(g.f.ops.stub());
  await expect(g.run()).rejects.toThrow();
  expect((await g.f.ops.status()).state).toBe('paused');
  expect((await g.f.record()).opening).toMatchObject({ state: 'released', outcome: 'blocked' });
  expect((await g.run('recover')).phase).toBe('finished');
  expect(g.actions.filter((a) => a === 'open')).toHaveLength(1);
}, 20000);

test('initial V1 delivery failure can recheck the same deployment without repeating migration or restoring 001', async () => {
  const g = await exercise('off', 'off', true);
  g.losses.add('delivery');
  await expect(g.run()).rejects.toThrow('lost delivery');
  const before = await g.f.record();
  expect(before.initialCutover).toBe(true);
  expect(before.capture.pauseId).not.toBe(before.writeResume.pauseId);
  await expect(g.run('recover')).rejects.toThrow();
  expect((await g.run()).phase).toBe('finished');
  expect(g.actions.filter((a) => a === 'deploy-api')).toHaveLength(1);
  expect(g.actions.filter((a) => a === 'migrate')).toHaveLength(1);
}, 20000);

test('first cutover repair binds one new qualified API version to the fresh V1 capture', async () => {
  const g = await exercise('off', 'off', true);
  g.losses.add('external');
  await expect(g.run()).rejects.toThrow('lost external');
  const before = await g.f.record();
  const deployed = { ...g.active };
  expect(before.capture.pauseId).not.toBe(before.writeResume.pauseId);
  for (const step of ['upload-api', 'deploy-api']) {
    g.losses.add(step);
    await expect(g.run('repair')).rejects.toThrow('lost ' + step);
    expect(g.blocked).toBe(true);
    expect((await g.f.ops.status()).state).toBe('paused');
    await evictDurableObject(g.f.ops.stub());
    await expect(g.run()).rejects.toThrow();
  }
  expect((await g.run('repair')).phase).toBe('finished');
  expect(g.active.apiVersion).not.toBe(deployed.apiVersion);
  expect(g.active.apiVersion).not.toBe(g.f.input.prior.apiVersion);
  expect(g.active.webVersion).toBe(deployed.webVersion);
  expect(await g.f.record()).toMatchObject({
    recovery: {
      strategy: 'repair',
      pair: { ...before.intent.intended, ...g.active },
      sourcePauseId: before.capture.pauseId,
    },
    finished: { result: g.active },
  });
  for (const name of ['upload-api', 'deploy-api'])
    expect(g.actions.filter((a) => a === name)).toHaveLength(2);
  for (const name of ['migrate', 'deploy-web'])
    expect(g.actions.filter((a) => a === name)).toHaveLength(1);
}, 20000);

test('first cutover repair cannot acquire a target or replace an ordinary V1 rollback', async () => {
  const g = await exercise('on', 'on');
  await expect(g.run('repair')).rejects.toThrow();
  expect(g.actions).toHaveLength(0);
  g.losses.add('probe');
  await expect(g.run()).rejects.toThrow('lost probe');
  await expect(g.run('repair')).rejects.toThrow();
  expect((await g.run('recover')).phase).toBe('finished');
}, 20000);
