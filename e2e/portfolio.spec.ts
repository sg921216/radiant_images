import { test, expect } from './fixtures';
import type { Page } from '@playwright/test';
import { apiOrigin, publishDiscovery as change, syntheticCaptcha } from './providers';
import { discoveryTypes, discoveryDescription, discoveryQuote } from './discovery-data';
async function holdRefresh(page: Page) {
  await expect(page.locator('button[aria-controls="main-navigation"]')).toBeEnabled();
  let hold!: () => void, seen!: () => void;
  const pending = new Promise<void>((r) => (hold = r)),
    started = new Promise<void>((r) => (seen = r));
  const feed = apiOrigin() + '/public/v1/bootstrap';
  let first = true;
  await page.route(feed, async (route) => {
    if (!first) return route.abort();
    first = false;
    const reply = await route.fetch();
    seen();
    await pending;
    await route.fulfill({ response: reply }).catch(() => {});
  });
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await started;
  return { feed, release: hold };
}

const featured = (name: string) => [name + ' featured fixture', name + ' control fixture'];
const gallery = (page: Page) => page.locator('.gallery img');
for (const javaScriptEnabled of [false, true])
  test(
    'published category URLs, empty results and inquiry actions with scripts ' +
      (javaScriptEnabled ? 'enabled' : 'disabled'),
    async ({ browser, stack, request }) => {
      await change(request, 'seed');
      const context = await browser.newContext({ javaScriptEnabled, baseURL: stack.web });
      try {
        const page = await context.newPage();
        if (javaScriptEnabled) await syntheticCaptcha(page);
        const all = ['General', 'Maternity', 'Newborn', 'Family', 'School', 'Events'].flatMap(
          featured,
        );
        for (const [category, photos] of [
          [discoveryTypes.school, featured('School')],
          [discoveryTypes.events, featured('Events')],
          [discoveryTypes.empty, []],
          [discoveryTypes.withdrawn, all],
          ['unknown', all],
        ] as const) {
          await page.goto('/portfolio?category=' + category);
          await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
            'href',
            stack.web + '/portfolio',
          );
          await expect(page.locator('meta[name=description]')).toHaveAttribute(
            'content',
            discoveryDescription,
          );
          await expect(gallery(page)).toHaveCount(photos.length);
          expect(
            await gallery(page).evaluateAll((nodes) => nodes.map((n) => n.getAttribute('alt'))),
          ).toEqual([...photos]);
          const selected =
            category === discoveryTypes.school
              ? 'School'
              : category === discoveryTypes.events
                ? 'Events'
                : category === discoveryTypes.empty
                  ? 'Empty'
                  : 'All';
          await expect(
            page.getByRole('link', { name: selected, exact: true }).first(),
          ).toHaveAttribute('aria-current', /page|true/);
          if (category === discoveryTypes.school) {
            const link = page.getByRole('link', { name: /book|inquir/i }).first();
            await expect(link).toHaveAttribute('href', '/contact?sessionTypeId=' + category);
            await link.click();
            await expect(page.getByLabel('Session type', { exact: true })).toHaveValue(category);
            if (!javaScriptEnabled)
              await expect(page.getByLabel('First name', { exact: true })).toBeDisabled();
          }
          if (category === discoveryTypes.events)
            await expect(
              page.getByRole('main').getByRole('link', { name: /book|inquir/i }),
            ).toHaveCount(0);
          if (category === discoveryTypes.empty) {
            await page.getByRole('link', { name: 'All', exact: true }).first().click();
            await expect(gallery(page)).toHaveCount(all.length);
          }
        }
      } finally {
        await context.close();
      }
    },
  );
for (const path of ['/', '/maternity', '/newborn', '/family', '/former-hero']) {
  for (const suspended of [false, true])
    test(
      'an open ' +
        path +
        ' clears its withdrawn photograph after ' +
        (suspended ? 'background expiry' : 'a stalled refresh'),
      async ({ page, request }) => {
        await change(request, 'seed');
        if (path === '/former-hero') await change(request, 'hero');
        const name =
          path === '/' || path === '/former-hero'
            ? 'General'
            : path.slice(1, 2).toUpperCase() + path.slice(2);
        await page.clock.install();
        await page.goto(path === '/former-hero' ? '/' : path);
        const [photo, control] = featured(name);
        await expect(page.getByRole('img', { name: photo!, exact: true })).toBeVisible();
        await expect(page.getByRole('img', { name: control!, exact: true })).toBeVisible();
        if (path === '/former-hero') {
          await expect(page.locator('.home-intro img')).toHaveAttribute('alt', photo!);
          await change(request, 'clear-hero');
        }
        const { feed, release } = await holdRefresh(page);
        try {
          const beforeCommit = await page.evaluate(() => Date.now());
          await change(request, 'withdraw', name.toLowerCase());
          if (suspended) {
            await page.evaluate(() =>
              window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
            );
            // A suspended tab does not run timers until the browser restores it.
            await page.clock.setSystemTime(new Date(beforeCommit + 41000));
            await page.evaluate(() =>
              window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
            );
          } else await page.clock.fastForward(41000);
          await expect(page.getByRole('img', { name: photo!, exact: true })).toHaveCount(0);
          const elapsed = (await page.evaluate(() => Date.now())) - beforeCommit;
          expect(elapsed).toBeLessThanOrEqual(60000);
          test
            .info()
            .annotations.push({ type: 'withdrawal upper bound', description: elapsed + ' ms' });
        } finally {
          release();
        }
        await page.clock.fastForward(1000);
        await expect(page.getByRole('img', { name: photo!, exact: true })).toHaveCount(0);
        await page.evaluate(() =>
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
        );
        await expect(page.getByRole('img', { name: photo!, exact: true })).toHaveCount(0);
        await page.unroute(feed);
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect(page.getByRole('img', { name: control!, exact: true })).toBeVisible();
        await expect(page.getByRole('img', { name: photo!, exact: true })).toHaveCount(0);
      },
    );
}
test('a warm edit changes the script-free publication and the original open Home', async ({
  page,
  request,
}) => {
  await change(request, 'seed');
  await page.goto('/');
  await expect(page.getByText(discoveryQuote)).toBeVisible();
  const before = await request.get('/');
  expect(await before.text()).toContain(discoveryQuote);
  await change(request, 'edit');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.getByText(discoveryQuote)).toHaveCount(0);
  await expect(page.getByText('A newly published introduction.')).toBeVisible();
  const raw = await request.get('/');
  const body = await raw.text();
  expect(body.includes(discoveryQuote)).toBe(false);
  expect(body.includes('A newly published introduction.')).toBe(true);
});

