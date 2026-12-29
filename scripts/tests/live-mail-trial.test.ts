import { expect, test } from 'vitest';
import { createMailbox } from '../private-browser/rehearsal-state';
import { TrialReadApprovalRequired, TrialRunner } from '../live-mail-trial';
import { runTrialOperation } from '../live-mail-trial-operation';
import type {
  TrialKey,
  TrialPlan,
  TrialPort,
  TrialStore,
  Dispatch,
  Receipt,
  TargetState,
} from '../live-mail-trial';

const origin = Date.parse('2026-12-02T12:00:00.000Z');
const hex = (digit: string) => digit.repeat(64);
const artifacts = {
  web: hex('1'),
  api: hex('2'),
  assets: hex('3'),
  delivery: hex('2'),
  webVersion: 'web-v1',
  apiVersion: 'api-v1',
};
const inquiry: TrialKey = {
  target: 'live-mail-trial',
  trial: 'T071',
  runId: 'inquiry-a',
  candidateId: 'candidate-a',
};
const codes: TrialKey = { ...inquiry, trial: 'T073', runId: 'codes-a' };

function plan(key: TrialKey, count = 10): TrialPlan {
  return {
    ...key,
    artifacts: { ...artifacts },
    isolationApproved: true,
    policyPublished: true,
    ...(key.trial === 'T073' && { reviewerNotified: true }),
    cases: Array.from({ length: count }, (_, index) => ({
      id: key.runId + '-' + index,
      tester: 'tester-' + (index % 2),
      mailbox: key.trial === 'T071' ? hex('a') : hex(index % 2 ? 'b' : 'a'),
      ...(key.trial === 'T073' ? { summary: 'summary-' + index } : {}),
    })),
  };
}

test('a case ID must fit the synthetic first name before the cohort starts', async () => {
  const f = fixture(),
    p = plan(inquiry);
  p.cases[9]!.id = 'a'.repeat(81);
  await expect(f.open(p)).rejects.toThrow('roster');
  expect(f.counts().sends).toBe(0);
});

