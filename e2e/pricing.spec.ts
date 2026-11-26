import { test, expect } from './fixtures';
import { signInOwner, syntheticCaptcha, apiOrigin } from './providers';
import { readFile, writeFile } from 'node:fs/promises';
import type { PricingRevision } from '../packages/shared/src';

test.describe('cross-origin owner edits', () => {
  const ownerStorageKey = 'radiant.owner';
  test('owner browser can read an edit tag served by the separate API origin', async ({
    page,
    request,
  }) => {
    await signInOwner(page, request);
    const pricingRead = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/admin/pricing' && r.request().method() === 'GET',
    );
    await page.getByRole('link', { name: 'Pricing', exact: true }).click();
    const probe = new URL('/admin/fixture-edit-tag', (await pricingRead).url());
    expect(probe.origin).not.toBe(new URL(page.url()).origin);
    const observed = page.waitForResponse(
      (r) => r.url() === probe.href && r.request().method() === 'GET',
    );
    const readable = await page.evaluate(
      async ({ url, key }) => {
        const result = await fetch(url, {
          headers: { Authorization: 'Bearer ' + sessionStorage.getItem(key) },
        });
        return result.headers.get('ETag');
      },
      { url: probe.href, key: ownerStorageKey },
    );
    const wire = await observed;
    expect(wire.status()).toBe(200);
    const served = await wire.headerValue('etag');
    expect(served).toMatch(/^"[0-9a-f]{32}"$/);
    expect(readable).toBe(served);
  });

  test('owner browser publishes a price with its reviewed tag and refuses a stale second save', async ({
    page,
    request,
  }) => {
    await signInOwner(page, request);
    const firstRead = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/admin/pricing' && r.request().method() === 'GET',
    );
    await page.getByRole('link', { name: 'Pricing', exact: true }).click();
    const url = (await firstRead).url();
    expect(new URL(url).origin).not.toBe(new URL(page.url()).origin);
    const readTag = await page.evaluate(
      async ({ url, key }) => {
        const response = await fetch(url, {
          headers: { Authorization: 'Bearer ' + sessionStorage.getItem(key) },
          cache: 'no-store',
        });
        return response.headers.get('ETag');
      },
      { url, key: ownerStorageKey },
    );
    expect(readTag ?? '').toMatch(/^"[0-9a-f]{32}"$/);
    const family = page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'Family', exact: true }) });
    await family.getByLabel('Price (USD)', { exact: true }).fill('312.50');
    const savedResponse = page.waitForResponse(
      (r) => r.url() === url && r.request().method() === 'PUT',
    );
    await page.getByRole('button', { name: 'Publish pricing' }).click();
    const saved = await savedResponse;
    expect(saved.status()).toBe(200);
    expect(await saved.request().headerValue('if-match')).toBe(readTag);
    const winner = (await saved.json()) as PricingRevision;
    expect(winner.packages.find((p) => p.shootType === 'family')?.priceCents).toBe(31250);
    const stale = await page.evaluate(
      async ({ url, key, tag, packages }) => {
        const headers = { Authorization: 'Bearer ' + sessionStorage.getItem(key) };
        const response = await fetch(url, {
          method: 'PUT',
          headers: { ...headers, 'Content-Type': 'application/json', 'If-Match': tag },
          body: JSON.stringify({
            packages: packages.map((p) => ({ ...p, priceCents: p.priceCents + 100 })),
          }),
        });
        const current = await fetch(url, { headers, cache: 'no-store' });
        return {
          status: response.status,
          publication: await current.json(),
          currentTag: current.headers.get('ETag'),
        };
      },
      { url, key: ownerStorageKey, tag: readTag!, packages: winner.packages },
    );
    expect(stale.status).toBe(412);
    expect(stale.publication).toEqual(winner);
    expect(stale.currentTag).toMatch(/^"[0-9a-f]{32}"$/);
    expect(stale.currentTag).not.toBe(readTag);
  });
});