test('an open Portfolio updates its description and business data on the next scheduled refresh', async ({
  page,
  request,
}) => {
  await change(request, 'seed');
  await page.clock.install();
  await page.goto('/portfolio?category=' + discoveryTypes.school);
  await expect(page.locator('button[aria-controls="main-navigation"]')).toBeEnabled();
  const meta = page.locator('meta[name=description]');
  const business = page.locator('script[type="application/ld+json"]');
  await expect(meta).toHaveAttribute('content', discoveryDescription);
  expect(JSON.parse((await business.textContent())!).sameAs).toEqual([
    'https://social.example.invalid/studio',
  ]);
  const violations: string[] = [];
  page.on('console', (message) => {
    if (/content security policy|securitypolicyviolation/i.test(message.text()))
      violations.push(message.text());
  });
  const beforeCommit = await page.evaluate(() => Date.now());
  await change(request, 'edit');
  await page.clock.fastForward(25_000);
  await expect(meta).toHaveAttribute('content', /newly published/);
  await expect(business).toHaveCount(1);
  expect(JSON.parse((await business.textContent())!).sameAs).toBeUndefined();
  await expect(page.getByRole('link', { name: 'Studio profile' })).toHaveCount(0);
  const raw = await request.get('/portfolio/index.html?category=' + discoveryTypes.school);
  expect(raw.status()).toBe(200);
  expect(await raw.text()).toContain(await meta.getAttribute('content'));
  expect((await page.evaluate(() => Date.now())) - beforeCommit).toBeLessThanOrEqual(60_000);
  expect(violations).toEqual([]);
});

test('independent Home, Portfolio and Contact windows expire a withdrawn publication and preserve the inquiry draft', async ({
  browser,
  request,
  stack,
}) => {
  await change(request, 'seed');
  const contexts = await Promise.all(
    [0, 1, 2].map(() => browser.newContext({ baseURL: stack.web })),
  );
  try {
    const [home, portfolio, contact] = (await Promise.all(
      contexts.map(async (context) => {
        const page = await context.newPage();
        await page.clock.install();
        return page;
      }),
    )) as [Page, Page, Page];
    await syntheticCaptcha(contact);
    await Promise.all([home.goto('/'), portfolio.goto('/portfolio'), contact.goto('/contact')]);
    const quote = home.getByText(discoveryQuote),
      photo = portfolio.getByRole('img', { name: 'General featured fixture' });
    await expect(quote).toBeVisible();
    await expect(photo).toBeVisible();
    await contact.bringToFront();
    const firstName = contact.getByLabel('First name', { exact: true });
    await firstName.fill('Studio');
    await expect(firstName).toHaveValue('Studio');
    const holds = await Promise.all([home, portfolio, contact].map(holdRefresh));
    try {
      await change(request, 'edit');
      await home.clock.fastForward(40000);
      await expect(quote).toHaveCount(0);
      await change(request, 'withdraw', 'general');
      await portfolio.clock.fastForward(40000);
      await expect(photo).toHaveCount(0);
      await contact.clock.fastForward(40000);
      await expect(contact.getByRole('button', { name: /load the form again/i })).toBeVisible();
      await expect(firstName).toBeHidden();
      await expect(firstName).toHaveValue('Studio');
    } finally {
      holds.forEach((hold) => hold.release());
    }
    for (const page of [home, portfolio, contact]) {
      await page.evaluate(() =>
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
      );
    }
    await expect(quote).toHaveCount(0);
    await expect(photo).toHaveCount(0);
    for (const page of [home, portfolio, contact]) {
      await page.unroute(apiOrigin() + '/public/v1/bootstrap');
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    }
    await expect(home.getByText('A newly published introduction.')).toBeVisible();
    await expect(portfolio.getByRole('img', { name: 'General control fixture' })).toBeVisible();
    await expect(photo).toHaveCount(0);
    await expect(quote).toHaveCount(0);
    await expect(firstName).toBeVisible();
    await expect(firstName).toHaveValue('Studio');
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