function fixture() {
  const objects = new Map<string, { version: string; value: string }>();
  let generation = 0;
  let now = origin;
  let interruptExport = false;
  const store: TrialStore = {
    async read(key) {
      return objects.get(key) ?? null;
    },
    async write(key, previous, value) {
      if (key.endsWith('/result') && interruptExport) {
        interruptExport = false;
        throw Error('Interrupted result write');
      }
      if ((objects.get(key)?.version ?? null) !== previous) return false;
      objects.set(key, { version: String(++generation), value });
      return true;
    },
  };
  const messages = createMailbox();
  const dispatches = new Map<string, Dispatch>();
  const observed = new Map<string, Receipt>();
  let sends = 0,
    offAttempts = 0,
    reconciliations = 0,
    lastHold = 0;
  const state: TargetState = {
    candidateId: 'candidate-a',
    artifacts: { ...artifacts },
    on: false,
    hold: null,
    sender: hex('5'),
    destination: hex('a'),
  };
  let editsPending = false,
    unreadableOff = false,
    blockedOff = false,
    failAfter = 0,
    wrongSender = false,
    wrongMailbox = false,
    directApi = false;
  const port: TrialPort = {
    async inspect() {
      if (unreadableOff && offAttempts > 0) throw Error('Off read unavailable');
      return structuredClone(state);
    },
    async acquireHold() {
      if (editsPending) throw Error('Outstanding edit');
      return (state.hold ??= 'hold-' + ++lastHold);
    },
    async setMode(key, on) {
      if (!on) {
        // Allow all valid observations through the five-minute boundary
        // to arrive before the operator seals this synthetic cohort.
        now += 300_000;
        offAttempts++;
        if (blockedOff) throw Error('Off cleanup unavailable');
        state.candidateId = key.candidateId;
        state.artifacts = { ...artifacts };
      }
      state.on = on;
    },
    async releaseHold() {
      state.hold = null;
    },
    async dispatch(key, c, startedAt) {
      const recipient = (c.mailbox === hex('a') ? 'one' : 'two') + '@example.invalid';
      const from = 'studio@example.invalid';
      const actualRecipient = wrongMailbox ? 'different@example.invalid' : recipient;
      const scope = { target: 'private-candidate', run: key.runId };
      messages.subscribe(scope, actualRecipient, (mail) => {
        observed.set(c.id, {
          caseId: c.id,
          receivedAt: new Date(Date.parse(startedAt) + 1200).toISOString(),
          senderMatches: mail.from === from,
          mailboxMatches: mail.to === recipient,
          ...(key.trial === 'T071' ? { fieldsMatch: mail.body === c.id } : {}),
        });
      });
      const sent = await messages.send(scope, actualRecipient, {
        from: wrongSender ? 'other@example.invalid' : from,
        to: actualRecipient,
        replyTo: from,
        subject: 'Synthetic trial',
        body: c.id,
      });
      if (sent.kind !== 'accepted') throw Error('Controlled delivery failed');
      sends++;
      const record: Dispatch = {
        caseId: c.id,
        startedAt,
        requestId: crypto.randomUUID(),
        source: key.trial === 'T073' ? 'code-request' : directApi ? 'direct-api' : 'contact-form',
        candidateId: state.candidateId,
      };
      dispatches.set(c.id, record);
      if (failAfter === sends) throw Error('Lost acknowledgement');
      return record;
    },
    async reconcile(_key, c) {
      reconciliations++;
      return dispatches.get(c.id) ?? null;
    },
  };
  const env = { store, port, now: () => new Date(now) };
  async function open(p: TrialPlan) {
    return new TrialRunner(env).start(p);
  }
  return {
    env,
    state,
    open,
    observed,
    objects,
    dispatches,
    counts: () => ({ sends, offAttempts, reconciliations }),
    exports: () =>
      [...objects].filter(
        ([key, row]) => key.endsWith('/result') && JSON.parse(row.value).status === 'passed',
      ).length,
    edit: (field: 'sender' | 'destination', value: string) => {
      if (state.hold) return false;
      state[field] = value;
      return true;
    },
    controls: {
      pending: (v: boolean) => {
        editsPending = v;
      },
      offBlocked: (v: boolean) => {
        blockedOff = v;
      },
      offUnreadable: (v: boolean) => {
        unreadableOff = v;
      },
      exportInterrupted: () => {
        interruptExport = true;
      },
      loseAck: (n: number) => {
        failAfter = n;
      },
      differentSender: () => {
        wrongSender = true;
      },
      differentMailbox: () => {
        wrongMailbox = true;
      },
      direct: () => {
        directApi = true;
      },
    },
  };
}
test('T073 requires reviewer notification before claiming the target or enabling sharing', async () => {
  for (const notified of [undefined, false]) {
    const f = fixture();
    const p = plan(codes);
    if (notified === undefined) delete p.reviewerNotified;
    else p.reviewerNotified = notified;
    await expect(f.open(p)).rejects.toThrow(/approval/i);
    expect(f.state.on).toBe(false);
    expect(f.state.hold).toBeNull();
    expect(f.objects.size).toBe(0);
    expect(f.counts().sends).toBe(0);
  }
});

test('T073 stops new sends if review confirmation is withdrawn and still permits off cleanup', async () => {
  const f = fixture();
  const p = plan(codes);
  await f.open(p);
  p.reviewerNotified = false;
  await expect(runner(f).dispatch(p, p.cases[0]!.id)).rejects.toThrow(/approval/i);
  expect(f.counts().sends).toBe(0);
  expect(await runner(f).finish(p)).toBe('failed');
  expect(f.state.on).toBe(false);
  expect(f.state.hold).toBeNull();
});

test('T073 refuses an unbound delivery digest before taking the trial hold', async () => {
  const f = fixture();
  const p = plan(codes);
  p.artifacts.delivery = f.state.artifacts.delivery = hex('a');
  await expect(f.open(p)).rejects.toThrow(/manifest/);
  expect(f.state.on).toBe(false);
  expect(f.state.hold).toBeNull();
  expect(f.counts().sends).toBe(0);
});

test.each(['recover', 'finish'] as const)(
  'T073 %s restores off and refuses qualification after review confirmation is lost',
  async (operation) => {
    const f = fixture();
    const p = plan(codes);
    await f.open(p);
    await cohort(f, p);
    delete p.reviewerNotified;
    expect(await runner(f)[operation](p)).toBe('failed');
    expect(f.state.on).toBe(false);
    expect(f.state.hold).toBeNull();
    expect(f.counts().sends).toBe(10);
    expect(f.exports()).toBe(0);
  },
);

