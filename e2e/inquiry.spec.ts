import { test, expect } from './fixtures';
import { syntheticCaptcha, control, sentCount } from './providers';
import type { Page } from '@playwright/test';
test.use({ screenshot: 'off' });
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus || page.isClosed()) return;
  const form = page.getByRole('form', { name: 'Photography inquiry' });
  await info.attach('Failure screenshot', {
    body: await page.screenshot({ mask: [form.locator('input, textarea, select')] }),
    contentType: 'image/png',
  });
});
async function fill(page: Page) {
  await syntheticCaptcha(page);
  await page.goto('/contact');
  await page.getByLabel('First name', { exact: true }).fill('Avery');
  await page.getByLabel('Last name', { exact: true }).fill('Example');
  await page.getByLabel('Email address', { exact: true }).fill('avery@example.invalid');
  await page.getByLabel('Shoot type', { exact: true }).selectOption('family');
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
  await page.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(page.getByRole('status')).toContainText('accepted for delivery');
  expect(await sentCount(request)).toBe(1);
  await expect(page.getByRole('button', { name: 'Send inquiry' })).toBeDisabled();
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
  await page.route('http://127.0.0.1:8787/inquiries', async (route) => {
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
  await page.getByLabel('Preferred day', { exact: true }).fill('2026-12-01');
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
  await page.route('http://127.0.0.1:8787/public/bootstrap', (route) => route.abort());
  await page.reload();
  const email = page.getByRole('link', { name: 'hello@example.invalid', exact: true });
  await expect(email).toHaveAttribute('href', 'mailto:hello@example.invalid');
  await expect(email).toHaveText('hello@example.invalid');
  await expect(
    page.getByText('Some content could not be refreshed. Please try again.'),
  ).toBeVisible();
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
