import { expect } from '@playwright/test';
import { test } from './predecessor-browser';
import publication from '../../e2e/fixtures/recovered-publication.json' with { type: 'json' };
import { syntheticCaptcha } from '../../e2e/providers';

test('packaged Home and all services expire withdrawn portraits through a delayed bounded read', async ({
  packaged,
  context,
  page,
}) => {
  const { DB, MEDIA, feed, reads, web: WEB_ORIGIN } = packaged;
  const photo = publication.photos.withdrawn;
  const portraits = ['family', 'newborn', 'maternity'].map((service, index) => ({
    service,
    id: String(index + 1).padStart(26, '0'),
    alt: 'Synthetic ' + service,
  }));
  for (const [index, { id, service, alt }] of portraits.entries()) {
    await DB.prepare(
      'INSERT INTO gallery_images (id,tag,alt_text,sort_order,width,height,original_width,original_height,original_mime,original_bytes) VALUES (?,?,?,?,3,3,3,3,?,?)',
    )
      .bind(id, service, alt, index, 'image/webp', Buffer.from(photo.webp.full, 'base64').length)
      .run();
    for (const [variant, bytes] of Object.entries(photo.webp))
      await MEDIA.put('images/' + id + '/' + variant + '.webp', Buffer.from(bytes, 'base64'), {
        httpMetadata: { contentType: 'image/webp' },
      });
  }
  const site = await packaged.publication();
  expect(site.archived).toMatchObject({ gallery: [] });
  expect(site.bounded).toMatchObject({ gallery: portraits.map(({ id }) => ({ id })) });
  const held = new Set<string>();
  let release!: () => void;
  const barrier = new Promise<void>((resolve) => (release = resolve));
  let delay = false;
  await page.clock.install();
  packaged.beforeReply = async (req) => {
    if (delay && req.url() === feed) {
      held.add(new URL(req.frame().url()).pathname);
      await barrier;
    }
  };
  const tabs = [{ tab: page, path: '/', alt: portraits[0]!.alt }];
  for (const { service, alt } of portraits)
    tabs.push({ tab: await context.newPage(), path: '/' + service, alt });
  for (const { tab, path, alt } of tabs) {
    const response = await tab.goto(WEB_ORIGIN + path);
    expect(response?.status()).toBe(200);
    const portrait = tab.getByAltText(alt);
    await expect(portrait).toBeVisible();
    await expect
      .poll(() => portrait.evaluate((image) => (image as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  }
  const focus = (tab: typeof page) => tab.evaluate(() => window.dispatchEvent(new Event('focus')));
  // Hold real responses from the archived Worker after reading their bodies.
  // Releasing them after expiry must never restore the old publication.
  delay = true;
  try {
    for (const { tab } of tabs) await focus(tab);
    await expect.poll(() => held.size).toBe(tabs.length);
    await DB.batch(
      portraits.map(({ id }) => DB.prepare('DELETE FROM gallery_images WHERE id=?').bind(id)),
    );
    for (const { tab } of tabs)
      await tab.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    await page.clock.fastForward(60001);
    for (const { tab, alt } of tabs) {
      await tab.evaluate(() => {
        Reflect.deleteProperty(document, 'hidden');
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(tab.getByAltText(alt)).toHaveCount(0);
    }
  } finally {
    delay = false;
    release();
  }
  for (const { tab, alt } of tabs) {
    const refreshed = tab.waitForResponse(feed);
    await focus(tab);
    expect((await refreshed).status()).toBe(200);
    await expect(tab.getByAltText(alt)).toHaveCount(0);
    await expect(tab.locator('.gallery-empty')).toBeVisible();
  }
  expect([...reads]).toEqual([feed]);
});

for (const [mode, status, outcome] of [
  ['accepted', 202, /accepted for delivery/i],
  ['rejected', 502, /was not sent/i],
  ['uncertain', 504, /may have been sent/i],
] as const)
  test(
    'packaged Contact retains the pending inquiry through a failed refresh · ' + mode,
    async ({ page, packaged }) => {
      const { mail, feed, web } = packaged;
      mail.mode = mode;
      await syntheticCaptcha(page);
      await page.goto(web + '/contact');
      const email = page.getByRole('link', { name: 'hello@example.invalid' }).first();
      await expect(email).toHaveAttribute('href', 'mailto:hello@example.invalid');
      await page.getByLabel('First name', { exact: true }).fill('Avery');
      await page.getByLabel('Last name', { exact: true }).fill('Example');
      await page.getByLabel('Email address', { exact: true }).fill('avery@example.invalid');
      await page.getByLabel('Shoot type', { exact: true }).selectOption('family');
      const message = page.getByLabel('Message', { exact: true });
      const draft = 'A synthetic family inquiry.';
      await message.fill(draft);
      const verify = page.getByRole('button', { name: 'Complete test verification' });
      const submit = page.getByRole('button', { name: 'Send inquiry' });
      await verify.click();

      const replies: number[] = [];
      let release!: () => void;
      const barrier = new Promise<void>((resolve) => (release = resolve));
      packaged.beforeReply = async (request, code) => {
        if (request.method() === 'POST') {
          replies.push(code);
          await barrier;
        }
      };
      const reload = page.getByRole('button', { name: 'Load the form again' });
      try {
        await submit.dblclick();
        await expect.poll(() => replies.length).toBe(1);
        expect(replies).toEqual([status]);
        expect(mail.attempts).toBe(1);
        await page.route(feed, (route) => route.abort());
        const failed = page.waitForEvent('requestfailed', (req) => req.url() === feed);
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await failed;
        await expect(reload).toBeVisible();
        await expect(email).toHaveAttribute('href', 'mailto:hello@example.invalid');
        await expect(page.getByRole('button', { name: 'Sending…' })).toBeDisabled();
      } finally {
        release();
      }
      const result = page.getByText(outcome).first();
      await expect(result).toBeVisible();
      await expect(message).toHaveValue(draft);
      await expect(submit).toBeDisabled();
      await page.unroute(feed);
      await reload.click();
      await expect(reload).toHaveCount(0);
      await expect(result).toBeVisible();
      await expect(message).toHaveValue(draft);
      await expect(page.getByLabel('First name', { exact: true })).toHaveValue('Avery');
      await expect(submit).toBeDisabled();
      expect(replies).toEqual([status]);
      expect(mail.attempts).toBe(1);
      expect(mail.delivered).toBe(mode === 'rejected' ? 0 : 1);
      if (mode === 'rejected') {
        mail.mode = 'accepted';
        await verify.click();
        await submit.click();
        await expect(page.getByText(/accepted for delivery/i)).toBeVisible();
        expect(replies).toEqual([502, 202]);
        expect(mail.attempts).toBe(2);
        expect(mail.delivered).toBe(1);
      }
      if (mode === 'uncertain') {
        await expect(page.getByRole('button', { name: 'Start a new submission' })).toBeDisabled();
        await page.getByRole('button', { name: 'Rebekah confirmed receipt' }).click();
        await expect(page.getByRole('heading', { name: 'Receipt confirmed' })).toBeVisible();
        expect(replies).toEqual([504]);
        expect(mail.attempts).toBe(1);
      }
      expect([...packaged.reads]).toEqual([feed]);
    },
  );