test.each([
  [codes, inquiry],
  [inquiry, codes],
])('only the owning run may change trial mode', async (first, second) => {
  const f = fixture();
  expect(await f.open(plan(first))).toBe('active');
  const before = { ...f.counts() };
  expect(await f.open(plan(second))).toBe('waiting');
  expect(f.state.on).toBe(first.trial === 'T073');
  expect(f.counts()).toEqual(before);
});

type Fixture = ReturnType<typeof fixture>;
const runner = (f: Fixture) => new TrialRunner(f.env);
async function submit(f: Fixture, p: TrialPlan, i: number) {
  await runner(f).dispatch(p, p.cases[i]!.id);
}
async function receipt(f: Fixture, p: TrialPlan, i: number, overrides: Partial<Receipt> = {}) {
  const c = p.cases[i]!;
  return runner(f).observe(p, c.tester, { ...f.observed.get(c.id)!, ...overrides });
}
async function cohort(f: Fixture, p: TrialPlan, count = p.cases.length) {
  for (let i = 0; i < count; i++) {
    await submit(f, p, i);
    await receipt(f, p, i);
  }
}
for (const key of [codes, inquiry]) {
  test(key.trial + ' cannot export a passing receipt dated after cleanup', async () => {
    const f = fixture();
    const p = plan(key);
    await f.open(p);
    await cohort(f, p);
    // Each arrival is +1200 ms and within the deadline, but still in the future.
    f.env.now = () => new Date(origin + 1199);
    expect(await runner(f).finish(p)).toBe('failed');
    expect(f.exports()).toBe(0);
    expect(f.state.on).toBe(false);
    expect(f.state.hold).toBeNull();
    expect(await runner(f).recover(p)).toBe('failed');
    expect(f.counts().sends).toBe(10);
  });
  test.each([
    [-1, 'failed'],
    [0, 'passed'],
    [300_000, 'passed'],
    [300_001, 'failed'],
  ] as const)(key.trial + ' evaluates mailbox arrival at offset %i', async (offset, status) => {
    const f = fixture(),
      p = plan(key);
    await f.open(p);
    await cohort(f, p, 9);
    await submit(f, p, 9);
    await receipt(f, p, 9, { receivedAt: new Date(origin + offset).toISOString() });
    expect(await runner(f).finish(p)).toBe(status);
    expect(f.exports()).toBe(status === 'passed' ? 1 : 0);
    expect(f.state.on).toBe(false);
    expect(f.state.hold).toBeNull();
  });
  test(key.trial + ' resumes after five receipts and hands off once', async () => {
    const f = fixture(),
      p = plan(key);
    await f.open(p);
    await cohort(f, p, 5);
    expect(f.edit('sender', hex('b'))).toBe(false);
    if (key.trial === 'T071') expect(f.edit('destination', hex('c'))).toBe(false);
    expect(await runner(f).recover(p)).toBe('active');
    for (let i = 5; i < 10; i++) {
      await submit(f, p, i);
      await receipt(f, p, i);
      if (i === 5) await receipt(f, p, i);
    }
    expect(await runner(f).finish(p)).toBe('passed');
    const counts = f.counts();
    expect(await runner(f).recover(p)).toBe('passed');
    expect(await f.open(p)).toBe('passed');
    expect(f.counts()).toEqual(counts);
    expect(f.exports()).toBe(1);
    expect([...f.objects.values()].map((r) => r.value).join('')).not.toContain('@example.invalid');
    const successor = plan(key.trial === 'T071' ? codes : inquiry);
    expect(await f.open(successor)).toBe('active');
    await expect(
      runner(f).observe(p, p.cases[0]!.tester, f.observed.get(p.cases[0]!.id)!),
    ).rejects.toThrow();
    expect(f.state.on).toBe(successor.trial === 'T073');
  });
}
test('T071 can resume at seven after owner renewal while the original six dispatches remain active', async () => {
  const f = fixture(),
    p = plan(inquiry);
  await f.open(p);
  await cohort(f, p, 4);
  await submit(f, p, 4);
  await submit(f, p, 5);
  const before = structuredClone(f.objects);
  const paused = new TrialRunner({
    ...f.env,
    port: {
      ...f.env.port,
      async inspect() {
        throw new TrialReadApprovalRequired('Expired read approval');
      },
    },
  });
  await expect(paused.prepareContact(p, p.cases[6]!.id)).rejects.toThrow(TrialReadApprovalRequired);
  await expect(paused.recover(p)).rejects.toThrow(TrialReadApprovalRequired);
  expect(f.objects).toEqual(before);
  expect(f.counts().sends).toBe(6);
  const renewed = runner(f);
  expect(await renewed.recover(p)).toBe('active');
  await receipt(f, p, 4);
  await receipt(f, p, 5);
  for (let i = 6; i < 10; i++) {
    const id = p.cases[i]!.id;
    await renewed.prepareContact(p, id);
    await renewed.submitPreparedContact(p, id);
    await receipt(f, p, i);
  }
  expect(f.counts().sends).toBe(10);
  expect(await renewed.finish(p)).toBe('passed');
});

