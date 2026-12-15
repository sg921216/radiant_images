import { test, expect } from '@playwright/test';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { reviewServer, type ReviewState } from '../scripts/trial-receipt-review';
import { buildMime } from '../apps/api/src/services/email';
import { TrialReadApprovalRequired } from '../scripts/live-mail-trial';
import { trialExample } from '../scripts/private-browser/inquiry-cases';

test('a local batch review keeps message contents in the browser and requires all receipts', async ({
  page,
  request,
}) => {
  const from = 'approved@example.invalid',
    to = 'review@example.invalid',
    replyTo = 'trial@example.invalid';
  const hash = (s: string) => createHash('sha256').update(s).digest('hex');
  const clock = '2026-01-01T10:02:00.000Z';
  const state: ReviewState = {
    candidateId: 'example',
    startedAt: clock,
    cases: Array.from({ length: 10 }, (_, i) => {
      const id = 't071-20260101-' + String(i + 1).padStart(2, '0');
      return {
        id,
        admittedAt: clock,
        dispatch: {
          caseId: id,
          requestId: 'req-' + i,
          startedAt: clock,
          source: 'contact-form',
          candidateId: 'example',
        },
        ...(i < 4
          ? {
              receipt: {
                caseId: id,
                receivedAt: '2026-01-01T10:02:03.000Z',
                senderMatches: true,
                mailboxMatches: true,
                fieldsMatch: true,
              },
            }
          : {}),
      };
    }),
  };
  let approved = false;
  await using server = (
    await reviewServer(
      { sender: hash(JSON.stringify([from, from])), destination: hash(to) },
      async () => {
        if (!approved) throw new TrialReadApprovalRequired('Renew');
        return state;
      },
    )
  ).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Loopback failed');
  const root = 'http://127.0.0.1:' + address.port;
  const originals = state.cases.slice(4).map(({ id }) => ({
    name: 'local-' + id + '.eml',
    mimeType: 'message/rfc822',
    buffer: Buffer.from(
      'Received: from relay by atlas.mail.yahoo.com with HTTPS; Thu, 1 Jan 2026 10:02:06 +0000\r\n' +
        buildMime({
          from,
          to,
          replyTo,
          subject: 'New ' + trialExample(id).session + ' photography inquiry',
          body: trialExample(id).lines.join('\n'),
        }),
    ),
  }));
  let external = 0;
  const outgoing: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith(root + '/')) external++;
    if (r.method() === 'POST') outgoing.push(r.postData() ?? '');
  });
  await page.goto(root);
  const input = page.locator('input[type=file]');
  await expect(input).toBeEnabled({ timeout: 1500 });
  expect.soft(await input.getAttribute('accept')).toContain('.txt');
  originals[0]!.name = 'case-05.txt';
  originals[0]!.mimeType = 'text/plain';
  originals[0]!.buffer = Buffer.concat([Buffer.from('\ufeff'), originals[0]!.buffer]);
  await input.setInputFiles(originals);
  await expect(page.locator('#summary')).toContainText('6 originals');
  await expect(page.locator('#summary')).not.toContainText('All ten checks passed');
  approved = true;
  await page.getByRole('button', { name: 'Refresh submissions' }).click();
  await expect(page.locator('#summary')).toContainText('All ten checks passed');
  await expect(page.locator('td.good')).toHaveCount(6);
  await expect(page.getByText('18 fields checked')).toHaveCount(2);
  await expect(page.locator('body')).not.toContainText('@');
  expect(external).toBe(0);
  expect(outgoing).toHaveLength(1);
  expect(outgoing[0]).not.toMatch(/@|Received:|New Family|base64|synthetic family|\.eml/);
  await page.reload();
  await expect(page.locator('#summary')).toContainText('All ten checks passed');
  await input.setInputFiles(originals[0]!);
  await expect(page.getByText('Duplicate message')).toBeVisible();
  await expect(page.locator('#summary')).not.toContainText('All ten checks passed');
  await page.getByRole('button', { name: 'Clear imports' }).click();
  await expect(page.getByText('Awaiting original')).toHaveCount(6);
  expect
    .soft(
      (
        await request.get(root + '/', {
          headers: {
            'Sec-Fetch-Site': 'cross-site',
            'Sec-Fetch-Mode': 'navigate',
            'Sec-Fetch-Dest': 'document',
          },
        })
      ).status(),
    )
    .toBe(200);
  await page.locator('summary').click();
  const paste = page.locator('#paste');
  await expect(paste).toBeEditable({ timeout: 1200 });
  await paste.evaluate((element, raw) => {
    const ev = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { getData: () => raw } });
    element.dispatchEvent(ev);
  }, originals[0]!.buffer.toString('utf8'));
  await expect(paste).toHaveValue('');
  await expect(page.locator('td.good')).toHaveCount(1);
  state.locked = true;
  for (const item of state.cases.slice(6)) delete item.dispatch;
  await page.getByRole('button', { name: 'Refresh submissions' }).click();
  await expect(page.locator('#summary')).toContainText('Do not send or resend');
  await input.setInputFiles(originals[1]!);
  await expect(page.locator('td.good')).toHaveCount(2);
  await expect(page.locator('#status')).toContainText('2 of 2 emails matched locally');
  await expect(page.locator('#summary')).toContainText('6 of 10 submissions');
  await expect(page.locator('#summary')).toContainText('4 official receipts');
  await expect(page.locator('#summary')).toContainText('cannot qualify');
  await expect(page.locator('#panel')).toBeHidden();
  await page.reload();
  await expect(page.locator('#status')).toContainText('2 of 2 emails matched locally');
  await page.getByRole('button', { name: 'Clear imports' }).click();
  await expect(page.locator('#panel')).toBeVisible();
  expect(outgoing.at(-1)).not.toMatch(/@|Received:|New Family|base64|synthetic family|\.eml/);
  expect((await request.get(root + '/review')).status()).toBe(404);
  expect(
    (
      await request.post(root + '/review', {
        headers: { Origin: 'https://outside.invalid', 'X-Local-Review': '1' },
        data: [],
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post(root + '/review', {
        headers: { Origin: root, 'X-Local-Review': '1' },
        data: [{ unapproved: 'no' }],
      })
    ).status(),
  ).toBe(400);
});
