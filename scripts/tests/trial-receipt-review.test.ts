import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';
import { buildMime } from '../../apps/api/src/services/email';
import { compareOriginal, reviewCases } from '../private-browser/receipt-review';
import { matchesTrialForm, trialExample } from '../private-browser/inquiry-cases';

const from = 'studio@example.invalid',
  to = 'inbox@example.invalid',
  replyTo = 'trial@example.invalid';
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const profiles = { sender: sha(JSON.stringify([from, from])), destination: sha(to) };
const id = 't071-20261202-05';
const received =
  'Received: from host\r\n by atlas.test.yahoo.com with HTTPS; Tue, 15 Dec 2026 12:33:32 -0500\r\n';
function original(change: Record<string, string> = {}) {
  return (
    received +
    'Date: Tue, 15 Dec 2026 17:33:25 +0000\r\n' +
    buildMime({
      from,
      to,
      replyTo,
      subject: 'New Family photography inquiry',
      body: [
        'First name: ' + id,
        'Last name: Example',
        'Email: ' + replyTo,
        'Preferred contact: email',
        'Session type: Family',
        'Message: A synthetic family inquiry.',
      ].join('\n'),
      ...change,
    })
  );
}
const expected = {
  caseId: id,
  receivedAt: '2026-12-15T17:33:32.000Z',
  senderMatches: true,
  mailboxMatches: true,
  replyMatches: true,
  bodyMatches: true,
  subjectMatches: true,
};
const row = { id, submitted: '2026-12-15T17:33:26.673Z' };
test.each(['07', '08', '09', '10'])(
  'the protected form requires the exact synthetic fields for case %s',
  (suffix) => {
    const caseId = 't071-20261215-' + suffix;
    const { fields } = trialExample(caseId);
    const submission = { ...fields, turnstileToken: 'test-token' };
    expect(matchesTrialForm(caseId, submission)).toBe(true);
    for (const key of Object.keys(submission)) {
      const changed: Record<string, unknown> = { ...submission };
      delete changed[key];
      expect(matchesTrialForm(caseId, changed)).toBe(false);
      if (key !== 'turnstileToken')
        expect(matchesTrialForm(caseId, { ...submission, [key]: 'different' })).toBe(false);
    }
    expect(matchesTrialForm(caseId, { ...submission, internalId: 'unlisted' })).toBe(false);
  },
);
test.each([
  ['07', 'Due date: 2027-02-01'],
  ['07', 'Children participating: true'],
  ['09', 'Children’s details: unexpected'],
  ['09', 'Children participating: false'],
  ['09', 'Phone: 860-555-0109'],
])('reports a field that should be absent in case %s (%s)', async (suffix, extra) => {
  const caseId = 't071-20261215-' + suffix;
  const { lines, session } = trialExample(caseId);
  const message = original({
    subject: 'New ' + session + ' photography inquiry',
    body: [...lines, extra].join('\n'),
  });
  const check = await compareOriginal(message, profiles);
  expect(check?.bodyMatches).toBe(false);
  const result = reviewCases(
    [{ id: caseId, submitted: row.submitted }],
    [check],
    Date.parse('2026-12-15T17:35:00Z'),
  );
  expect(result.rows[0]?.issues).toEqual([extra.split(':')[0]]);
  expect(result.ready).toBe(false);
});
test('checks every applicable field for a text inquiry and reports only names of mismatches', async () => {
  const lines = [
    'First name: t071-20261215-08',
    'Last name: Example',
    'Email: trial@example.invalid',
    'Phone: 860-555-0108',
    'Preferred contact: text',
    'Postal code: 06008',
    'Session type: Maternity',
    'Preferred day: 2027-01-29',
    'Due date: 2027-03-15',
    'Preferred timeframe: Weekday morning',
    'Children participating: true',
    'Children’s details: One older sibling',
    'Special requests: Include a seated portrait.',
    'Session length (hours): 2',
    'Number of people: 3',
    'Shoot location: Studio',
    'Referral source: Business Card',
    'Message: A synthetic maternity inquiry.',
  ];
  const compare = (fields: string[]) =>
    compareOriginal(
      original({
        subject: 'New Maternity photography inquiry',
        body: fields.join('\n'),
      }),
      profiles,
    );
  expect(await compare(lines)).toEqual({ ...expected, caseId: 't071-20261215-08' });
  for (const line of lines.slice(1)) {
    const label = line.split(':')[0]!;
    for (const changed of [
      lines.filter((x) => x !== line),
      lines.map((x) => (x === line ? label + ': PRIVATE VALUE' : x)),
      [...lines, line],
    ]) {
      const match = await compare(changed);
      expect(match).toMatchObject({
        bodyMatches: false,
        fieldIssues: expect.arrayContaining([label]),
      });
      expect(JSON.stringify(match)).not.toContain('PRIVATE VALUE');
    }
  }
  expect(await compare([...lines, 'Internal token: PRIVATE VALUE'])).toMatchObject({
    bodyMatches: false,
  });
  expect(await compare([...lines.slice(1), lines[0]!])).toMatchObject({ bodyMatches: false });
});
test('reads the top receiving hop with seconds, folded headers, MIME subject and CRLF body', async () => {
  const match = await compareOriginal(original(), profiles);
  expect(match).toEqual(expected);
  expect(JSON.stringify(match)).not.toContain('@');
  expect(await compareOriginal(original().replaceAll('\r\n', '\n'), profiles)).toEqual(expected);
});
test('recognizes a final Yahoo mailbox pod on an internal service host', async () => {
  const internal = received.replace(
    'atlas.test.yahoo.com',
    'mail-service.test.svc.cluster.local\r\n pod-id delivery.test.yahoo.com',
  );
  const message = original().replace(received, internal);
  expect(await compareOriginal(message, profiles)).toEqual(expected);
  expect(await compareOriginal(message.replace('HTTPS;', 'HTTP;'), profiles)).toEqual(expected);
  for (const hop of [
    internal.replace('test.svc.cluster.local', 'other.invalid'),
    internal.replace('yahoo.com', 'yahoo.com.invalid'),
    internal.replace('pod-id', 'comment'),
    internal.replace('HTTPS;', 'SMTP;'),
    internal.replace('12:33:32', '12:33'),
    internal.replace('delivery.test.yahoo.com', 'unknown.invalid by fake.yahoo.com'),
  ]) {
    // A valid earlier hop must never supply the inbox time.
    expect(await compareOriginal(hop + original(), profiles)).toBeNull();
  }
});
test.each([
  ['from', 'senderMatches'],
  ['to', 'mailboxMatches'],
  ['replyTo', 'replyMatches'],
  ['subject', 'subjectMatches'],
])('flags changed %s independently', async (key, flag) => {
  expect(await compareOriginal(original({ [key]: 'different@example.invalid' }), profiles)).toEqual(
    { ...expected, [flag]: false },
  );
});
test('rejects a missing or ambiguous case, a missing inbox timestamp and incomplete originals', async () => {
  const raw = original();
  for (const value of [
    raw.slice(received.length),
    raw.replace('atlas.test.yahoo.com', 'other.invalid'),
    raw.replace('12:33:32', '12:33'),
    raw.replace('12:33:32', '25:01:00'),
    original({ body: 'First name: ' + id + '\nFirst name: ' + id }),
    raw.slice(0, 78),
    '',
    'x'.repeat(262145),
  ])
    expect(await compareOriginal(value, profiles)).toBeNull();
});
test('rejects duplicated address headers, extra recipients and changed or extra fields', async () => {
  const raw = original();
  for (const value of [
    raw.replace('From:', 'From: ' + from + '\r\nFrom:'),
    raw.replace('From: ' + from, 'From: ' + from + ', another@example.invalid'),
  ])
    expect((await compareOriginal(value, profiles))?.senderMatches).toBe(false);
  expect(
    (
      await compareOriginal(
        raw.replace('To: ' + to, 'To: ' + to + ', other@example.invalid'),
        profiles,
      )
    )?.mailboxMatches,
  ).toBe(false);
  expect(
    (await compareOriginal(original({ body: 'First name: ' + id + '\nExtra: value' }), profiles))
      ?.bodyMatches,
  ).toBe(false);
});
test('matches each case to its own submission and refuses early, late, extra, missing or duplicate observations', () => {
  const now = Date.parse('2026-12-15T19:00:00Z');
  const cases = Array.from({ length: 6 }, (_, i) => ({
    ...row,
    id: id.slice(0, -2) + String(i + 5).padStart(2, '0'),
  }));
  const results = cases.map((r) => ({ ...expected, caseId: r.id })).reverse();
  const full = reviewCases(cases, results, now);
  expect(full.ready).toBe(true);
  expect(full.rows[0]).toMatchObject({ caseId: id, elapsedMs: 5327 });
  for (const items of [
    results.slice(1),
    [...results, expected],
    [...results, null],
    [...results, { ...expected, caseId: 'other' }],
  ])
    expect(reviewCases(cases, items, now).ready).toBe(false);
  for (const change of [
    { receivedAt: '2026-12-15T17:33:26.000Z' },
    { receivedAt: '2026-12-15T17:38:27.000Z' },
    { receivedAt: 'bad' },
    { senderMatches: false },
    { mailboxMatches: false },
    { bodyMatches: false },
    { subjectMatches: false },
    { replyMatches: false },
  ])
    expect(
      reviewCases(cases, [...results.slice(0, -1), { ...expected, ...change }], now).ready,
    ).toBe(false);
  expect(reviewCases(cases, results, 0).ready).toBe(false);
  expect(
    reviewCases(
      cases.map((r) => ({ ...r, submitted: null })),
      results,
      now,
    ).ready,
  ).toBe(false);
  expect(reviewCases([], [], now).ready).toBe(false);
});