test('T071 closing after six submissions cannot admit seven or add the two outstanding receipts', async () => {
  const f = fixture(),
    p = plan(inquiry);
  await f.open(p);
  await cohort(f, p, 4);
  await submit(f, p, 4);
  await submit(f, p, 5);
  f.controls.offBlocked(true);
  const unavailable = new TrialRunner({
    ...f.env,
    port: {
      ...f.env.port,
      async inspect() {
        throw Error('Candidate cannot be verified');
      },
    },
  });
  await expect(unavailable.prepareContact(p, p.cases[6]!.id)).rejects.toThrow(
    'Off cleanup unavailable',
  );
  await expect(runner(f).prepareContact(p, p.cases[6]!.id)).rejects.toThrow('not open');
  for (const i of [4, 5]) await expect(receipt(f, p, i)).rejects.toThrow('sealed');
  f.controls.offBlocked(false);
  expect(await runner(f).recover(p)).toBe('failed');
  expect(await f.open(p)).toBe('failed');
  await expect(f.open(plan({ ...inquiry, runId: 'four-only' }, 4))).rejects.toThrow('roster');
  expect(f.counts().sends).toBe(6);
  expect(f.exports()).toBe(0);
});

test('a matching restart reconciles a lost dispatch reply without sending twice', async () => {
  const f = fixture(),
    p = plan(codes);
  await f.open(p);
  f.controls.loseAck(1);
  await expect(submit(f, p, 0)).rejects.toThrow();
  expect(await runner(f).recover(p)).toBe('active');
  await submit(f, p, 0);
  await receipt(f, p, 0);
  expect(f.counts().sends).toBe(1);
  expect(f.counts().reconciliations).toBeGreaterThan(0);
});

