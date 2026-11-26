import assert from 'node:assert/strict';
import test from 'node:test';
import {
  branch,
  repository,
  workflow,
  scheduledAt,
  expiresAt,
  verifyRun,
  expected,
  verifyPopulation,
  quota,
  admit,
} from './permit.mjs';

const proof = { runId: 1234, sha: 'a'.repeat(40) };
const run = {
  id: proof.runId,
  head_sha: proof.sha,
  repository: { full_name: repository },
  head_repository: { full_name: repository },
  path: workflow,
  event: 'push',
  head_branch: branch,
  run_attempt: 1,
  status: 'completed',
  conclusion: 'success',
};
test('only the pinned successful repository push authorizes this copy', () => {
  verifyRun(run, proof);
  for (const [key, value] of Object.entries(run)) {
    assert.throws(() => verifyRun({ ...run, [key]: typeof value === 'number' ? 0 : null }, proof));
  }
});
test('the UTC window and 90,000 reserved writes are enforced', () => {
  admit(scheduledAt, 10000);
  for (const [now, usage] of [
    [scheduledAt - 1, 0],
    [expiresAt, 0],
    [scheduledAt, 10001],
    [scheduledAt, -1],
    [scheduledAt, null],
  ]) {
    assert.throws(() => admit(now, usage));
  }
});
test('only explicit metered values and an empty aggregate are accepted', () => {
  for (const [requests, writes, expectedWrites] of [
    [17, 68439, 68439],
    [0, null, 0],
    [5, 0, 0],
  ]) {
    assert.equal(quota({ rows: 1, data: [{ requests, writes }] }), expectedWrites);
  }
  for (const result of [
    { rows: 0, data: [] },
    { rows: 1, data: [{ requests: 1, writes: null }] },
    { rows: 1, data: [{ requests: 0, writes: 1 }] },
  ]) {
    assert.throws(() => quota(result));
  }
});
test('all three full-population counts and the control revision are required', () => {
  const row = { ...expected, state: 0, revision: 'sample' };
  verifyPopulation(row);
  for (const key of Object.keys(expected))
    assert.throws(() => verifyPopulation({ ...row, [key]: 0 }));
  assert.throws(() => verifyPopulation({ ...row, revision: null }));
});
