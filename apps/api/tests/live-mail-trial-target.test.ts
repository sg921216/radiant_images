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
import { testerCases } from '../../../scripts/live-mail-trial-tester';
import trialOwner from '../../../scripts/private-browser/trial-owner';
import { apiOrigin, webOrigin } from '../../../scripts/private-browser/gateway';
import { sharingFixture, clientInput } from './helpers/session-sharing';
import testerGateway, { testerRequest } from '../trialTester';

afterEach(() => vi.restoreAllMocks());

test('loopback renewal requires owner authentication and exposes only the registered approval', async () => {
  const bindings = {
    ...env,
    API_ORIGIN: apiOrigin,
    WEB_ORIGIN: webOrigin,
    TRIAL_TARGET: 'live-mail-trial',
    TRIAL_LIVE_SENDING: 'disabled',
    TRIAL_RUN_ID: 'owner-renewal',
  };
  const request = (path: string, method: string) =>
    new Request(apiOrigin + path, { method, headers: { Origin: webOrigin } });
  const fetch = (path: string, method: string) =>
    trialOwner.fetch(request(path, method), bindings, createExecutionContext());
  const approval = '/admin/trial-read/owner-renewal';
  for (const method of ['GET', 'POST']) expect((await fetch(approval, method)).status).toBe(401);
  expect((await fetch('/auth/session', 'GET')).status).toBe(401);
  expect((await fetch('/admin/config', 'PUT')).status).toBe(404);
  expect((await fetch('/inquiries', 'POST')).status).toBe(404);
  expect((await fetch('/admin/trial-read/different', 'POST')).status).toBe(404);
  expect(
    (
      await trialOwner.fetch(
        request(approval, 'GET'),
        { ...bindings, TRIAL_LIVE_SENDING: 'enabled' },
        createExecutionContext(),
      )
    ).status,
  ).toBe(503);
});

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
    delivery: '3'.repeat(64),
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
    reviewerNotified: true,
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
    bindings,
    store,
    sends: () => sends,
    advance: () => {
      now = new Date(now.getTime() + 601000);
    },
  };
}

test('the signed-in tester can load the Contact bootstrap with browser credentials', async () => {
  const f = await targetFixture('T071');
  const bindings = {
    ...f.base,
    TRIAL_RUN_ID: f.plan.runId,
    TRIAL_CANDIDATE_ID: f.plan.candidateId,
    TRIAL_TESTER_ID: f.plan.cases[0]!.tester,
    ACCESS_ISSUER: 'https://test.cloudflareaccess.com',
    ACCESS_AUDIENCE: 'fixture',
    TESTER_EMAIL: 'tester@example.invalid',
    ASSETS: f.base.WEB,
  };
  const request = new Request(bindings.API_ORIGIN + '/public/v1/bootstrap', {
    headers: { Origin: bindings.WEB_ORIGIN },
  });
  expect((await testerGateway.fetch(request, bindings)).status).toBe(403);
  const response = await testerRequest(request, bindings);
  expect(response.status).toBe(200);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe(bindings.WEB_ORIGIN);
  expect(response.headers.get('Access-Control-Allow-Credentials')).toBe('true');
  const body = await response.json<{ categories: { serviceKey: string }[] }>();
  expect(body.categories.some((c) => c.serviceKey === 'family')).toBe(true);
  expect(f.sends()).toBe(0);
});

test('a transient read during Contact preparation retries once without a second admission or send', async () => {
  const f = await targetFixture('T071');
  const runner = f.runner();
  await runner.start(f.plan);
  const before = await f.store.read(trialPrefix + 'owner');
  const profiles = vi
    .spyOn(f.apiControl, 'profiles')
    .mockRejectedValueOnce(Object.assign(new Error('Disconnected'), { retryable: true }));
  await runner.prepareContact(f.plan, f.plan.cases[0]!.id);
  expect(profiles).toHaveBeenCalledTimes(2);
  const after = JSON.parse((await f.store.read(trialPrefix + 'owner'))!.value);
  expect(after).toMatchObject({
    phase: 'active',
    failed: false,
    hold: JSON.parse(before!.value).hold,
  });
  expect(Object.keys(after.cases)).toEqual([f.plan.cases[0]!.id]);
  expect(f.sends()).toBe(0);
});

