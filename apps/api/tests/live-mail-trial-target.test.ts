import { createExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, expect, test, vi } from 'vitest';
import api, { TrialApi } from '../src';
import { productionRuntime } from '../src/services/runtime';
import { sha256 } from '../src/services/crypto';
import { privateTrialPort, trialPrefix } from '../../../scripts/live-mail-trial-target';
import {
  withTrialConfiguration,
  TrialConfiguration,
} from '../../../scripts/live-mail-trial-configuration';
import { trialStore } from '../../../scripts/live-mail-trial-store';
import { TrialRunner, type TrialPlan } from '../../../scripts/live-mail-trial';
import { deployTrialVersion } from '../../../scripts/live-mail-trial-deployment';
import { sharingFixture, clientInput } from './helpers/session-sharing';

afterEach(() => vi.restoreAllMocks());

async function targetFixture(trial: TrialPlan['trial']) {
  const f = await sharingFixture();
  let now = f.now;
  vi.spyOn(productionRuntime, 'now').mockImplementation(() => now);
  let sends = 0;
  vi.spyOn(productionRuntime, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.endsWith('/token')) return Response.json({ access_token: 'controlled' });
    if (url.endsWith('/sendAs'))
      return Response.json({ sendAs: [{ sendAsEmail: 'owner@example.invalid', isPrimary: true }] });
    if (url.endsWith('/messages/send')) return Response.json({ id: 'controlled-' + ++sends });
    if (url.endsWith('/siteverify'))
      return Response.json({ success: true, hostname: 'web.example.invalid', action: 'inquiry' });
    throw Error('Unexpected provider');
  });
  const target = 'live-mail-trial';
  const ctx = createExecutionContext();
  const bindings = {
    ...f.bindings,
    TRIAL_TARGET: target,
    TRIAL_LIVE_SENDING: 'enabled',
    TRIAL_VERSION: { id: 'api-trial', tag: 'candidate', timestamp: now.toISOString() },
  };
  const apiControl = new TrialApi(ctx, bindings);
  const artifacts = {
    web: '1'.repeat(64),
    assets: '2'.repeat(64),
    api: '3'.repeat(64),
    delivery: '4'.repeat(64),
    webVersion: 'web-trial',
    apiVersion: 'api-trial',
  };
  const plan: TrialPlan = {
    target,
    trial,
    candidateId: 'candidate',
    runId: 'run-a',
    artifacts,
    policyPublished: true,
    isolationApproved: true,
    cases: [],
  };
  let probe = '';
  for (let n = 0; n < 10; n++) {
    const id = 'trial-case-' + n;
    const email = 'tester' + (n % 2) + '@example.invalid';
    const created = await f.request('/admin/clients', 'POST', {
      ...clientInput,
      firstName: id,
      email,
    });
    const { id: summary } = await created.json<{ id: string }>();
    await f.share(summary, await f.read(summary));
    probe = summary;
    plan.cases.push({
      id,
      summary,
      tester: '123',
      mailbox: await sha256(trial === 'T071' ? 'inquiries@example.invalid' : email),
    });
  }
  const base = {
    TRIAL_TARGET: target,
    RECOVERY: env.RECOVERY,
    WEB_ORIGIN: f.bindings.WEB_ORIGIN,
    API_ORIGIN: f.bindings.API_ORIGIN,
    API: {
      fetch: (r: RequestInfo | URL, init?: RequestInit) =>
        Promise.resolve(api.fetch(new Request(r, init), bindings, ctx)),
    },
    API_CONTROL: apiControl,
    WEB: {
      fetch: async () => new Response(null, { headers: { 'X-Trial-Web-Version': 'web-trial' } }),
    },
    TRIAL_PROBE_CLIENT: probe,
    TRIAL_OWNER_TOKEN: f.headers.Authorization.slice(7),
  };
  await env.RECOVERY.put(
    trialPrefix + 'versions/web-trial/api-trial.json',
    JSON.stringify({ artifacts, candidateId: plan.candidateId }),
  );
  const store = trialStore(env.RECOVERY);
  const runner = (
    contact: Parameters<typeof privateTrialPort>[1] = async () => {
      throw Error('Unexpected browser');
    },
  ) =>
    new TrialRunner({
      port: withTrialConfiguration(store, privateTrialPort(base, contact)),
      store,
      now: () => new Date(),
    });
  return {
    runner,
    plan,
    apiControl,
    base,
    store,
    sends: () => sends,
    advance: () => {
      now = new Date(now.getTime() + 601000);
    },
  };
}