test('opaque mailbox case IDs remain bound to their original run after handoff', async () => {
  const f = fixture(),
    p = plan(codes);
  await f.open(p);
  await cohort(f, p);
  expect(await runner(f).finish(p)).toBe('passed');
  const next = plan({ ...codes, runId: 'second-codes' });
  next.cases[2]!.id = p.cases[2]!.id;
  const before = f.counts();
  await expect(f.open(next)).rejects.toThrow('Case ID');
  expect(f.counts()).toEqual(before);
  expect(f.state.on).toBe(false);
  expect(f.state.hold).toBeNull();
});
test('concurrent starts and duplicate case admission conditionally select one owner and one send', async () => {
  const f = fixture(),
    a = plan(inquiry),
    b = plan(codes);
  const starts = await Promise.all([f.open(a), f.open(b)]);
  expect(starts.sort()).toEqual(['active', 'waiting']);
  const p = f.state.on ? b : a;
  await Promise.allSettled([submit(f, p, 0), submit(f, p, 0)]);
  expect(f.counts().sends).toBe(1);
});
test('different trial, manifests, candidate or recovery owner cannot disturb the active run', async () => {
  const f = fixture(),
    p = plan(codes);
  await f.open(p);
  for (const wrong of [
    { ...p, trial: 'T071' as const },
    { ...p, candidateId: 'candidate-b' },
    { ...p, artifacts: { ...p.artifacts, assets: hex('9') } },
  ]) {
    await expect(f.open(wrong)).rejects.toThrow();
    await expect(runner(f).recover(wrong)).rejects.toThrow();
  }
  await expect(runner(f).recover(plan(inquiry))).rejects.toThrow();
  expect(f.state.on).toBe(true);
  expect(f.counts()).toEqual({ sends: 0, offAttempts: 0, reconciliations: 0 });
  expect(f.exports()).toBe(0);
  expect(await runner(f).recover(p)).toBe('active');
});
test.each(['candidate', 'artifact', 'sender', 'hold', 'destination'] as const)(
  'matching owner reconciles %s drift before off handoff',
  async (drift) => {
    const f = fixture(),
      p = plan(drift === 'destination' ? inquiry : codes);
    await f.open(p);
    await cohort(f, p, 5);
    if (drift === 'candidate') f.state.candidateId = 'candidate-b';
    if (drift === 'artifact') f.state.artifacts = { ...artifacts, api: hex('e') };
    if (drift === 'sender') f.state.sender = hex('e');
    if (drift === 'hold') f.state.hold = 'replacement';
    if (drift === 'destination') f.state.destination = hex('d');
    f.controls.offBlocked(true);
    await expect(runner(f).recover(p)).rejects.toThrow();
    expect(await f.open(plan({ ...codes, runId: 'later' }))).toBe('waiting');
    f.controls.offBlocked(false);
    expect(await runner(f).recover(p)).toBe('failed');
    expect(f.state.on).toBe(false);
    expect(f.counts().sends).toBe(5);
    expect(f.exports()).toBe(0);
  },
);
test('a replacement configuration hold fails even after the original sender and mailbox return', async () => {
  const f = fixture(),
    p = plan(inquiry);
  await f.open(p);
  await cohort(f, p, 5);
  f.state.hold = null;
  expect(f.edit('sender', hex('8'))).toBe(true);
  expect(f.edit('sender', hex('5'))).toBe(true);
  expect(f.edit('destination', hex('9'))).toBe(true);
  expect(f.edit('destination', hex('a'))).toBe(true);
  await f.env.port.acquireHold(p);
  expect(await runner(f).finish(p)).toBe('failed');
  expect(f.exports()).toBe(0);
  const next = plan({ ...inquiry, runId: 'next' });
  await f.open(next);
  await cohort(f, next);
  expect(await runner(f).finish(next)).toBe('passed');
});
test.each([
  'missing',
  'conflicting',
  'senderMatches',
  'mailboxMatches',
  'fieldsMatch',
  'direct-api',
] as const)('a %s inquiry observation cannot qualify a cohort', async (issue) => {
  const f = fixture(),
    p = plan(inquiry);
  await f.open(p);
  await cohort(f, p, 9);
  if (issue === 'direct-api') f.controls.direct();
  if (issue === 'senderMatches') f.controls.differentSender();
  if (issue === 'mailboxMatches') f.controls.differentMailbox();
  await submit(f, p, 9);
  if (issue === 'conflicting') {
    await receipt(f, p, 9);
    await expect(
      receipt(f, p, 9, { receivedAt: new Date(origin + 1201).toISOString() }),
    ).rejects.toThrow();
  } else if (issue !== 'missing') {
    await receipt(f, p, 9, issue === 'fieldsMatch' ? { fieldsMatch: false } : {});
  }
  expect(await runner(f).finish(p)).toBe('failed');
  expect(f.exports()).toBe(0);
});
test('only the assigned tester can attest to a dispatched case on the frozen roster', async () => {
  const f = fixture(),
    p = plan(codes);
  await f.open(p);
  await submit(f, p, 0);
  const observation = f.observed.get(p.cases[0]!.id)!;
  for (const [actor, id] of [
    ['wrong', observation.caseId],
    ['tester-0', 'unknown'],
    ['tester-0', p.cases[2]!.id],
  ] as const)
    await expect(runner(f).observe(p, actor, { ...observation, caseId: id })).rejects.toThrow();
  await cohort(f, p);
  expect(await runner(f).finish(p)).toBe('passed');
});
test('the ten original cases are mandatory before dispatch, across restart and at finish', async () => {
  const f = fixture(),
    p = plan(inquiry);
  await expect(f.open(plan(inquiry, 9))).rejects.toThrow();
  expect(f.counts().sends).toBe(0);
  await f.open(p);
  await cohort(f, p, 9);
  await expect(runner(f).recover(plan(inquiry, 9))).rejects.toThrow();
  expect(await runner(f).finish(p)).toBe('failed');
  expect(f.exports()).toBe(0);
  expect(f.counts().sends).toBe(9);
});
test.each(['off', 'readback', 'export'] as const)(
  'interrupted %s keeps ownership until recovery completes once',
  async (fault) => {
    const f = fixture(),
      p = plan(codes);
    await f.open(p);
    await cohort(f, p);
    if (fault === 'off') f.controls.offBlocked(true);
    if (fault === 'readback') f.controls.offUnreadable(true);
    if (fault === 'export') f.controls.exportInterrupted();
    await expect(runner(f).finish(p)).rejects.toThrow();
    expect(f.exports()).toBe(0);
    expect(await f.open(plan(inquiry))).toBe('waiting');
    f.controls.offBlocked(false);
    f.controls.offUnreadable(false);
    expect(await runner(f).recover(p)).toBe('passed');
    expect(await runner(f).recover(p)).toBe('passed');
    expect(f.exports()).toBe(1);
    expect(f.counts().sends).toBe(10);
    expect(f.state.on).toBe(false);
  },
);
test('an outstanding configuration edit must drain before the hold or any send', async () => {
  const f = fixture(),
    p = plan(inquiry);
  f.controls.pending(true);
  await expect(f.open(p)).rejects.toThrow();
  expect(f.state.hold).toBeNull();
  expect(f.counts().sends).toBe(0);
});

