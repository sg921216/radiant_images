import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { expected, scheduledAt, resultKey } from './permit.mjs';
registerHooks({
  resolve(name, context, next) {
    if (name === 'cloudflare:workers')
      return {
        shortCircuit: true,
        url:
          'data:text/javascript,' +
          encodeURIComponent(
            'export class DurableObject {constructor(ctx,env){this.ctx=ctx; this.env=env}}',
          ),
      };
    return next(name, context);
  },
});
const { CapacityAlarm } = await import('./controller.mjs');

function fixture(usage = 0, options = {}) {
  const record = {
    state: 'armed',
    proof: { sha: 'a'.repeat(40), runId: 1234 },
    revision: 'old',
    note: 'sample',
  };
  const data = new Map([['record', record]]);
  const storage = {
    get: async (key) => data.get(key),
    put: async (k, v) => data.set(k, v),
    transaction: async (fn) => fn(storage),
    setAlarm: async (t) => data.set('alarm', t),
  };
  const row = { ...expected, state: 0, revision: 'old', notes: record.note };
  const commands = [];
  let imports = 0;
  const bucket = {
    head: async () => ({
      size: 6162705,
      customMetadata: { createdAt: '2026-11-26T19:25:58.499Z' },
    }),
    put: async (k, v) => data.set(k, JSON.parse(v)),
    list: async () => ({ truncated: false, objects: [] }),
  };
  const env = {
    RUN: 'sample',
    COPY_CREATED: '2026-11-26T19:25:58.499Z',
    COPY_KEY: 'backups/fixture',
    RECOVERY: bucket,
    MEDIA: bucket,
    ANALYTICS: { query: async () => ({ rows: 1, data: [{ requests: 1, writes: usage }] }) },
    DB: {
      prepare: () => ({
        first: async () => ({ ...row }),
        bind: (marker) => ({
          run: async () => {
            row.notes = marker;
            return { meta: { changes: 1 } };
          },
        }),
      }),
    },
    TARGET: {
      fetch: async (_url, req) => {
        const op = JSON.parse(req.body);
        commands.push(op);
        if (op.at) {
          row.state = 1;
          return new Response(null, { status: 500 });
        }
        if (op.action === 'reopen' && row.state === 1) return new Response(null, { status: 500 });
        if (op.action === 'restore') {
          imports++;
          if (options.ambiguous) throw new Error('transport loss');
          row.notes = record.note;
          row.revision = 'new';
          row.state = 2;
        }
        if (op.action === 'reopen') row.state = 0;
        return new Response(null, { status: 200 });
      },
    },
  };
  return { alarm: new CapacityAlarm({ storage }, env), data, commands, imports: () => imports };
}

test('the alarm refuses day 28, verifies the eligible copy, and records one result across retries', async (t) => {
  t.mock.method(Date, 'now', () => scheduledAt);
  const f = fixture(91);
  await f.alarm.alarm();
  assert.equal(f.data.get(resultKey).state, 'verified');
  assert.deepEqual(f.data.get(resultKey).counts, expected);
  assert.equal(f.data.get(resultKey).usage, 91);
  assert.equal(f.commands[0].at, '2026-12-24T19:25:58.499Z');
  assert.deepEqual(
    f.commands.map((c) => c.action),
    ['restore', 'reopen', 'restore', 'reopen'],
  );
  await f.alarm.alarm();
  assert.equal(f.imports(), 1);
});
test('an over-quota day and an early alarm make zero recovery calls', async (t) => {
  const clock = t.mock.method(Date, 'now', () => scheduledAt - 1);
  const f = fixture(10001);
  await f.alarm.alarm();
  assert.equal(f.data.get('alarm'), scheduledAt);
  clock.mock.mockImplementation(() => scheduledAt);
  await f.alarm.alarm();
  assert.equal(f.data.get(resultKey).issue, 'daily_quota');
  assert.equal(f.commands.length, 0);
});
test('ambiguous or interrupted imports stay closed to automatic replay', async (t) => {
  t.mock.method(Date, 'now', () => scheduledAt);
  const f = fixture(0, { ambiguous: true });
  await f.alarm.alarm();
  assert.equal(f.data.get(resultKey).state, 'review');
  await f.alarm.alarm();
  assert.equal(f.imports(), 1);
  const g = fixture();
  g.data.get('record').state = 'claimed';
  await g.alarm.alarm();
  assert.equal(g.data.get(resultKey).issue, 'interrupted_after_claim');
  assert.equal(g.commands.length, 0);
});