test('the private code target pins the real recipient, reconciles an accepted request after a lost reply, and hands off verified off', async () => {
  const f = await targetFixture('T073');
  expect(await f.runner().start(f.plan)).toBe('active');
  const submit = f.apiControl.submit.bind(f.apiControl);
  vi.spyOn(f.apiControl, 'submit').mockImplementationOnce(async (...args) => {
    expect((await submit(...args)).status).toBe(202);
    // Simulate loss of the response record after D1 confirmed provider acceptance.
    await env.RECOVERY.delete(trialPrefix + 'responses/' + args[2]);
    throw Error('Lost reply');
  });
  for (const [index, item] of f.plan.cases.entries()) {
    if (index === 5) f.advance();
    if (index === 0) {
      await expect(f.runner().dispatch(f.plan, item.id)).rejects.toThrow('Lost reply');
      expect(await f.runner().recover(f.plan)).toBe('active');
      await f.runner().dispatch(f.plan, item.id);
    } else await f.runner().dispatch(f.plan, item.id);
    await f.runner().observe(f.plan, item.tester, {
      caseId: item.id,
      receivedAt: new Date().toISOString(),
      senderMatches: true,
      mailboxMatches: true,
    });
  }
  expect(await f.runner().finish(f.plan)).toBe('passed');
  expect(await f.runner().recover(f.plan)).toBe('passed');
  expect(f.sends()).toBe(10);
  expect(await new TrialConfiguration(f.store).enabled()).toBe(false);
});

test('the private target refuses a verification mailbox mismatch before sending', async () => {
  const f = await targetFixture('T073');
  f.plan.cases[0]!.mailbox = '9'.repeat(64);
  const runner = f.runner();
  await runner.start(f.plan);
  await expect(runner.dispatch(f.plan, f.plan.cases[0]!.id)).rejects.toThrow('recipient');
  expect(await runner.finish(f.plan)).toBe('failed');
  expect(f.sends()).toBe(0);
});

test('only the original version can be restored under the failed owner after off cleanup', async () => {
  const f = await targetFixture('T073');
  const version = crypto.randomUUID(),
    drift = crypto.randomUUID(),
    changeId = crypto.randomUUID();
  f.plan.artifacts.apiVersion = version;
  const gate = new TrialConfiguration(f.store);
  await gate.hold(f.plan.runId);
  await gate.setMode(f.plan.runId, true);
  await f.store.write(
    trialPrefix + 'owner',
    null,
    JSON.stringify({ ...f.plan, phase: 'closing', failed: true }),
  );
  const config = {
    RECOVERY: env.RECOVERY,
    TRIAL_ACCOUNT_ID: '1'.repeat(32),
    TRIAL_WEB_WORKER: 'test-web',
    TRIAL_API_WORKER: 'test-api',
    TRIAL_DEPLOY_TOKEN: 'synthetic',
  };
  const register = (wanted: string) =>
    env.RECOVERY.put(
      trialPrefix + 'changes/' + changeId + '.json',
      JSON.stringify({
        service: 'api',
        kind: 'binding',
        previousVersion: drift,
        version: wanted,
        restoreRun: f.plan.runId,
      }),
    );
  let active = drift;
  const provider: typeof fetch = async (_url, init) => {
    if (init?.method === 'POST') active = version;
    return Response.json({
      success: true,
      result: {
        deployments: [
          { created_on: '2026-12-02', versions: [{ version_id: active, percentage: 100 }] },
        ],
      },
    });
  };
  await register(version);
  await expect(deployTrialVersion(config, changeId, version, provider)).rejects.toThrow();
  await gate.setMode(f.plan.runId, false);
  const wrong = crypto.randomUUID();
  await register(wrong);
  await expect(deployTrialVersion(config, changeId, wrong, provider)).rejects.toThrow();
  expect(active).toBe(drift);
  await register(version);
  expect(await deployTrialVersion(config, changeId, version, provider)).toBe('deployed');
  expect(await gate.current(f.plan.runId)).toBeTruthy();
});