test('a real profile mismatch never becomes a connection retry', async () => {
  const f = await targetFixture('T071');
  const runner = f.runner();
  await runner.start(f.plan);
  const inspect = vi
    .spyOn(f.apiControl, 'profiles')
    .mockResolvedValueOnce({ sender: '0'.repeat(64), destination: '1'.repeat(64) });
  await expect(runner.prepareContact(f.plan, f.plan.cases[0]!.id)).rejects.toThrow(
    'Delivery configuration changed',
  );
  expect(inspect).toHaveBeenCalled();
  expect(await runner.recover(f.plan)).toBe('failed');
  expect(f.sends()).toBe(0);
});

test('the tester can prepare only the next registered Contact case and cannot submit an unprepared case', async () => {
  const f = await targetFixture('T071');
  const runner = f.runner();
  const [first, second] = f.plan.cases;
  await runner.start(f.plan);
  await expect(runner.submitPreparedContact(f.plan, first!.id)).rejects.toThrow();
  await expect(runner.prepareContact(f.plan, second!.id)).rejects.toThrow();
  await runner.prepareContact(f.plan, first!.id);
  await runner.prepareContact(f.plan, first!.id);
  await expect(runner.prepareContact(f.plan, second!.id)).rejects.toThrow();
  expect(f.sends()).toBe(0);
});

test('a native Contact response counts only after the matching browser acknowledgement and cannot send twice', async () => {
  const f = await targetFixture('T071');
  const c = f.plan.cases[0]!;
  const bindings = {
    ...f.base,
    TRIAL_RUN_ID: f.plan.runId,
    TRIAL_CANDIDATE_ID: f.plan.candidateId,
    TRIAL_TESTER_ID: c.tester,
  };
  const current = () => testerCases(bindings);
  await env.RECOVERY.put(trialPrefix + 'plans/' + f.plan.runId + '.json', JSON.stringify(f.plan));
  await f.runner().start(f.plan);
  await (await current()).prepare(c.id);
  const driver = await current();
  const ticket = await driver.pageTicket();
  const startedAt = new Date().toISOString();
  const request = () =>
    new Request(f.base.API_ORIGIN + '/inquiries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        firstName: c.id,
        lastName: 'Example',
        email: 'trial@example.invalid',
        contactMethod: 'email',
        sessionTypeId: clientInput.sessionTypeId,
        turnstileToken: 'controlled',
      }),
    });
  await expect(driver.submit(c.id, request(), '')).rejects.toThrow();
  const response = await driver.submit(c.id, request(), ticket + ' ' + startedAt);
  expect(response.status).toBe(202);
  await expect(driver.submit(c.id, request(), ticket + ' ' + startedAt)).rejects.toThrow();
  expect((await (await current()).status()).completed).toBe(0);
  const observation = {
    caseId: c.id,
    requestId: response.headers.get('X-Request-Id')!,
    webVersion: f.plan.artifacts.webVersion,
    startedAt,
  };
  await expect(driver.observed({ ...observation, webVersion: 'different' })).rejects.toThrow();
  await expect(
    driver.observed({ ...observation, requestId: crypto.randomUUID() }),
  ).rejects.toThrow();
  await driver.observed(observation);
  await (await current()).observed(observation);
  expect((await (await current()).status()).completed).toBe(1);
  expect(f.sends()).toBe(1);
});

