import { env } from 'cloudflare:workers';
import { test, expect } from 'vitest';
import { trialStore } from '../../../scripts/live-mail-trial-store';
import { TrialConfiguration } from '../../../scripts/live-mail-trial-configuration';
import gateway from '../../../scripts/live-mail-trial-gateway';
import type { TargetState, TrialPlan, TrialPort } from '../../../scripts/live-mail-trial';

test('a configuration hold blocks new edits while an admitted Settings save drains and survives restart', async () => {
  const storage = trialStore(env.RECOVERY),
    gate = new TrialConfiguration(storage);
  const write = await gate.beginEdit('settings');
  const draining = await gate.hold('trial-a');
  expect(draining.ready).toBe(false);
  for (const kind of ['settings', 'sender', 'binding'] as const)
    await expect(new TrialConfiguration(storage).beginEdit(kind)).rejects.toThrow();
  await expect(gate.release('trial-b')).rejects.toThrow();
  await gate.endEdit(write);
  const restarted = new TrialConfiguration(storage);
  expect(await restarted.hold('trial-a')).toEqual({ ...draining, ready: true });
  await restarted.release('trial-a');
  const next = await restarted.hold('trial-b');
  expect(next.id).not.toBe(draining.id);
  expect(next.ready).toBe(true);
});

test('trial ownership uses conditional writes in the private recovery bucket through two handoffs', async () => {
  const first = trialStore(env.RECOVERY),
    second = trialStore(env.RECOVERY);
  const key = 'live-mail-trials/live-mail-trial/owner';
  expect(await first.read(key)).toBeNull();
  const claims = await Promise.all([
    first.write(key, null, 'run-a'),
    second.write(key, null, 'run-b'),
  ]);
  expect(claims.filter(Boolean)).toHaveLength(1);
  const owned = (await second.read(key))!;
  expect(await first.write(key, owned.version, 'null')).toBe(true);
  const idle = (await first.read(key))!;
  expect(await second.write(key, idle.version, 'run-c')).toBe(true);
  expect(await first.write(key, owned.version, 'null')).toBe(false);
  expect(await second.write(key, (await second.read(key))!.version, 'null')).toBe(true);
  expect(await first.write(key, idle.version, 'stale')).toBe(false);
  expect((await second.read(key))!.value).toBe('null');
});

test('protected trial HTTP operations use the registered roster, tester identity and durable R2 results', async () => {
  const artifact = '1'.repeat(64);
  const plan: TrialPlan = {
    target: 'live-mail-trial',
    trial: 'T073',
    runId: 'gateway-a',
    candidateId: 'build-a',
    artifacts: {
      web: artifact,
      api: artifact,
      assets: artifact,
      delivery: artifact,
      webVersion: 'web-a',
      apiVersion: 'api-a',
    },
    isolationApproved: true,
    policyPublished: true,
    reviewerNotified: true,
    cases: Array.from({ length: 10 }, (_, i) => ({
      id: 'case-' + i,
      tester: String(100 + (i % 2)),
      summary: 'summary-' + i,
      mailbox: String((i % 2) + 1).repeat(64),
    })),
  };
  const path = 'live-mail-trials/live-mail-trial/';
  await env.RECOVERY.put(path + 'plans/gateway-a.json', JSON.stringify(plan));
  const state: TargetState = {
    candidateId: plan.candidateId,
    artifacts: plan.artifacts,
    on: false,
    hold: null,
    sender: artifact,
    destination: artifact,
  };
  const arrivals = new Map<string, string>();
  const port: TrialPort = {
    async inspect() {
      return structuredClone(state);
    },
    async acquireHold() {
      return (state.hold = 'gateway-hold');
    },
    async setMode(_, on) {
      state.on = on;
    },
    async releaseHold() {
      state.hold = null;
    },
    async dispatch(_, c, startedAt) {
      arrivals.set(c.id, startedAt);
      return {
        caseId: c.id,
        source: 'code-request',
        candidateId: plan.candidateId,
        startedAt,
        requestId: crypto.randomUUID(),
      };
    },
    async reconcile() {
      throw Error('Unexpected reconciliation');
    },
  };
  const bindings = {
    TRIAL_TARGET: plan.target,
    TRIAL_TOKEN: crypto.randomUUID(),
    OPERATOR_IDS: '900',
    RECOVERY: env.RECOVERY,
    TRIAL_CONTROL: port,
  };
  const invoke = (
    operation: string,
    actor: string,
    receipt?: unknown,
    token = bindings.TRIAL_TOKEN,
    step?: { step: 'open' | 'dispatch'; index?: number },
  ) =>
    gateway.fetch(
      new Request('https://trial.example.invalid/trial', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation,
          actor,
          trial: plan.trial,
          candidateId: plan.candidateId,
          runId: plan.runId,
          receipt,
          ...step,
        }),
      }),
      bindings,
    );
  expect((await invoke('start', '900', undefined, 'unrecognized')).status).toBe(403);
  expect((await invoke('start', '100')).status).toBe(403);
  expect(await env.RECOVERY.get(path + 'owner')).toBeNull();
  const step = (actor: string, step: 'open' | 'dispatch', index?: number) =>
    invoke('start', actor, undefined, bindings.TRIAL_TOKEN, {
      step,
      ...(index === undefined ? {} : { index }),
    });
  await env.RECOVERY.put(
    path + 'plans/gateway-a.json',
    JSON.stringify({ ...plan, reviewerNotified: false }),
  );
  expect((await step('900', 'open')).status).toBe(409);
  expect(await env.RECOVERY.get(path + 'owner')).toBeNull();
  expect(state.on).toBe(false);
  await env.RECOVERY.put(path + 'plans/gateway-a.json', JSON.stringify(plan));
  expect(await (await step('900', 'open')).json()).toEqual({ outcome: 'active', count: 10 });
  expect(await (await step('900', 'open')).json()).toEqual({ outcome: 'active', count: 0 });
  expect((await step('100', 'dispatch', 0)).status).toBe(403);
  expect((await step('900', 'dispatch', 10)).status).toBe(400);
  for (const index of plan.cases.keys())
    expect((await step('900', 'dispatch', index)).status).toBe(200);
  expect((await step('900', 'dispatch', 0)).status).toBe(200);
  expect(arrivals.size).toBe(10);
  for (const c of plan.cases) {
    const r = {
      caseId: c.id,
      receivedAt: arrivals.get(c.id),
      senderMatches: true,
      mailboxMatches: true,
    };
    expect((await invoke('observe-receipt', '333', r)).status).toBe(403);
    expect((await invoke('observe-receipt', c.tester, r)).status).toBe(200);
  }
  expect((await invoke('finish', '100')).status).toBe(403);
  expect(await (await invoke('finish', '900')).json()).toEqual({ outcome: 'passed' });
  expect(await (await invoke('recover', '900')).json()).toEqual({ outcome: 'passed' });
  expect(state.on).toBe(false);
  const stored = await trialStore(env.RECOVERY).read(path + 'runs/gateway-a/result');
  expect(JSON.parse(stored!.value)).toMatchObject({
    started: 10,
    summaryCount: 10,
    receivedWithinFiveMinutes: 10,
    status: 'passed',
    senderProfileId: artifact,
  });
});