test('each service pricing section is one Home link away and its CTA opens Contact', async ({
  page,
}) => {
  for (const type of ['Maternity', 'Newborn', 'Family']) {
    await page.goto('/');
    const toggle = page.getByRole('button', { name: /menu/i });
    if (await toggle.isVisible()) await toggle.click();
    await page.getByRole('navigation').getByRole('link', { name: type, exact: true }).click();
    const pricing = page.getByRole('region', { name: `${type} pricing` });
    await expect(pricing.getByText('$250.00')).toBeVisible();
    await pricing.getByRole('link', { name: 'Book Now' }).click();
    await expect(page).toHaveURL(/\/contact$/);
  }
});
test('@smoke service, print and PDF use a complete published pricing revision', async ({
  page,
}, testInfo) => {
  await page.goto('/family');
  const pricing = page.getByRole('region', { name: 'Family pricing' });
  await expect(pricing.getByText('$250.00')).toBeVisible();
  await expect(pricing.getByRole('link', { name: 'Book Now' })).toHaveAttribute('href', '/contact');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download all pricing (PDF)' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('radiant-images-pricing-01K00000000000000000000001.pdf');
  const path = await file.path();
  expect(path).not.toBeNull();
  await file.saveAs(testInfo.outputPath('pricing.pdf'));
  await page.emulateMedia({ media: 'print' });
  const schedule = page.locator('.print-schedule');
  await expect(schedule).toBeVisible();
  for (const type of ['Maternity', 'Newborn', 'Family'])
    await expect(
      schedule.getByRole('heading', { name: `${type} pricing`, includeHidden: true }),
    ).toBeVisible();
  await expect(page.getByRole('banner', { includeHidden: true })).not.toBeVisible();
  if (testInfo.project.name === 'chromium-desktop')
    await page.pdf({ path: testInfo.outputPath('pricing-print.pdf'), format: 'A4' });
});
test('an ID-free owner publication has the same revision in the service page, print and PDF', async ({
  page,
  request,
  context,
}, info) => {
  await signInOwner(page, request);
  const reading = page.waitForResponse(
    (reply) =>
      new URL(reply.url()).pathname === '/admin/pricing' && reply.request().method() === 'GET',
  );
  await page.getByRole('link', { name: 'Pricing', exact: true }).click();
  const url = (await reading).url();
  const result = await page.evaluate(async (endpoint) => {
    const headers = { Authorization: 'Bearer ' + sessionStorage.getItem('radiant.owner') };
    const reviewed = await fetch(endpoint, { headers, cache: 'no-store' });
    const tag = reviewed.headers.get('etag');
    if (!tag) return { status: reviewed.status, hasTag: false, publication: null };
    const prices = (await reviewed.json()) as PricingRevision;
    const packages = prices.packages.map(({ id: _id, ...fields }) => ({
      ...fields,
      priceCents: 26450,
      name: 'New ' + fields.shootType + ' collection',
    }));
    const saved = await fetch(endpoint, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json', 'If-Match': tag },
      body: JSON.stringify({ packages }),
    });
    return {
      status: saved.status,
      hasTag: true,
      publication: saved.ok ? ((await saved.json()) as PricingRevision) : null,
    };
  }, url);
  expect(result.hasTag).toBe(true);
  expect(result.status).toBe(200);
  const published = result.publication!;
  expect(published.packages.every((p) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(p.id))).toBe(true);
  expect(new Set(published.packages.map((p) => p.id)).size).toBe(published.packages.length);
  const visitor = await context.newPage();
  await visitor.goto('/family');
  const pricing = visitor.getByRole('region', { name: 'Family pricing' });
  await expect(pricing.getByText('New family collection', { exact: true })).toBeVisible();
  await expect(pricing.getByText('$264.50', { exact: true })).toBeVisible();
  const readback = await request.get(new URL('/pricing', url).href);
  expect(await readback.json()).toEqual(published);
  const downloading = visitor.waitForEvent('download');
  await visitor.getByRole('button', { name: 'Download all pricing (PDF)' }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe(`radiant-images-pricing-${published.revisionId}.pdf`);
  const savedPath = info.outputPath('pricing-id-free.pdf');
  await file.saveAs(savedPath);
  expect(
    (await readFile(savedPath)).includes(Buffer.from('Pricing revision ' + published.revisionId)),
  ).toBe(true);
  await visitor.emulateMedia({ media: 'print' });
  const schedule = visitor.locator('.print-schedule');
  await expect(schedule.locator('.revision')).toHaveCount(3);
  for (const footer of await schedule.locator('.revision').all())
    await expect(footer).toContainText(published.revisionId);
  await expect(schedule.getByText('$264.50', { exact: true })).toHaveCount(3);
});
test('a PDF module outage leaves complete web pricing and print controls usable', async ({
  page,
}) => {
  await page.route('**/assets/PricingPdf-*.js', (route) => route.abort('failed'));
  await page.goto('/newborn');
  await page.getByRole('button', { name: 'Download all pricing (PDF)' }).click();
  await expect(page.getByRole('alert')).toContainText('could not be created');
  await expect(page.getByRole('button', { name: 'Print all pricing' })).toBeEnabled();
  await expect(
    page.getByRole('region', { name: 'Newborn pricing' }).getByText('$250.00'),
  ).toBeVisible();
});
test('owner publication reaches an already-open service page within the freshness budget', async ({
  page,
  request,
  context,
}, testInfo) => {
  test.setTimeout(70000);
  const publicPage = await context.newPage();
  await syntheticCaptcha(publicPage);
  await publicPage.goto('/family');
  const pricing = publicPage.getByRole('region', { name: 'Family pricing' });
  await expect(pricing.getByText('$250.00')).toBeVisible();
  await signInOwner(page, request);
  await page.getByRole('link', { name: 'Pricing', exact: true }).click();
  const family = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Family', exact: true }) });
  await family.getByLabel('Price (USD)', { exact: true }).fill('350.50');
  const name = 'The hillside family portrait collection with keepsake prints';
  const packageName = family.getByLabel('Family package 1 name');
  await packageName.fill(`  ${name}  `);
  const start = Date.now();
  await page.getByRole('button', { name: 'Publish pricing' }).click();
  await expect(page.getByRole('status')).toContainText('Pricing published');
  await expect(packageName).toHaveValue(name);
  await expect(pricing.getByText('$350.50')).toBeVisible({ timeout: 60000 });
  await expect(pricing.getByText(name, { exact: true })).toBeVisible();
  expect(Date.now() - start).toBeLessThan(60000);
  const published = await (await request.get(apiOrigin() + '/pricing')).json();
  const download = publicPage.waitForEvent('download');
  await publicPage.getByRole('button', { name: 'Download all pricing (PDF)' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`radiant-images-pricing-${published.revisionId}.pdf`);
  await file.saveAs(testInfo.outputPath('pricing-updated.pdf'));
  await writeFile(testInfo.outputPath('pricing-revision.json'), JSON.stringify(published, null, 2));
  await publicPage.emulateMedia({ media: 'print' });
  const printed = publicPage.locator('.print-schedule');
  await expect(printed.getByText('$350.50')).toBeVisible();
  await expect(printed.getByText(name, { exact: true })).toBeVisible();
  for (const footer of await printed.locator('.revision').all())
    await expect(footer).toContainText(published.revisionId);
  if (testInfo.project.name === 'chromium-desktop')
    await publicPage.pdf({ path: testInfo.outputPath('pricing-updated-print.pdf'), format: 'A4' });
  await publicPage.close();
});
