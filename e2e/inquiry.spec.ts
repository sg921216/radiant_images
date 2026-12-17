import { test, expect } from './fixtures';
import { syntheticCaptcha, control, sentCount, apiOrigin, signInOwner } from './providers';
import type { Page } from '@playwright/test';
import { observeTrialContact } from '../scripts/private-browser/trial-contact';
import { submitTrialContact } from '../scripts/private-browser/live-trial-contact';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { trialExample, matchesTrialForm } from '../scripts/private-browser/inquiry-cases';
import { compareOriginal } from '../scripts/private-browser/receipt-review';
test.use({ screenshot: 'off' });
async function completeTrialVerification(page: Page, example: ReturnType<typeof trialExample>) {
  // The challenge can render while the private browser is still filling the
  // form. A second pointer action can then interrupt the checkbox or selects.
  for (const [key, value] of Object.entries(example.fields)) {
    if (key === 'childrenParticipating')
      await expect(page.getByLabel('Children are participating')).toBeChecked({
        checked: Boolean(value),
      });
    else await expect(page.locator('#' + key)).toHaveValue(String(value));
  }
  await page.getByRole('button', { name: 'Complete test verification' }).click();
}

for (const suffix of ['02', '04', '07', '08', '09', '10']) {
  test(
    'the private trial fills only its opened case and leaves verification and sending to the tester · ' +
      suffix,
    async ({ page, context, stack, request }) => {
      const today = new Date().toISOString();
      const next = 't071-' + today.slice(0, 10).replaceAll('-', '') + '-' + suffix;
      const example = trialExample(next);
      await control(request, { now: today });
      await syntheticCaptcha(context);
      const openings: string[] = [];
      let submissions = 0;
      context.on('request', (r) => {
        if (r.method() === 'POST' && r.url() === stack.api + '/inquiries') submissions++;
      });
      // Stand in for the private operator page only. Contact and its API run on the local stack.
      await page.route(stack.web + '/trial', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body:
            '<p id="progress"></p><section id="case" hidden><ul id="case-fields"></ul>' +
            '<form method="post" action="/trial/open" target="_blank" rel="noopener"><input type="hidden" name="id"><button>Open Contact for this case</button></form></section>' +
            '<script src="/trial/steps.js"></script>',
        }),
      );
      await page.route(stack.web + '/trial/steps.js', (route) =>
        route.fulfill({
          contentType: 'text/javascript',
          body: readFileSync('scripts/private-browser/tester-assets/trial/steps.js', 'utf8'),
        }),
      );
      await page.route(stack.web + '/trial/status', (route) =>
        route.fulfill({
          json: {
            active: true,
            completed: Number(suffix) - 1,
            example,
            next,
            runId: 'fixture',
            webVersion: 'local',
            apiOrigin: stack.web,
          },
        }),
      );
      await page.route(stack.web + '/trial/ready', (route) =>
        route.fulfill({ json: { ready: true } }),
      );
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'serviceWorker', {
          value: {
            register: async (path: string) => ({
              active: { state: 'activated', scriptURL: location.origin + path, postMessage() {} },
            }),
          },
        });
      });
      // WebKit cannot fulfill intercepted 303s. Use a real redirect in every browser.
      await using redirect = createServer((_req, res) => {
        res.writeHead(303, { Location: stack.web + '/contact?trial=fixture' }).end();
      }).listen(0, '127.0.0.1');
      await once(redirect, 'listening');
      const address = redirect.address();
      if (!address || typeof address === 'string') throw Error('Missing test redirect address');
      await context.route(stack.web + '/trial/open', async (route) => {
        const req = route.request();
        openings.push([req.method(), req.headers().origin, req.postData()].join(' '));
        await route.continue({ url: 'http://127.0.0.1:' + address.port + '/trial/open' });
      });
      await page.goto('/trial');
      await expect(page.locator('#progress')).toContainText(
        'Case ' + suffix + ' is ready. ' + (Number(suffix) - 1) + ' of 10 submitted.',
      );
      const [contact] = await Promise.all([
        context.waitForEvent('page'),
        page.getByRole('button', { name: 'Open Contact for case ' + suffix, exact: true }).click(),
      ]);
      await expect(contact.getByLabel('First name', { exact: true })).toBeEnabled();
      expect(openings).toEqual(['POST ' + stack.web + ' id=' + next]);
      await expect(contact.getByLabel('First name', { exact: true })).toHaveValue(next);
      await expect(page.locator('#case-fields li')).toHaveText(example.lines);
      if (suffix === '02' || suffix === '04') {
        await expect(contact.getByLabel('Last name', { exact: true })).toHaveValue('Example');
        await expect(contact.getByLabel('Email address', { exact: true })).toHaveValue(
          'trial@example.invalid',
        );
        await expect(contact.getByLabel('Preferred contact method')).toHaveValue('email');
        await expect(
          contact.getByLabel('Session type', { exact: true }).locator('option:checked'),
        ).toHaveText('Family');
        await expect(contact.getByLabel('Message', { exact: true })).toHaveValue(
          'A synthetic family inquiry.',
        );
        await expect(contact.getByLabel('Phone', { exact: false }).first()).toHaveValue('');
      }
      await expect(contact.getByRole('button', { name: 'Send inquiry' })).toBeDisabled();
      expect(await contact.evaluate(() => window.opener === null)).toBe(true);
      expect(submissions).toBe(0);
      expect(await sentCount(request)).toBe(0);
      if (suffix === '02' || suffix === '04') return;
      const [session, method, count, children, phone] = (
        {
          '07': ['Family', 'call', 16, false, true],
          '08': ['Maternity', 'text', 18, true, true],
          '09': ['Newborn', 'email', 15, false, false],
          '10': ['Newborn', 'call', 18, true, true],
        } as const
      )[suffix as '07' | '08' | '09' | '10'];
      expect(example.lines.length).toBe(count);
      expect(example.session).toBe(session);
      await expect(contact.locator('#contactMethod')).toHaveValue(method);
      await expect(contact.locator('#phone')).toHaveValue(phone ? '860-555-01' + suffix : '');
      await expect(contact.locator('#dueDate')).toHaveCount(session === 'Family' ? 0 : 1);
      await expect(contact.locator('#childrenDetails')).toHaveCount(
        children || session === 'Family' ? 1 : 0,
      );
      const participating = contact.getByLabel('Children are participating');
      if (session === 'Family') await expect(participating).toHaveCount(0);
      else await expect(participating).toBeChecked({ checked: children });
      // The synthetic challenge and the mailbox exist only in the isolated test stack.
      await completeTrialVerification(contact, example);
      const [post] = await Promise.all([
        contact.waitForRequest(
          (r) => r.method() === 'POST' && r.url() === stack.api + '/inquiries',
        ),
        contact.getByRole('button', { name: 'Send inquiry' }).click(),
      ]);
      expect(matchesTrialForm(next, post.postDataJSON())).toBe(true);
      await expect(contact.getByRole('status')).toContainText('accepted for delivery');
      expect(submissions).toBe(1);
      const mailbox = await request.get(stack.api + '/__test/messages', {
        headers: { 'X-Synthetic-Test': 'local-only' },
      });
      const { messages } = (await mailbox.json()) as { messages: string[] };
      expect(messages).toHaveLength(1);
      const raw = Buffer.from(JSON.parse(messages[0]!).raw, 'base64url').toString('utf8');
      const text = Buffer.from(raw.split('\r\n\r\n')[1]!, 'base64')
        .toString('utf8')
        .trimEnd()
        .replaceAll('\r\n', '\n');
      expect(text).toBe(example.lines.join('\n'));
      expect(text).not.toMatch(/turnstile|sessionTypeId|captcha/i);
      const hash = (s: string) => createHash('sha256').update(s).digest('hex');
      const check = await compareOriginal(
        'Received: from test by atlas.test.yahoo.com with HTTPS; Tue, 15 Dec 2026 17:33:32 +0000\r\n' +
          raw,
        {
          sender: hash(JSON.stringify(['owner@example.invalid', 'owner@example.invalid'])),
          destination: hash('inquiries@example.invalid'),
        },
      );
      expect(check).toMatchObject({
        caseId: next,
        senderMatches: true,
        mailboxMatches: true,
        replyMatches: true,
        subjectMatches: true,
        bodyMatches: true,
      });
    },
  );
}
for (const extended of [false, true]) {
  test(
    'the private target browser relays one candidate form POST and binds the observed response · ' +
      (extended ? 'full' : 'basic'),
    async ({ page, stack, request }) => {
      const now = new Date().toISOString();
      const caseId = extended
        ? 't071-' + now.slice(0, 10).replaceAll('-', '') + '-08'
        : 'trial-browser-01';
      if (extended) await control(request, { now });
      const versions: string[] = [];
      const submits: string[] = [];
      const target = {
        web: stack.web,
        api: stack.api,
        webVersion: 'controlled-web',
        readApi: (r: Request) => fetch(r),
        async readWeb(r: Request) {
          const response = await fetch(r);
          if (new URL(r.url).pathname !== '/contact') return response;
          versions.push(target.webVersion);
          const headers = new Headers(response.headers);
          headers.set('X-Trial-Web-Version', target.webVersion);
          return new Response(response.body, { status: response.status, headers });
        },
        async submit(r: Request) {
          const response = await fetch(r);
          submits.push(response.headers.get('X-Request-Id') ?? '');
          return response;
        },
      };
      const [observed] = await Promise.all([
        submitTrialContact(page, target, 'controlled-candidate', caseId),
        completeTrialVerification(page, trialExample(caseId)),
      ]);
      expect(versions).toEqual(['controlled-web']);
      expect(submits).toEqual([observed.requestId]);
      expect(observed).toMatchObject({
        source: 'contact-form',
        caseId,
        candidateId: 'controlled-candidate',
      });
      expect(await sentCount(request)).toBe(1);
    },
  );
}
async function fill(page: Page, legacy = false) {
  await syntheticCaptcha(page);
  await page.goto('/contact');
  await page.getByLabel('First name', { exact: true }).fill('Avery');
  await page.getByLabel('Last name', { exact: true }).fill('Example');
  await page.getByLabel('Email address', { exact: true }).fill('avery@example.invalid');
  if (legacy) await page.getByLabel('Shoot type', { exact: true }).selectOption('family');
  else await page.getByLabel('Session type', { exact: true }).selectOption({ label: 'Family' });
  await page.getByLabel('Message', { exact: true }).fill('A synthetic family inquiry.');
  await page.getByRole('button', { name: 'Complete test verification' }).click();
}
test('@smoke public navigation and service discovery', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) await menu.click();
  const navigation = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(navigation.getByRole('link')).toHaveText([
    'Maternity',
    'Newborn',
    'Family',
    'About',
    'Contact',
    'FAQ',
  ]);
  await navigation.getByRole('link', { name: 'Maternity', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'How It Works', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Book Now', exact: true }).first().click();
  await expect(page.getByLabel('First name', { exact: true })).toBeVisible();
});
test('@smoke supplied logo stays visible without covering desktop or mobile navigation', async ({
  page,
}, info) => {
  for (const width of [320, 768, 1001, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/about');
    const brand = page.getByRole('link', {
      name: 'Radiant Images Photography by Rebekah Galarza',
      exact: true,
    });
    const logo = brand.getByRole('img');
    await expect(logo).toBeVisible();
    await logo.evaluate((image: HTMLImageElement) => image.decode());
    const box = (await logo.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.width / box.height).toBeCloseTo(2, 1);
    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    if (width <= 1000) {
      await expect(nav).toBeHidden();
      const menuBox = (await menu.boundingBox())!;
      expect(box.x + box.width).toBeLessThan(menuBox.x);
      await menu.click();
      await expect(nav.getByRole('link')).toHaveCount(6);
      const faq = nav.getByRole('link', { name: 'FAQ', exact: true });
      await expect(faq).toBeVisible();
      await faq.focus();
      await page.keyboard.press('Escape');
      await expect(menu).toBeFocused();
      await expect(nav).toBeHidden();
    } else {
      await expect(menu).toBeHidden();
      expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
      for (const label of ['Maternity', 'Newborn', 'Family']) {
        const link = (await nav.getByRole('link', { name: label, exact: true }).boundingBox())!;
        expect(link.x + link.width).toBeLessThan(box.x);
      }
      for (const label of ['About', 'Contact', 'FAQ']) {
        const link = (await nav.getByRole('link', { name: label, exact: true }).boundingBox())!;
        expect(link.x).toBeGreaterThan(box.x + box.width);
      }
    }
    if (info.project.name === 'chromium-desktop')
      await page.screenshot({ path: info.outputPath(`logo-${width}.png`) });
    await brand.click();
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('main')).toBeFocused();
  }
});
test('@smoke contact keeps its public recovery address available', async ({ page }) => {
  await page.goto('/contact');
  await expect(page.getByRole('link', { name: 'hello@example.invalid' })).toHaveAttribute(
    'href',
    'mailto:hello@example.invalid',
  );
  await expect(page.getByLabel('Message', { exact: true })).toBeVisible();
});
test('@smoke inquiry reaches the real Worker once and reports provider acceptance', async ({
  page,
  request,
}) => {
  await fill(page);
  const caseId = 'inquiry-smoke-01';
  await page.getByLabel('First name', { exact: true }).fill(caseId);
  const observed = await observeTrialContact(
    page,
    { web: new URL(page.url()).origin, api: apiOrigin() },
    caseId,
    'local-candidate',
    () => page.getByRole('button', { name: 'Send inquiry' }).click(),
  );
  expect(observed.source).toBe('contact-form');
  expect(observed.caseId).toBe(caseId);
  expect(observed.requestId).toMatch(/^[a-f0-9-]{36}$/);
  await expect(page.getByRole('status')).toContainText('accepted for delivery');
  expect(await sentCount(request)).toBe(1);
  await expect(page.getByRole('button', { name: 'Send inquiry' })).toBeDisabled();
});
test('matches ten Contact form submissions to ten controlled mailbox arrivals', async ({
  page,
  request,
}) => {
  test.slow();
  const requestIds = new Set<string>();
  for (let i = 0; i < 10; i++) {
    // The isolated application clock advances past its network cap after five cases.
    if (i === 5) await control(request, { now: '2026-11-13T12:11:00.000Z' });
    await fill(page);
    const caseId = 'trial-form-' + (i + 1);
    await page.getByLabel('First name', { exact: true }).fill(caseId);
    const observed = await observeTrialContact(
      page,
      { web: new URL(page.url()).origin, api: apiOrigin() },
      caseId,
      'controlled-candidate',
      () => page.getByRole('button', { name: 'Send inquiry' }).click(),
    );
    requestIds.add(observed.requestId);
    const mailbox = await request.get(apiOrigin() + '/__test/messages', {
      headers: { 'X-Synthetic-Test': 'local-only' },
    });
    const { messages, arrivals } = (await mailbox.json()) as {
      messages: string[];
      arrivals: string[];
    };
    expect(messages.length).toBe(i + 1);
    const mime = Buffer.from(JSON.parse(messages[i]!).raw, 'base64url').toString('utf8');
    const [headers, encoded] = mime.split('\r\n\r\n');
    const lines = Buffer.from(encoded!, 'base64').toString('utf8').trimEnd().split(/\r?\n/);
    expect(headers!.includes('From: owner@example.invalid')).toBe(true);
    expect(headers!.includes('To: inquiries@example.invalid')).toBe(true);
    expect(headers!.includes('Reply-To: avery@example.invalid')).toBe(true);
    expect(lines).toEqual([
      'First name: ' + caseId,
      'Last name: Example',
      'Email: avery@example.invalid',
      'Preferred contact: email',
      'Session type: Family',
      'Message: A synthetic family inquiry.',
    ]);
    const elapsed = Date.parse(arrivals[i]!) - Date.parse(observed.startedAt);
    expect(elapsed).toBeGreaterThanOrEqual(0);
    expect(elapsed).toBeLessThanOrEqual(300000);
  }
  expect(requestIds.size).toBe(10);
});