test('owner approval grants only the registered T071 sharing read for one hour and ends on logout', async () => {
  const f = await targetFixture('T071');
  const { runId, candidateId } = f.plan;
  const probe = f.base.TRIAL_PROBE_CLIENT;
  Object.assign(f.bindings, { TRIAL_PROBE_CLIENT: probe });
  const path = '/admin/trial-read/' + runId;
  const headers = {
    Authorization: 'Bearer ' + f.base.TRIAL_OWNER_TOKEN,
    'Content-Type': 'application/json',
  };
  const approve = (body: unknown) =>
    f.base.API.fetch(f.base.API_ORIGIN + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  await env.RECOVERY.put(trialPrefix + 'plans/' + runId + '.json', JSON.stringify(f.plan));
  const read = () => f.apiControl.inquirySharingMode(f.plan, probe);
  expect((await f.base.API.fetch(f.base.API_ORIGIN + path)).status).toBe(401);
  const prompt = await f.base.API.fetch(f.base.API_ORIGIN + path, { headers });
  expect(prompt.status).toBe(200);
  const scope = await prompt.json<{
    runId: string;
    candidateId: string;
    probeClient: string;
    apiVersion: string;
  }>();
  expect(scope).toEqual({ runId, candidateId, probeClient: probe, apiVersion: 'api-trial' });
  const first = f.plan.cases[0]!;
  const current = () =>
    testerCases({
      ...f.base,
      TRIAL_OWNER_TOKEN: '',
      TRIAL_RUN_ID: runId,
      TRIAL_CANDIDATE_ID: candidateId,
      TRIAL_TESTER_ID: first.tester,
    });
  await f.runner().start(f.plan);
  const claim = () => f.store.read(trialPrefix + 'owner');
  const initial = await claim();
  await expect(read()).rejects.toThrow();
  expect(await (await current()).status()).toMatchObject({ active: true, approvalRequired: true });
  await expect((await current()).prepare(first.id)).rejects.toThrow('approval');
  expect(await claim()).toEqual(initial);
  expect((await approve({ ...scope, candidateId: 'different' })).status).toBe(409);
  expect((await approve(scope)).status).toBe(200);
  expect((await (await current()).status()).approvalRequired).toBe(false);
  await (await current()).prepare(first.id);
  const ticket = await (await current()).pageTicket();
  expect(ticket).toBeTruthy();
  expect(await read()).toEqual({ sharingEnabled: false });
  const port = privateTrialPort({ ...f.base, TRIAL_OWNER_TOKEN: '' }, async () => {
    throw Error('Unexpected Contact');
  });
  expect((await port.inspect(f.plan)).on).toBe(false);
  await expect(
    f.apiControl.inquirySharingMode({ ...f.plan, trial: 'T073' }, probe),
  ).rejects.toThrow();
  await expect(
    f.apiControl.inquirySharingMode({ ...f.plan, candidateId: 'different' }, probe),
  ).rejects.toThrow();
  await expect(f.apiControl.inquirySharingMode(f.plan, 'different')).rejects.toThrow();
  for (let n = 0; n < 6; n++) f.advance();
  await expect(read()).rejects.toThrow();
  const admitted = await claim();
  const paused = await current();
  expect(await paused.status()).toMatchObject({
    active: true,
    completed: 0,
    approvalRequired: true,
  });
  expect(await paused.pageTicket()).toBeNull();
  await expect(
    paused.submit(
      first.id,
      new Request(f.base.API_ORIGIN + '/inquiries', { method: 'POST' }),
      ticket + ' ' + new Date().toISOString(),
    ),
  ).rejects.toThrow('approval');
  expect(await claim()).toEqual(admitted);
  expect(await f.store.read(trialPrefix + 'runs/' + runId + '/dispatch/' + first.id)).toBeNull();
  expect((await approve(scope)).status).toBe(200);
  await (await current()).prepare(first.id);
  expect(await (await current()).pageTicket()).toBeTruthy();
  expect(
    (await f.base.API.fetch(f.base.API_ORIGIN + '/auth/logout', { method: 'POST', headers }))
      .status,
  ).toBe(204);
  await expect(read()).rejects.toThrow();
  expect(await (await current()).status()).toMatchObject({ active: true, approvalRequired: true });
  expect(f.sends()).toBe(0);
});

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
    const provider: typeof fetch = async (url, init) => {
      const request = new Request(url, init);
      expect(request.redirect).toBe('manual');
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
    const redirect: typeof fetch = async () => Response.redirect('https://example.invalid/');
    await expect(deployTrialVersion(config, id, version, redirect)).rejects.toThrow(
      'Unable to verify active deployment',
    );
    const change = trialPrefix + 'changes/' + id;
    expect(await env.RECOVERY.head(change + '/submitted')).toBeNull();
    expect(await (await env.RECOVERY.get(change + '/last-read-failure.json'))?.json()).toEqual({
      httpStatus: 302,
      providerCode: null,
    });
    await expect(deployTrialVersion(config, id, version, provider)).rejects.toThrow('Lost reply');
    expect((await gate.hold('second')).ready).toBe(false);
    expect(await deployTrialVersion(config, id, version, provider)).toBe('deployed');
    expect((await gate.hold('second')).ready).toBe(true);
    expect(await deployTrialVersion(config, id, version, provider)).toBe('deployed');
    expect(writes).toBe(1);
  },
);
