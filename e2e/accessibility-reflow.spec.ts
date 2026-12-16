import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { control } from './providers';
import { performanceSessionCode, preparePerformance } from './performance-helpers';

async function checkPage(page: Page, stage: string) {
  const layout = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      moving: document.getAnimations().some((animation) => animation.playState === 'running'),
    };
  });
  expect.soft(layout, stage).toEqual({ overflow: 0, reduced: true, moving: false });
  // Keep private markup, URLs and user-entered text out of diagnostic output.
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect
    .soft(
      violations.map(({ id }) => id),
      stage,
    )
    .toEqual([]);
}

for (const width of [320, 768, 1280]) {
  test(`Portfolio, owner sharing and private verification reflow at ${width}px with reduced motion`, async ({
    page,
    request,
  }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const fixture = await preparePerformance(request);
    await control(request, { sharingEnabled: true, providerDelay: 0 });
    await page.goto('/portfolio');
    const photos = page.getByRole('img', { name: /^Synthetic (portrait|landscape) texture / });
    await expect(photos).toHaveCount(60);
    const filters = page.getByRole('navigation', { name: 'Portfolio categories' });
    const family = filters.getByRole('link', { name: 'Family' });
    await family.press('Enter');
    await expect(family).toHaveAttribute('aria-current', 'page');
    await expect(photos).toHaveCount(20);
    await checkPage(page, 'Filtered Portfolio');

    await page.evaluate(
      (token) => sessionStorage.setItem('radiant.owner', token),
      fixture.ownerToken,
    );
    await page.goto('/admin/clients/' + fixture.clientId);
    const panel = page.getByRole('region', { name: 'Session sharing' });
    // Long email addresses and unbroken booking references are valid user input.
    const reference = 'Studio' + 'W'.repeat(100);
    await panel.getByLabel('Session message for client').fill('Session reference\n' + reference);
    await panel.getByLabel('Use a separate verification address').check();
    await panel
      .getByLabel('Verification email')
      .fill('synthetic' + 'w'.repeat(48) + '@example.invalid');
    await panel.getByRole('button', { name: 'Save session details' }).click();
    await expect(panel.getByRole('status')).toHaveText('Session details saved.');
    await checkPage(page, 'Saved verification address');
    await page.evaluate(() => sessionStorage.removeItem('radiant.owner'));

    const proof = await performanceSessionCode(request, fixture.ownerToken, fixture.clientId);
    await page.evaluate((token) => location.assign('/s/' + token), proof.token);
    const field = page.getByRole('textbox', { name: 'Verification code' });
    await expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Request email code' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport();
    await field.fill('incorrect');
    await field.press('Enter');
    await expect(page.getByRole('status')).not.toBeEmpty();
    await checkPage(page, 'Verification error');
    await field.fill(proof.code);
    await field.press('Enter');
    await expect(page.getByText(reference)).toBeVisible();
    await checkPage(page, 'Verified session message');
  });
}