test.describe('inquiry field limits', () => {
  test('submits complete values at the trimmed limits', async ({ page, request }) => {
    await fill(page);
    const fields = [
      { label: 'First name', key: 'firstName', value: 'A'.repeat(79) + 'y' },
      { label: 'Last name', key: 'lastName', value: 'B'.repeat(79) + 'z' },
      {
        label: 'Email address',
        key: 'email',
        value: `${'a'.repeat(64)}@${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(53)}.invalid`,
      },
      { label: 'Phone number', key: 'phone', value: '1'.repeat(19) + '2' },
      { label: 'Postal code', key: 'postalCode', value: '1'.repeat(11) + '2' },
      { label: 'Special requests', key: 'specialRequests', value: 'a'.repeat(1999) + 'b' },
      { label: 'Message', key: 'message', value: 'c'.repeat(1999) + 'd' },
    ];
    for (const { label, value } of fields) {
      await page.getByLabel(label, { exact: true }).fill(`  ${value}  `);
    }
    const submission = page.waitForRequest(
      (req) => req.method() === 'POST' && new URL(req.url()).pathname === '/inquiries',
    );
    await page.getByRole('button', { name: 'Send inquiry' }).click();
    const body = (await submission).postDataJSON();
    await expect(page.getByRole('status')).toContainText('accepted for delivery');
    expect(await sentCount(request)).toBe(1);
    for (const { label, key, value } of fields) {
      expect(body[key] === value, `Complete trimmed value for ${label}`).toBe(true);
    }
  });

  test('keeps overlong input for correction before dispatch', async ({ page, request }) => {
    await fill(page);
    const surname = page.getByLabel('Last name', { exact: true });
    await surname.fill('A'.repeat(81));
    await page.getByRole('button', { name: 'Send inquiry' }).click();
    await expect(surname).toHaveAttribute('aria-invalid', 'true');
    expect((await surname.inputValue()).length).toBe(81);
    expect(await sentCount(request)).toBe(0);
  });
});
test('provider response loss preserves the draft, never unlocks on a timer and requires fresh manual submission after owner verification', async ({
  page,
  request,
}) => {
  await control(request, { mode: 'lost' });
  await fill(page);
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('alert')).toContainText('may have been sent');
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
    'A synthetic family inquiry.',
  );
  await page.clock.install();
  await page.clock.fastForward(180000);
  await expect(page.getByRole('button', { name: 'Send inquiry' })).toBeDisabled();
  expect(await sentCount(request)).toBe(1);
  await page.getByLabel('Rebekah checked and asked me to send again').check();
  await page.getByRole('button', { name: 'Start a new submission' }).click();
  await expect(page.getByRole('button', { name: 'Send inquiry' })).toBeDisabled();
  await page.getByRole('button', { name: 'Complete test verification' }).click();
  await control(request, { mode: 'accepted', now: '2026-11-13T12:03:00.000Z' });
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('status')).toContainText('accepted for delivery');
  expect(await sentCount(request)).toBe(2);
});
test('browser response loss stays uncertain and receipt confirmation sends nothing else', async ({
  page,
  request,
}) => {
  await fill(page);
  await page.route(apiOrigin() + '/inquiries', async (route) => {
    await route.fetch();
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('alert')).toContainText('may have been sent');
  await page.getByRole('button', { name: 'Rebekah confirmed receipt' }).click();
  await expect(page.getByRole('status')).toContainText('Receipt confirmed');
  expect(await sentCount(request)).toBe(1);
});
test('definite rejection permits an explicit retry and required phone errors focus the summary', async ({
  page,
  request,
}) => {
  await fill(page);
  await page.getByLabel('Preferred contact method', { exact: true }).selectOption('text');
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('alert')).toBeFocused();
  await page.getByLabel('Phone number', { exact: true }).fill('5551234567');
  await control(request, { mode: 'rejected' });
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('alert')).toContainText('not sent');
  await expect(page.getByLabel('First name', { exact: true })).toHaveValue('Avery');
  await control(request, { mode: 'accepted' });
  await page.getByRole('button', { name: 'Complete test verification' }).click();
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('status')).toContainText('accepted for delivery');
});
test('all contact fields survive an in-flight send and unavailable API keeps the recovery email selectable', async ({
  page,
  request,
}) => {
  await fill(page);
  await page.getByLabel('Phone number', { exact: true }).fill('5551234567');
  await page.getByLabel('Postal code', { exact: true }).fill('10001');
  const nextWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  await page.getByLabel('Preferred day', { exact: true }).fill(nextWeek);
  await page.getByLabel('Special requests', { exact: true }).fill('Synthetic outdoor preference');
  await page.getByLabel('Session length (hours)', { exact: true }).fill('2');
  await page.getByLabel('Number of people', { exact: true }).fill('4');
  await page.getByLabel('Shoot location', { exact: true }).selectOption('Studio');
  await page
    .getByLabel('How did you hear about us?', { exact: true })
    .selectOption('Word of Mouth');
  await control(request, { providerDelay: 200 });
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('button', { name: 'Sending…' })).toBeDisabled();
  await expect(page.getByRole('status')).toContainText('accepted for delivery');
  expect(await sentCount(request)).toBe(1);
  await page.route(apiOrigin() + '/public/v1/bootstrap', (route) => route.abort());
  await page.reload();
  const email = page.getByRole('link', { name: 'hello@example.invalid', exact: true });
  await expect(email).toHaveAttribute('href', 'mailto:hello@example.invalid');
  await expect(email).toHaveText('hello@example.invalid');
  await expect(
    page.getByText('Some content could not be refreshed. Please try again.'),
  ).toBeVisible();
  expect(await sentCount(request)).toBe(1);
});
test('the previous built Contact preserves its draft and the current form requires a new selection and challenge', async ({
  page,
  request,
  context,
  stack,
}) => {
  test.setTimeout(120000);
  const restoreCurrent = await stack.servePreviousContact();
  try {
    await page.goto('/contact');
    await page.getByLabel('First name', { exact: true }).fill('Studio');
    await page.getByLabel('Last name', { exact: true }).fill('Fixture');
    await page.getByLabel('Email address').fill('legacy@example.invalid');
    await page.getByLabel('Shoot type', { exact: true }).selectOption('family');
    await page.getByLabel('Message', { exact: true }).fill('Retained studio draft');
    await page.getByRole('button', { name: 'Complete test verification' }).click();
    await page.getByRole('button', { name: 'Send inquiry' }).click();
    await expect(page.getByRole('alert')).toContainText(
      /nothing was sent.*keep this tab open.*new tab/i,
    );
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue('Retained studio draft');
    await expect(page.getByLabel('Shoot type', { exact: true })).toHaveValue('family');
    await expect(page.getByLabel('First name', { exact: true })).toHaveValue('Studio');
    await expect(page.getByLabel('Last name', { exact: true })).toHaveValue('Fixture');
    await expect(page.getByLabel('Email address')).toHaveValue('legacy@example.invalid');
  } finally {
    await restoreCurrent();
  }
  const next = await context.newPage();
  await syntheticCaptcha(next);
  await next.goto(stack.web + '/contact');
  await expect(next.getByLabel('Session type', { exact: true })).toHaveValue('');
  await expect(next.getByRole('button', { name: 'Send inquiry' })).toBeDisabled();
  expect(await sentCount(request)).toBe(0);
  await next.getByLabel('First name', { exact: true }).fill('Studio');
  await next.getByLabel('Last name', { exact: true }).fill('Fixture');
  await next.getByLabel('Email address').fill('legacy@example.invalid');
  await next.getByLabel('Session type', { exact: true }).selectOption({ label: 'Family' });
  await expect(next.getByRole('button', { name: 'Send inquiry' })).toBeDisabled();
  await next.getByRole('button', { name: 'Complete test verification' }).click();
  expect(await sentCount(request)).toBe(0);
  await next.getByRole('button', { name: 'Send inquiry' }).dblclick();
  await expect(next.getByRole('status')).toContainText('accepted for delivery');
  expect(await sentCount(request)).toBe(1);
});
for (const version of ['v1', '001'] as const)
  for (const mode of ['accepted', 'rejected', 'lost'] as const)
    test(
      version + ' pending inquiry survives a failed publication refresh with ' + mode + ' delivery',
      async ({ page, request, stack }) => {
        const legacy = version === '001';
        if (legacy) test.setTimeout(120000);
        const restore = legacy ? await stack.servePreviousContact('bounded') : undefined;
        try {
          const email = 'studio-recovery@example.invalid';
          await signInOwner(page, request);
          const configured = await page.evaluate(
            async ({ api, email }) => {
              const headers = {
                Authorization: 'Bearer ' + sessionStorage.getItem('radiant.owner'),
                'Content-Type': 'application/json',
              };
              const settings = (await (
                await fetch(api + '/admin/config', { headers })
              ).json()) as Record<string, unknown>;
              return (
                await fetch(api + '/admin/config', {
                  method: 'PUT',
                  headers,
                  body: JSON.stringify({ ...settings, publicContactEmail: email }),
                })
              ).status;
            },
            { api: apiOrigin(), email },
          );
          expect(configured).toBe(200);
          await fill(page, legacy);
          await expect(page.getByRole('link', { name: email })).toBeVisible();
          await control(request, { mode });
          let resume!: () => void,
            observe!: (status: number) => void,
            posts = 0;
          const gate = new Promise<void>((r) => (resume = r)),
            result = new Promise<number>((r) => (observe = r));
          await page.route(apiOrigin() + '/inquiries', async (route) => {
            posts++;
            const response = await route.fetch();
            observe(response.status());
            await gate;
            await route.fulfill({ response });
          });
          const feed = apiOrigin() + '/public/' + version + '/bootstrap';
          await page.getByRole('button', { name: 'Send inquiry' }).click();
          const status = mode === 'accepted' ? 202 : mode === 'rejected' ? 502 : 504;
          try {
            expect(await result).toBe(status);
            await page.route(feed, (route) => route.abort());
            const failed = page.waitForEvent('requestfailed', (r) => r.url() === feed);
            await page.evaluate(() => window.dispatchEvent(new Event('focus')));
            await failed;
            await expect(page.getByRole('button', { name: /load the form again/i })).toBeVisible({
              timeout: 2000,
            });
            await expect(page.getByRole('link', { name: email }).first()).toHaveAttribute(
              'href',
              'mailto:' + email,
            );
          } finally {
            resume();
          }
          const outcome =
            mode === 'accepted'
              ? /accepted for delivery/i
              : mode === 'rejected'
                ? /was not sent/i
                : /may have been sent/i;
          await expect(page.getByText(outcome).first()).toBeVisible();
          await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
            'A synthetic family inquiry.',
          );
          await expect(page.locator('form button[type="submit"]')).toBeDisabled();
          expect(await sentCount(request)).toBe(mode === 'rejected' ? 0 : 1);
          await page.unroute(feed);
          await page.getByRole('button', { name: /load the form again/i }).click();
          await expect(page.getByLabel('First name', { exact: true })).toHaveValue('Avery');
          await expect(page.getByText(outcome).first()).toBeVisible();
          const attempts = async () =>
            Number(
              (
                await (
                  await request.get(apiOrigin() + '/__test/messages', {
                    headers: { 'X-Synthetic-Test': 'local-only' },
                  })
                ).json()
              ).attempts,
            );
          expect(posts).toBe(1);
          expect(await attempts()).toBe(1);
          expect(await sentCount(request)).toBe(mode === 'rejected' ? 0 : 1);
          if (mode === 'lost') {
            await page.route(feed, (route) => route.abort());
            await page.evaluate(() => window.dispatchEvent(new Event('focus')));
            await expect(page.getByRole('button', { name: /load the form again/i })).toBeVisible();
            await expect(page.getByRole('link', { name: email }).first()).toHaveAttribute(
              'href',
              'mailto:' + email,
            );
            await expect(
              page.getByRole('button', { name: 'Start a new submission' }),
            ).toBeDisabled();
            await page.unroute(feed);
            await page.getByRole('button', { name: /load the form again/i }).click();
            await expect(page.getByRole('button', { name: /load the form again/i })).toHaveCount(0);
            await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
              'A synthetic family inquiry.',
            );
            await page.getByRole('button', { name: 'Rebekah confirmed receipt' }).click();
            await expect(page.getByRole('status')).toContainText('Receipt confirmed');
            expect(posts).toBe(1);
            expect(await attempts()).toBe(1);
          }
          if (mode === 'rejected') {
            await control(request, { mode: 'accepted' });
            await page.getByRole('button', { name: 'Complete test verification' }).click();
            await page.getByRole('button', { name: 'Send inquiry' }).click();
            await expect(page.getByText(/accepted for delivery/i)).toBeVisible();
            expect(posts).toBe(2);
            expect(await attempts()).toBe(2);
            expect(await sentCount(request)).toBe(1);
          }
        } finally {
          await restore?.();
        }
      },
    );
test('an offered service preselection accepts a past newborn due date and an independent timeframe', async ({
  page,
  request,
}) => {
  await page.goto('/contact?sessionTypeId=01K00000000000000000000002');
  await expect(page.getByLabel('Session type', { exact: true })).toHaveValue(
    '01K00000000000000000000002',
  );
  await page.getByLabel('Due date').fill('2026-09-08');
  await page.getByLabel('Preferred timeframe').fill('early March');
  await page.getByLabel('First name', { exact: true }).fill('Studio');
  await page.getByLabel('Last name', { exact: true }).fill('Fixture');
  await page.getByLabel('Email address').fill('studio@example.invalid');
  await page.getByRole('button', { name: 'Complete test verification' }).click();
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByText(/accepted for delivery/i)).toBeVisible();
  expect(await sentCount(request)).toBe(1);
});
for (const width of [320, 768, 1280])
  test(`public routes have no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/', '/maternity', '/newborn', '/family', '/about', '/faq', '/contact']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    }
  });