test('recovery cancels a request interrupted before API admission and fences a late arrival', async () => {
  const f = await targetFixture('T073');
  const id = crypto.randomUUID();
  expect(await f.apiControl.settled(id)).toBe(409);
  const delayed = new Request(f.base.API_ORIGIN + '/client-session/request-code', {
    method: 'POST',
    body: '{}',
  });
  expect((await f.apiControl.submit(delayed, 'api-trial', id)).status).toBe(409);
  expect(f.sends()).toBe(0);
});

test('an accepted inquiry without a browser observation cannot qualify or be forwarded twice', async () => {
  const f = await targetFixture('T071');
  const item = f.plan.cases[0]!;
  const request = () =>
    new Request(f.base.API_ORIGIN + '/inquiries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstName: item.id,
        lastName: 'Example',
        email: 'trial@example.invalid',
        contactMethod: 'email',
        sessionTypeId: clientInput.sessionTypeId,
        turnstileToken: 'synthetic-captcha',
      }),
    });
  expect((await f.base.API.fetch(request())).status).toBe(403);
  const runner = f.runner(async (transport) => {
    expect((await transport.submit(request())).status).toBe(202);
    await expect(transport.submit(request())).rejects.toThrow('already');
    throw Error('Browser observation lost');
  });
  await runner.start(f.plan);
  await expect(runner.dispatch(f.plan, item.id)).rejects.toThrow('observation lost');
  expect(await f.runner().recover(f.plan)).toBe('active');
  expect(await f.runner().finish(f.plan)).toBe('failed');
  expect(f.sends()).toBe(1);
});

test.each(['sender', 'binding'])(
  'a %s deployment drains before trial start and reconciles a lost acknowledgement without another write',
  async (kind) => {
    const id = crypto.randomUUID(),
      previousVersion = crypto.randomUUID(),
      version = crypto.randomUUID();
    const config = {
      RECOVERY: env.RECOVERY,
      TRIAL_ACCOUNT_ID: '1'.repeat(32),
      TRIAL_WEB_WORKER: 'test-web',
      TRIAL_API_WORKER: 'test-api',
      TRIAL_DEPLOY_TOKEN: 'synthetic',
    };
    await env.RECOVERY.put(
      trialPrefix + 'changes/' + id + '.json',
      JSON.stringify({ kind, service: 'api', version, previousVersion }),
    );
    let active = previousVersion,
      writes = 0;
    const provider: typeof fetch = async (_url, init) => {
      if (init?.method === 'POST') {
        expect(JSON.parse(String(init.body)).versions).toEqual([
          { version_id: version, percentage: 100 },
        ]);
        active = version;
        writes++;
        throw Error('Lost reply');
      }
      return Response.json({
        success: true,
        result: {
          deployments: [
            { created_on: '2026-12-02', versions: [{ version_id: active, percentage: 100 }] },
          ],
        },
      });
    };
    const gate = new TrialConfiguration(trialStore(env.RECOVERY));
    await gate.hold('first');
    await expect(deployTrialVersion(config, id, version, provider)).rejects.toThrow('held');
    expect(writes).toBe(0);
    await gate.release('first');
    await expect(deployTrialVersion(config, id, version, provider)).rejects.toThrow('Lost reply');
    expect((await gate.hold('second')).ready).toBe(false);
    expect(await deployTrialVersion(config, id, version, provider)).toBe('deployed');
    expect((await gate.hold('second')).ready).toBe(true);
    expect(await deployTrialVersion(config, id, version, provider)).toBe('deployed');
    expect(writes).toBe(1);
  },
);
