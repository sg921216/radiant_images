export const repository = 'sg921216/radiant_images';
export const branch = 'ops/t066-20261126';
export const workflow = '.github/workflows/t066-capacity.yml';
export const scheduledAt = Date.parse('2026-11-27T00:10:00Z');
export const expiresAt = scheduledAt + 60 * 60 * 1000;
export const expected = { clients: 200, emails: 17002, audits: 4800 };
export const resultKey = 'rehearsal/t066-capacity/result.json';

export function verifyRun(run, proof) {
  if (
    run.id !== proof.runId ||
    run.head_sha !== proof.sha ||
    run.repository?.full_name !== repository ||
    run.head_repository?.full_name !== repository ||
    run.path !== workflow ||
    run.event !== 'push' ||
    run.head_branch !== branch ||
    run.run_attempt !== 1 ||
    run.status !== 'completed' ||
    run.conclusion !== 'success'
  ) {
    throw new Error('github_run_not_authorized');
  }
}

export function quota(result) {
  if (result.rows !== 1 || result.data?.length !== 1) throw new Error('meter_unavailable');
  const { requests, writes } = result.data[0];
  if (!Number.isSafeInteger(requests) || requests < 0) throw new Error('meter_unavailable');
  if (requests === 0 && writes === null) return 0;
  if (!Number.isSafeInteger(writes) || writes < 0 || (!requests && writes > 0))
    throw new Error('meter_unavailable');
  return writes;
}

export function admit(now, usage) {
  if (now < scheduledAt || now >= expiresAt) throw new Error('outside_restore_window');
  if (!Number.isSafeInteger(usage) || usage < 0 || usage + 90000 > 100000)
    throw new Error('daily_quota');
}

export function verifyPopulation(row) {
  if (
    !row ||
    Object.entries(expected).some(([key, count]) => row[key] !== count) ||
    !row.revision ||
    ![0, 1, 2].includes(row.state)
  )
    throw new Error('fixture_changed');
}
