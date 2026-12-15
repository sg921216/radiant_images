import { expect, test } from 'vitest';
import { preview, type ReviewState } from '../trial-receipt-review';
const cases = Array.from({ length: 10 }, (_, i) => {
  const id = 't071-20261202-' + String(i + 1).padStart(2, '0');
  return {
    id,
    admittedAt: '2026-12-15T17:00:00.000Z',
    dispatch: {
      caseId: id,
      requestId: 'request-' + i,
      startedAt: '2026-12-15T17:00:02.000Z',
      candidateId: 'fixture',
      source: 'contact-form' as const,
    },
    ...(i < 4
      ? {
          receipt: {
            caseId: id,
            receivedAt: '2026-12-15T17:00:05.000Z',
            senderMatches: true,
            mailboxMatches: true,
            fieldsMatch: true,
          },
        }
      : {}),
  };
});
const state: ReviewState = { candidateId: 'fixture', startedAt: '2026-12-15T17:00:00.000Z', cases };
const checks = cases.slice(4).map(({ id }) => ({
  caseId: id,
  receivedAt: '2026-12-15T17:00:08.000Z',
  senderMatches: true,
  mailboxMatches: true,
  subjectMatches: true,
  bodyMatches: true,
  replyMatches: true,
}));
const now = Date.parse('2026-12-15T17:00:10.000Z');
test('offline comparisons of known submissions cannot qualify a run', () => {
  const history = cases.slice(4, 6).map((c) => ({ id: c.id, submitted: c.dispatch.startedAt }));
  const report = preview({ history, recorded: 4 }, checks.slice(0, 2), now);
  expect(report).toMatchObject({ locked: true, ready: false, recorded: 4 });
  expect(report.rows.map((row) => row.issues)).toEqual([[], []]);
});
test('failed trials still compare acknowledged cases locally and can never qualify', () => {
  const stopped = { ...structuredClone(state), locked: true };
  expect(preview(stopped, checks, now).ready).toBe(false);
  for (const item of stopped.cases.slice(6)) delete item.dispatch;
  const report = preview(stopped, checks.slice(0, 2), now);
  expect(report).toMatchObject({ locked: true, recorded: 4, ready: false });
  expect(report.rows.map((r) => r.issues)).toEqual([[], []]);
});
test('a read-only preview qualifies all ten with the existing trial policy without accepting receipts', () => {
  const original = JSON.stringify(state);
  expect(preview(state, checks, now)).toMatchObject({ ready: true, recorded: 4 });
  expect(JSON.stringify(state)).toBe(original);
  expect(preview(state, checks.slice(1), now).ready).toBe(false);
  expect(preview(state, [...checks, checks[0]!], now).ready).toBe(false);
  expect(preview(state, [...checks, { ...checks[0]!, caseId: cases[0]!.id }], now).ready).toBe(
    false,
  );
});
test('a repeated request, a different source or a previously failed observation blocks readiness', () => {
  for (const change of [
    { requestId: 'request-0' },
    { source: 'direct-api' as const },
    { candidateId: 'stale' },
  ]) {
    const changed = structuredClone(state);
    Object.assign(changed.cases[6]!.dispatch!, change);
    expect(preview(changed, checks, now).ready).toBe(false);
  }
  const invalid = structuredClone(state);
  invalid.cases[1]!.receipt!.mailboxMatches = false;
  expect(preview(invalid, checks, now).ready).toBe(false);
});