test('the operator entry dispatches a newly claimed roster once and accepts only designated tester observations', async () => {
  const f = fixture(),
    p = plan(inquiry),
    ops = ['operator'];
  const start = { ...inquiry, operation: 'start' as const },
    finish = { ...inquiry, operation: 'finish' as const };
  await expect(runTrialOperation(runner(f), p, start, 'tester-0', ops)).rejects.toThrow();
  await expect(
    runTrialOperation(runner(f), p, { ...start, candidateId: 'different' }, 'operator', ops),
  ).rejects.toThrow();
  expect(await runTrialOperation(runner(f), p, start, 'operator', ops)).toBe('active');
  expect(await runTrialOperation(runner(f), p, start, 'operator', ops)).toBe('active');
  expect(f.counts().sends).toBe(10);
  await expect(runTrialOperation(runner(f), p, finish, 'tester-0', ops)).rejects.toThrow();
  for (const c of p.cases) {
    const input = {
      ...inquiry,
      operation: 'observe-receipt' as const,
      receipt: f.observed.get(c.id)!,
    };
    await expect(runTrialOperation(runner(f), p, input, 'unassigned', ops)).rejects.toThrow();
    expect(await runTrialOperation(runner(f), p, input, c.tester, ops)).toBe('observed');
  }
  expect(await runTrialOperation(runner(f), p, finish, 'operator', ops)).toBe('passed');
});

test('incorrect immutable evidence retains ownership even if the stored status says passed', async () => {
  const f = fixture(),
    p = plan(codes);
  await f.open(p);
  await cohort(f, p);
  f.controls.exportInterrupted();
  await expect(runner(f).finish(p)).rejects.toThrow();
  const owner = JSON.parse(f.objects.get('live-mail-trials/live-mail-trial/owner')!.value);
  const sealed = JSON.parse(owner.sealedResult);
  expect(owner.roster).toEqual(p.cases);
  const key = 'live-mail-trials/live-mail-trial/runs/' + p.runId + '/result';
  await f.env.store.write(key, null, JSON.stringify({ ...sealed, started: 2 }));
  await expect(runner(f).recover(p)).rejects.toThrow('disagree');
  expect(await f.open(plan(inquiry))).toBe('waiting');
  expect(f.state.hold).toBeTruthy();
});
test.each(['senderMatches', 'mailboxMatches'] as const)(
  'verification receipt with wrong %s fails',
  async (field) => {
    const f = fixture(),
      p = plan(codes);
    await f.open(p);
    await cohort(f, p, 9);
    if (field === 'senderMatches') f.controls.differentSender();
    else f.controls.differentMailbox();
    await submit(f, p, 9);
    await receipt(f, p, 9);
    expect(await runner(f).finish(p)).toBe('failed');
    expect(f.exports()).toBe(0);
  },
);
test('a matching recovery reconciles an unacknowledged send even when the hold has drifted', async () => {
  const f = fixture(),
    p = plan(codes);
  await f.open(p);
  f.controls.loseAck(1);
  await expect(submit(f, p, 0)).rejects.toThrow();
  f.state.hold = 'replacement';
  expect(await runner(f).recover(p)).toBe('failed');
  expect(f.counts().reconciliations).toBe(1);
  expect(f.counts().sends).toBe(1);
  expect(f.exports()).toBe(0);
});
