import predecessorFixture from './fixtures/recovered-publication.json' with { type: 'json' };
import type { APIRequestContext, Page } from '@playwright/test';
import type { Category } from '../packages/shared/src';
import { expect, test } from './fixtures';
import { apiOrigin, publishDiscovery, signInOwner } from './providers';

test('a fixed category rename updates the visitor selector while its heading, route and pricing stay bound to Family', async ({
  browser,
  page,
  request,
  stack,
}) => {
  const visitor = await browser.newContext({ baseURL: stack.web, javaScriptEnabled: false });
  try {
    const publicPage = await visitor.newPage();
    await publicPage.goto('/family');
    await expect(publicPage.getByRole('heading', { name: 'Family photography' })).toBeVisible();
    const pricing = publicPage.locator('#pricing .price-card');
    await expect(pricing.first()).toBeVisible();
    const original = await pricing.allTextContents();
    await signInOwner(page, request);
    const headers = {
      Authorization:
        'Bearer ' + (await page.evaluate(() => sessionStorage.getItem('radiant.owner'))),
    };
    const url = apiOrigin() + '/admin/categories';
    const current = await request.get(url, { headers });
    expect(current.status()).toBe(200);
    const entries = (await current.json()) as Category[];
    const changed = await request.put(url, {
      headers: { ...headers, 'If-Match': current.headers().etag! },
      data: entries.map(({ serviceKey, ...row }) => ({
        ...row,
        name: serviceKey === 'family' ? 'Household portraits' : row.name,
      })),
    });
    expect(changed.status()).toBe(200);
    await publicPage.goto('/portfolio');
    const category = publicPage.getByRole('link', { name: 'Household portraits', exact: true });
    await category.click();
    await publicPage.getByRole('link', { name: /pricing/i }).click();
    await expect(publicPage).toHaveURL(stack.web + '/family#pricing');
    await expect(publicPage.getByRole('heading', { name: 'Family photography' })).toBeVisible();
    expect(await pricing.allTextContents()).toEqual(original);
  } finally {
    await visitor.close();
  }
});

async function observePublication(
  label: string,
  live: Page,
  raw: Page,
  save: () => Promise<void>,
  check: (visitor: Page) => Promise<void>,
) {
  const wallStart = Date.now(),
    liveStart = await live.evaluate(() => Date.now());
  await save();
  expect((await raw.reload())?.status()).toBe(200);
  await check(raw);
  const rawMs = Date.now() - wallStart;
  await live.clock.fastForward(25000);
  await check(live);
  const liveMs = (await live.evaluate(() => Date.now())) - liveStart;
  expect(rawMs).toBeLessThanOrEqual(60000);
  expect(liveMs).toBeLessThanOrEqual(60000);
  test.info().annotations.push({
    type: 'Publication upper bound',
    description: JSON.stringify({ editor: label, rawMs, liveMs }),
  });
}
async function publish(owner: Page, title: string, button: string) {
  const section = owner.getByRole('region', { name: title, exact: true });
  await section.getByRole('button', { name: button, exact: true }).click();
  await expect(section.getByRole('status')).toContainText('Saved');
}
test('Home and footer editors publish independently and a stale sibling draft needs review', async ({
  browser,
  page,
  request,
  stack,
}) => {
  await publishDiscovery(request, 'seed');
  const visitor = await browser.newContext({ baseURL: stack.web });
  const rawContext = await browser.newContext({ baseURL: stack.web, javaScriptEnabled: false });
  try {
    const raw = await rawContext.newPage();
    const live = await visitor.newPage();
    await live.clock.install();
    await Promise.all([live.goto('/'), raw.goto('/')]);
    await expect(live.getByText('Published studio introduction.')).toBeVisible();
    await signInOwner(page, request);
    await page.getByRole('link', { name: 'Site content', exact: true }).click({ timeout: 5000 });
    const intro = page.getByLabel('Home introduction'),
      social = page.getByLabel('Profile address').first();
    await social.fill('https://studio.example.invalid/@josé');
    const other = await page.context().newPage();
    await signInOwner(other, request);
    await other.goto('/admin/site');
    await other.getByLabel('Profile address').first().fill('https://studio.example.invalid/winner');
    await other.getByRole('button', { name: 'Save social links' }).click();
    await expect(other.getByRole('status')).toContainText('Saved');
    for (const invalid of ['', '   ']) {
      await intro.fill(invalid);
      await page.getByRole('button', { name: 'Save Home' }).click();
      await expect(page.getByRole('alert')).toContainText(
        'Enter a Home introduction before saving.',
      );
      await expect(intro).toBeFocused();
      await expect(intro).toHaveValue(invalid);
      await raw.reload();
      await expect(raw.getByText('Published studio introduction.')).toBeVisible();
    }
    await intro.fill('A new studio introduction.');
    await page.getByLabel('Hero photograph').selectOption({ label: 'General featured fixture' });
    const preview = page.getByRole('figure', { name: 'Hero preview' });
    await expect(preview.getByRole('img', { name: 'General featured fixture' })).toBeVisible();
    await expect(live.locator('.home-intro img')).not.toHaveAttribute(
      'alt',
      'General featured fixture',
    );
    await page.getByRole('textbox', { name: 'Service area' }).fill('River Valley portraits');
    await observePublication(
      'Home',
      live,
      raw,
      () => publish(page, 'Home', 'Save Home'),
      async (visitor) => {
        await expect(visitor.getByText('A new studio introduction.')).toBeVisible();
        await expect(visitor.getByText('River Valley portraits')).toBeVisible();
        await expect(visitor.locator('.home-intro img')).toHaveAttribute(
          'alt',
          'General featured fixture',
        );
      },
    );
    await expect(social).toHaveValue('https://studio.example.invalid/@josé');
    const saveSocial = page.getByRole('button', { name: 'Save social links' });
    await saveSocial.click();
    await expect(
      page.getByText('https://studio.example.invalid/winner', { exact: true }),
    ).toBeVisible();
    await expect(social).toHaveValue('https://studio.example.invalid/@josé');
    await expect(saveSocial).toBeDisabled();
    await page.getByRole('button', { name: 'Use published content' }).click();
    await social.fill('https://user@studio.example.invalid/p');
    await saveSocial.click();
    await expect(social).toHaveAttribute('aria-invalid', 'true');
    await social.fill('https://studio.example.invalid/@josé');
    await observePublication(
      'Social links',
      live,
      raw,
      () => publish(page, 'Social links', 'Save social links'),
      async (visitor) => {
        await expect(visitor.getByRole('link', { name: 'Studio profile' })).toHaveAttribute(
          'href',
          'https://studio.example.invalid/@jos%C3%A9',
        );
      },
    );
    await page.getByLabel('Hero photograph').selectOption('');
    await expect(preview.locator('img')).toHaveAttribute('src', '/stationery-480.webp');
    await expect(live.locator('.home-intro img')).toHaveAttribute(
      'alt',
      'General featured fixture',
    );
    await observePublication(
      'Clear hero',
      live,
      raw,
      () => publish(page, 'Home', 'Save Home'),
      async (visitor) => {
        await expect(visitor.locator('.home-intro img')).toHaveAttribute('alt', '');
        await expect(visitor.locator('.gallery img').first()).toHaveAttribute(
          'alt',
          'General featured fixture',
        );
      },
    );
    const desc = 'Explore the latest portrait sessions and studio offerings for families.';
    await page.getByLabel('Home description', { exact: true }).fill(desc);
    await observePublication(
      'Descriptions',
      live,
      raw,
      () => publish(page, 'Page descriptions', 'Save descriptions'),
      async (visitor) => {
        await expect(visitor.locator('meta[name=description]')).toHaveAttribute('content', desc);
      },
    );
    await rawContext.route('https://studio.example.invalid/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<h1>Studio profile fixture</h1>' }),
    );
    await raw.getByRole('link', { name: 'Studio profile' }).click();
    await expect(raw).toHaveURL('https://studio.example.invalid/@jos%C3%A9');
  } finally {
    await Promise.all([rawContext.close(), visitor.close()]);
  }
});
test('testimonial permission, fresh publication, and stale reorder after removal', async ({
  page,
  request,
  browser,
  stack,
}) => {
  await publishDiscovery(request, 'seed');
  const visitor = await browser.newContext({ baseURL: stack.web });
  const rawContext = await browser.newContext({ baseURL: stack.web, javaScriptEnabled: false });
  try {
    const raw = await rawContext.newPage();
    const live = await visitor.newPage();
    await live.clock.install();
    await Promise.all([live.goto('/'), raw.goto('/')]);
    await expect(live.getByText('Our studio fixture was carefully photographed.')).toBeVisible();
    await signInOwner(page, request);
    await page.getByRole('link', { name: 'Testimonials', exact: true }).click({ timeout: 5000 });
    await page.getByRole('button', { name: 'Add testimonial' }).click();
    await page
      .getByRole('textbox', { name: 'Quotation', exact: true })
      .last()
      .fill('Another approved quotation.');
    await page.getByLabel('Attribution', { exact: true }).last().fill('Studio visitor');
    const save = page.getByRole('button', { name: 'Save testimonials' });
    await save.click();
    await expect(page.getByRole('alert')).toContainText(/confirm/i);
    await page
      .getByRole('checkbox', { name: /permission/i })
      .last()
      .check();
    await observePublication(
      'Testimonials',
      live,
      raw,
      () => publish(page, 'Home testimonials', 'Save testimonials'),
      async (visitor) => {
        await expect(visitor.getByText('Another approved quotation.')).toBeVisible();
      },
    );
    const other = await page.context().newPage();
    await signInOwner(other, request);
    await other.goto('/admin/testimonials');
    await other.getByRole('button', { name: 'Remove testimonial 2' }).click();
    await observePublication(
      'Remove testimonial',
      live,
      raw,
      () => publish(other, 'Home testimonials', 'Save testimonials'),
      async (visitor) => {
        await expect(visitor.getByText('Another approved quotation.')).toHaveCount(0);
      },
    );
    await page.getByRole('button', { name: 'Move testimonial 2 up' }).click();
    await save.click();
    await expect(save).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Use published content' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Quotation', exact: true }).first()).toHaveValue(
      'Another approved quotation.',
    );
    await live.clock.fastForward(25000);
    await expect(live.getByText('Another approved quotation.')).toHaveCount(0);
    expect(await (await request.get('/')).text()).not.toContain('Another approved quotation.');
  } finally {
    await Promise.all([rawContext.close(), visitor.close()]);
  }
});
test('owner category controls explain a fixed rename, report field and dependency errors and allow withdrawal', async ({
  page,
  request,
  browser,
  stack,
}) => {
  await publishDiscovery(request, 'seed');
  const visitor = await browser.newContext({ baseURL: stack.web });
  const rawContext = await browser.newContext({ baseURL: stack.web, javaScriptEnabled: false });
  try {
    const raw = await rawContext.newPage();
    const live = await visitor.newPage();
    await live.clock.install();
    await Promise.all([live.goto('/portfolio'), raw.goto('/portfolio')]);
    await expect(live.getByRole('link', { name: 'School', exact: true })).toBeVisible();
    await signInOwner(page, request);
    await page.getByRole('link', { name: 'Categories', exact: true }).click({ timeout: 5000 });
    await expect(page.getByText(/heading.*address|address.*heading/i)).toBeVisible();
    const name = page.getByLabel('Category name', { exact: true }).nth(2);
    await name.fill(' General ');
    const save = page.getByRole('button', { name: 'Save categories' });
    await save.click();
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await name.fill('Household portraits');
    await page.getByRole('button', { name: 'Remove category 4' }).click();
    await save.click();
    await expect(page.getByRole('alert')).toContainText(/photos/);
    await page.getByRole('button', { name: /restore removed category/i }).click();
    await page.getByLabel('Show in Portfolio').nth(3).uncheck();
    await observePublication(
      'Categories',
      live,
      raw,
      () => publish(page, 'Portfolio and inquiry categories', 'Save categories'),
      async (visitor) => {
        await expect(visitor.getByRole('link', { name: 'School', exact: true })).toHaveCount(0);
        await expect(
          visitor.getByRole('link', { name: 'Household portraits', exact: true }),
        ).toBeVisible();
      },
    );
    await page.getByLabel('Show in Portfolio').nth(3).check();
    await observePublication(
      'Re-offer category',
      live,
      raw,
      () => publish(page, 'Portfolio and inquiry categories', 'Save categories'),
      async (visitor) => {
        await expect(visitor.getByRole('link', { name: 'School', exact: true })).toBeVisible();
      },
    );
  } finally {
    await Promise.all([rawContext.close(), visitor.close()]);
  }
});
test('independent Newborn and Family copy saves and a stale FAQ reorder preserve each reviewed publication', async ({
  page,
  request,
  browser,
  stack,
}) => {
  await signInOwner(page, request);
  const other = await page.context().newPage();
  await signInOwner(other, request);
  await Promise.all([page.goto('/admin/content'), other.goto('/admin/content')]);
  await page.getByLabel('Page', { exact: true }).selectOption('newborn');
  await other.getByLabel('Page', { exact: true }).selectOption('family');
  await using visitor = await browser.newContext({ baseURL: stack.web });
  await using rawContext = await browser.newContext({
    baseURL: stack.web,
    javaScriptEnabled: false,
  });
  const live = await visitor.newPage(),
    raw = await rawContext.newPage();
  await live.clock.install();
  for (const [owner, path, copy] of [
    [page, '/newborn', 'Newborn studio instructions.'],
    [other, '/family', 'Family studio instructions.'],
  ] as const) {
    await Promise.all([live.goto(path), raw.goto(path)]);
    await owner.getByLabel('Introduction', { exact: true }).fill(copy);
    await observePublication(
      path,
      live,
      raw,
      async () => {
        await owner.getByRole('button', { name: 'Save page' }).click();
        await expect(owner.getByRole('status')).toContainText('Saved');
      },
      async (v) => {
        await expect(v.getByText(copy, { exact: true })).toBeVisible();
      },
    );
  }
  await Promise.all([live.goto('/faq'), raw.goto('/faq')]);
  const corrected = 'Expect a planning call before your session.';
  await page.getByLabel('Answer', { exact: true }).first().fill(corrected);
  await observePublication(
    'FAQ',
    live,
    raw,
    async () => {
      await page.getByRole('button', { name: 'Save FAQ' }).click();
      await expect(page.getByRole('status')).toContainText('Saved');
    },
    async (v) => {
      const answer = v.getByText(corrected, { exact: true });
      if (
        !(await v
          .locator('.faq-list details')
          .first()
          .evaluate((node) => node.hasAttribute('open')))
      )
        await v.locator('.faq-list summary').first().click();
      await expect(answer).toBeVisible();
    },
  );
  await other.getByRole('button', { name: 'Move question 2 up' }).click();
  await other.getByRole('button', { name: 'Save FAQ' }).click();
  await expect(other.getByRole('region', { name: 'Review published content' })).toContainText(
    corrected,
  );
  await expect(other.getByRole('button', { name: 'Save FAQ' })).toBeDisabled();
  await raw.reload();
  await raw.locator('.faq-list summary').first().click();
  await expect(raw.getByText(corrected, { exact: true })).toBeVisible();
});
test('a stale price draft cannot change the winning web, print and downloadable revision', async ({
  page,
  request,
  browser,
  stack,
}) => {
  await signInOwner(page, request);
  const other = await page.context().newPage();
  await signInOwner(other, request);
  await Promise.all([page.goto('/admin/pricing'), other.goto('/admin/pricing')]);
  const family = (owner: Page) =>
    owner
      .locator('section')
      .filter({ has: owner.getByRole('heading', { name: 'Family', exact: true }) })
      .getByLabel('Price (USD)', { exact: true })
      .first();
  await family(other).fill('320.00');
  await family(page).fill('345.50');
  await using visitor = await browser.newContext({ baseURL: stack.web });
  await using rawContext = await browser.newContext({
    baseURL: stack.web,
    javaScriptEnabled: false,
  });
  const live = await visitor.newPage(),
    raw = await rawContext.newPage();
  await live.clock.install();
  await Promise.all([live.goto('/family'), raw.goto('/family')]);
  await observePublication(
    'Pricing',
    live,
    raw,
    async () => {
      await page.getByRole('button', { name: 'Publish pricing' }).click();
      await expect(page.getByRole('status')).toContainText('Pricing published');
    },
    async (v) => {
      await expect(
        v.locator('.screen-pricing').getByText('$345.50', { exact: true }),
      ).toBeVisible();
    },
  );
  await other.getByRole('button', { name: 'Publish pricing' }).click();
  await expect(other.getByRole('region', { name: 'Review published pricing' })).toContainText(
    '$345.50',
  );
  await expect(family(other)).toHaveValue('320.00');
  const publication = await (await request.get(apiOrigin() + '/pricing')).json();
  expect(
    publication.packages.some(
      (p: { shootType: string; priceCents: number }) =>
        p.shootType === 'family' && p.priceCents === 34550,
    ),
  ).toBe(true);
  const downloading = live.waitForEvent('download');
  await live.getByRole('button', { name: 'Download all pricing (PDF)' }).click();
  const pdf = await downloading;
  expect(pdf.suggestedFilename()).toBe('radiant-images-pricing-' + publication.revisionId + '.pdf');
  await pdf.saveAs(test.info().outputPath(pdf.suggestedFilename()));
  await live.emulateMedia({ media: 'print' });
  await expect(live.locator('.print-schedule').getByText('$345.50', { exact: true })).toBeVisible();
});

test('a lost testimonial reply keeps the authorized draft until explicit review of the saved list', async ({
  page,
  request,
  browser,
  stack,
}) => {
  await publishDiscovery(request, 'seed');
  await signInOwner(page, request);
  await page.goto('/admin/testimonials');
  const quotation = page.getByRole('textbox', { name: 'Quotation', exact: true }).first();
  const attribution = page.getByRole('textbox', { name: 'Attribution', exact: true }).first();
  await quotation.fill('A revised studio quotation.');
  await page.getByRole('checkbox', { name: /permission/i }).check();
  await attribution.fill('Revised display name');
  const permission = page.getByRole('checkbox', { name: /permission/i });
  await expect(permission).not.toBeChecked();
  const save = page.getByRole('button', { name: 'Save testimonials' });
  await save.click();
  await expect(page.getByRole('alert')).toContainText(/confirm/i);
  await permission.check();
  let writes = 0;
  await page.route(apiOrigin() + '/admin/testimonials', async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    writes++;
    const committed = await route.fetch();
    expect(committed.status()).toBe(200);
    await route.abort('failed');
  });
  await save.click();
  await expect(page.getByRole('region', { name: 'Review published content' })).toContainText(
    'A revised studio quotation.',
  );
  await expect(save).toBeDisabled();
  await expect(attribution).toHaveValue('Revised display name');
  await using rawContext = await browser.newContext({
    baseURL: stack.web,
    javaScriptEnabled: false,
  });
  const raw = await rawContext.newPage();
  await raw.goto('/');
  await expect(raw.getByText('A revised studio quotation.', { exact: true })).toHaveCount(1);
  await page.getByRole('button', { name: 'Use published content' }).click();
  await expect(save).toBeEnabled();
  expect(writes).toBe(1);
});
test('a new owner category can be chosen for a photograph and a session and withdrawn without losing the saved photograph', async ({
  page,
  request,
  browser,
  stack,
}) => {
  await publishDiscovery(request, 'seed');
  await signInOwner(page, request);
  await page.goto('/admin/categories');
  await page.getByRole('button', { name: 'Add category' }).click();
  await page.getByRole('textbox', { name: 'Category name' }).last().fill('Milestones');
  await publish(page, 'Portfolio and inquiry categories', 'Save categories');
  await page.goto('/admin/gallery');
  const category = page.getByLabel('Category for photo 1', { exact: true });
  await category.selectOption({ label: 'Milestones' });
  await page.getByRole('button', { name: 'Save photo 1', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Photo details saved');
  await using visitor = await browser.newContext({ baseURL: stack.web });
  const view = await visitor.newPage();
  await view.goto('/portfolio');
  await view.getByRole('link', { name: 'Milestones', exact: true }).click();
  await expect(view.getByRole('img', { name: 'General featured fixture' })).toBeVisible();
  await view
    .getByRole('main')
    .getByRole('link', { name: /book|inquir/i })
    .first()
    .click();
  await expect(
    view.getByLabel('Session type', { exact: true }).locator('option:checked'),
  ).toHaveText('Milestones');
  await page.goto('/admin/clients');
  await page.getByLabel('Session type', { exact: true }).selectOption({ label: 'Milestones' });
  await page.getByLabel('Client first name').fill('Studio');
  await page.getByLabel('Client last name').fill('Fixture');
  await page.getByLabel('Client email', { exact: true }).fill('studio@example.invalid');
  await page.getByRole('button', { name: 'Create client' }).click();
  await expect(page.getByRole('heading', { name: 'Studio Fixture' })).toBeVisible();
  const clientPath = new URL(page.url()).pathname;
  await page.goto('/admin/categories');
  await page.getByLabel('Show in Portfolio').last().uncheck();
  await page.getByLabel('Offer for inquiries').last().uncheck();
  await publish(page, 'Portfolio and inquiry categories', 'Save categories');
  await page.goto(clientPath);
  await expect(
    page.getByLabel('Session type', { exact: true }).locator('option:checked'),
  ).toHaveText('Milestones (withdrawn)');
  await page.goto('/admin/gallery');
  await expect(category.locator('option:checked')).toHaveText('Milestones (withdrawn)');
  await expect(
    page
      .getByLabel('Gallery category', { exact: true })
      .getByRole('option', { name: 'Milestones', exact: true }),
  ).toHaveCount(0);
  await category.selectOption({ label: 'General' });
  await page.getByRole('button', { name: 'Save photo 1', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Photo details saved');
});

test('Home hero and social profile controls each have one owner editor', async ({
  page,
  request,
}) => {
  await publishDiscovery(request, 'seed');
  await signInOwner(page, request);
  for (const [path, role, ready] of [
    ['/admin/gallery', 'combobox', 'Gallery category'],
    ['/admin/settings', 'textbox', 'Private inquiry recipient'],
    ['/admin/site', 'textbox', 'Home introduction'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole(role, { name: ready, exact: true })).toBeVisible();
    const count = path === '/admin/site' ? 1 : 0;
    await expect(page.getByRole('combobox', { name: /hero/i })).toHaveCount(count);
    await expect(page.getByRole('button', { name: /add (social )?profile/i })).toHaveCount(count);
  }
});

const tags = ['family', 'newborn', 'maternity'];
async function publishPortrait(request: APIRequestContext, index: number) {
  const photo = predecessorFixture.photos.withdrawn;
  const parts = Object.fromEntries(
    Object.entries(photo.webp).map(([name, value]) => [
      name,
      { name: name + '.webp', mimeType: 'image/webp', buffer: Buffer.from(value, 'base64') },
    ]),
  );
  const id = String(1 + index).padStart(26, '0');
  const upload = await request.post(apiOrigin() + '/__test/fixture-image', {
    headers: { 'X-Synthetic-Test': 'local-only' },
    multipart: {
      ...parts,
      id,
      metadata: JSON.stringify({
        tag: tags[index],
        altText: 'Synthetic ' + tags[index],
        width: 3,
        height: 3,
        originalMime: 'image/webp',
        originalBytes: Buffer.from(photo.webp.full, 'base64').length,
      }),
    },
  });
  expect(upload.ok()).toBe(true);
  return id;
}

test('001 pair uses its own schema and preserves the same database through upgrade', async ({
  stack,
  page,
  request,
}) => {
  test.setTimeout(120000);
  const restore = await stack.servePreviousContact('original');
  try {
    expect((await request.get(stack.api + '/public/v1/bootstrap')).status()).toBe(404);
    expect((await request.get(stack.api + '/public/bootstrap')).status()).toBe(200);
    const messages = await request.get(stack.api + '/__test/messages', {
      headers: { 'X-Synthetic-Test': 'local-only' },
    });
    expect((await messages.json()).attempts).toBe(0);
    await page.clock.install();
    await page.goto('/');
    await expect(page.locator('.gallery-empty')).toBeVisible();
    await publishPortrait(request, 0);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByAltText('Synthetic family')).toBeVisible();
  } finally {
    await restore();
  }
  const current = await request.get(stack.api + '/public/001/bootstrap');
  expect(current.status()).toBe(200);
  expect((await current.json()).gallery).toHaveLength(1);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.gallery-empty')).toBeVisible();
  await publishPortrait(request, 1);
  const read = page.waitForResponse(stack.api + '/public/bootstrap');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  expect((await (await read).json()).gallery).toHaveLength(0);
  await expect(page.locator('.gallery img')).toHaveCount(0);
});

test('001 archived feed isolates portraits and the bounded gallery expires on Home and service pages', async ({
  stack,
  request,
  context,
  page,
}) => {
  test.setTimeout(120000);
  const restore = await stack.servePreviousContact('bounded');
  try {
    const archived = stack.api + '/public/bootstrap';
    const feed = stack.api + '/public/001/bootstrap';
    const reads: string[] = [];
    context.on('request', (r) => {
      if (r.url().endsWith('/bootstrap')) reads.push(r.url());
    });
    await signInOwner(page, request);
    const headers = {
      Authorization:
        'Bearer ' + (await page.evaluate(() => sessionStorage.getItem('radiant.owner'))),
    };
    const open = async (path: string) => {
      const tab = await context.newPage();
      await tab.clock.install();
      await tab.goto(path);
      return tab;
    };
    const home = await open('/');
    await expect(home.locator('.gallery-empty')).toBeVisible();
    const refresh = async (tab: Page) => {
      const read = tab.waitForResponse(feed);
      await tab.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await read).status()).toBe(200);
    };
    const id = await publishPortrait(request, 0);
    await refresh(home);
    await expect(home.getByAltText('Synthetic family')).toBeVisible();
    const legacy = await request.get(archived);
    expect(legacy.status()).toBe(200);
    expect
      .soft((await legacy.json()).gallery.length, 'unbounded readers must see no portraits')
      .toBe(0);
    const ids = [id, await publishPortrait(request, 1), await publishPortrait(request, 2)];
    const tabs = [home];
    for (const tag of tags) {
      const tab = await open('/' + tag);
      await expect(tab.getByAltText('Synthetic ' + tag)).toBeVisible();
      tabs.push(tab);
    }
    // Keep a successful pre-withdrawal response in flight in each tab.
    const pending = [];
    let release!: () => void;
    const stalled = new Promise<void>((resolve) => (release = resolve));
    for (const tab of tabs) {
      let captured!: () => void;
      pending.push(new Promise<void>((resolve) => (captured = resolve)));
      await tab.route(feed, async (route) => {
        const response = await route.fetch();
        captured();
        await stalled;
        await route.fulfill({ response });
      });
      await tab.evaluate(() => window.dispatchEvent(new Event('focus')));
    }
    await Promise.all(pending);
    for (const key of ids)
      expect(
        (await request.delete(stack.api + '/admin/gallery/' + key, { headers })).status(),
      ).toBe(204);
    expect((await (await request.get(feed)).json()).gallery).toEqual([]);
    for (const tab of tabs) {
      await tab.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await tab.clock.fastForward(60001);
      await tab.evaluate(() => {
        Reflect.deleteProperty(document, 'hidden');
        document.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
      });
      await expect.soft(tab.locator('.gallery img'), tab.url()).toHaveCount(0, { timeout: 500 });
    }
    release();
    for (const tab of tabs) {
      await tab.unrouteAll({ behavior: 'wait' });
      await expect.soft(tab.locator('.gallery img')).toHaveCount(0, { timeout: 500 });
      await refresh(tab);
      await expect(tab.locator('.gallery-empty')).toBeVisible();
    }
    expect(new Set(reads)).toEqual(new Set([stack.api + '/public/001/bootstrap']));
  } finally {
    await restore();
  }
});

for (const mode of ['original', 'bounded'] as const)
  test(
    '001 open editors keep their drafts across migration and owners can reapply only notes (' +
      mode +
      ')',
    async ({ page, stack, context, request }) => {
      test.setTimeout(120000);
      const upgrade = await stack.servePreviousContact(mode);
      const pricing = await context.newPage(),
        client = await context.newPage();
      let id: string;
      try {
        for (const tab of [page, pricing, client]) await signInOwner(tab, request);
        const headers = {
          Authorization:
            'Bearer ' + (await page.evaluate(() => sessionStorage.getItem('radiant.owner'))),
        };
        const created = await request.post(stack.api + '/admin/clients', {
          headers,
          data: {
            firstName: 'Studio',
            lastName: 'Fixture',
            email: 'original@example.invalid',
            shootType: 'family',
            notes: 'Initial notes',
          },
        });
        expect(created.status()).toBe(201);
        id = (await created.json()).id;
        const feed = mode === 'bounded' ? '/public/001/bootstrap' : '/public/bootstrap';
        for (const route of ['/admin/banners', '/admin/content']) {
          const response = page.waitForResponse(
            (r) => r.url().startsWith(stack.api + '/public/') && r.url().endsWith('/bootstrap'),
          );
          await page.goto(route);
          expect((await response).url()).toBe(stack.api + feed);
        }
        await page.getByLabel('Introduction', { exact: true }).fill('Earlier About draft');
        await page.getByLabel('Answer', { exact: true }).first().fill('Earlier FAQ draft');
        await pricing.goto('/admin/pricing');
        await pricing.getByLabel('Maternity package 1 name').fill('Earlier collection');
        await client.goto('/admin/clients/' + id);
        await client.getByLabel('Client notes').fill('Earlier notes draft');
      } finally {
        await upgrade();
      }

      const fresh = await context.newPage();
      await signInOwner(fresh, request);
      const headers = {
        Authorization:
          'Bearer ' + (await fresh.evaluate(() => sessionStorage.getItem('radiant.owner'))),
      };
      await fresh.goto('/admin/content');
      await fresh.getByLabel('Introduction', { exact: true }).fill('Current studio introduction');
      await fresh.getByRole('button', { name: 'Save page' }).click();
      await expect(fresh.getByRole('status')).toContainText('Saved');
      await fresh.getByLabel('Answer', { exact: true }).first().fill('Current studio answer');
      await Promise.all([
        fresh.waitForResponse(
          (r) => r.url().endsWith('/admin/faq') && r.request().method() === 'PUT' && r.ok(),
        ),
        fresh.getByRole('button', { name: 'Save FAQ' }).click(),
      ]);
      await fresh.goto('/admin/pricing');
      await fresh.getByLabel('Maternity package 1 name').fill('Current collection');
      await fresh.getByRole('button', { name: 'Publish pricing' }).click();
      await expect(fresh.getByRole('status')).toContainText('Pricing published');
      const publication = async () =>
        (await request.get(stack.api + '/public/v1/bootstrap')).json();
      const before = await publication();
      for (const expected of [
        'Current studio introduction',
        'Current studio answer',
        'Current collection',
      ])
        expect(JSON.stringify(before).includes(expected)).toBe(true);
      const save = async (tab: Page, name: string, status: number) => {
        const response = tab.waitForResponse(
          (r) => r.request().method() === 'PUT' && r.url().startsWith(stack.api + '/admin/'),
          { timeout: 6000 },
        );
        await tab.getByRole('button', { name, exact: true }).click();
        const reply = await response;
        expect(reply.status()).toBe(status);
        if (status === 400) {
          const { error } = await reply.json();
          expect(error.code).toBe('client_form_updated');
          await expect(tab.getByText(error.message, { exact: true })).toBeVisible();
        }
        await expect(
          tab.getByText(
            status === 428
              ? /keep this draft open.*new tab/i
              : /changes were not saved.*keep this tab open.*new tab/i,
          ),
        ).toBeVisible();
      };
      await save(page, 'Save page', 428);
      await save(page, 'Save FAQ', 428);
      await save(pricing, 'Publish pricing', 428);
      await expect(page.getByLabel('Introduction', { exact: true })).toHaveValue(
        'Earlier About draft',
      );
      await expect(page.getByLabel('Answer', { exact: true }).first()).toHaveValue(
        'Earlier FAQ draft',
      );
      await expect(pricing.getByLabel('Maternity package 1 name')).toHaveValue(
        'Earlier collection',
      );
      expect(await publication()).toEqual(before);

      const path = '/admin/clients/' + id;
      await fresh.goto(path);
      await fresh
        .getByRole('textbox', { name: 'Client email', exact: true })
        .fill('current@example.invalid');
      await fresh.getByLabel('Session date (optional)').fill('2027-04-15');
      await fresh.getByRole('button', { name: 'Save client' }).click();
      await expect(fresh.getByText('Client saved.', { exact: true })).toBeVisible();
      const url = stack.api + path + '/session-share';
      const readShare = async () => (await request.get(url, { headers })).json();
      const current = await readShare();
      const sharing = await request.put(url, {
        headers,
        data: {
          shared: true,
          addressConfirmed: true,
          confirmedAddress: current.verificationAddress,
          reviewedOtherClientCount: current.otherClientCount,
          expectedRevision: current.sharingRevision,
        },
      });
      expect(sharing.ok()).toBe(true);
      const shared = await readShare();
      expect(shared.linkState).toBe('shared');
      await save(client, 'Save client', 400);
      await expect(client.getByLabel('Client notes')).toHaveValue('Earlier notes draft');
      const review = await context.newPage();
      await signInOwner(review, request);
      await review.goto(path);
      await expect(review.getByLabel('Client notes')).toHaveValue('Initial notes');
      await expect(review.getByRole('textbox', { name: 'Client email', exact: true })).toHaveValue(
        'current@example.invalid',
      );
      await expect(review.getByLabel('Session date (optional)')).toHaveValue('2027-04-15');
      await review
        .getByLabel('Client notes')
        .fill(await client.getByLabel('Client notes').inputValue());
      await review.getByRole('button', { name: 'Save client' }).click();
      await expect(review.getByText('Client saved.', { exact: true })).toBeVisible();
      await review.reload();
      await expect(review.getByLabel('Client notes')).toHaveValue('Earlier notes draft');
      await expect(review.getByRole('textbox', { name: 'Client email', exact: true })).toHaveValue(
        'current@example.invalid',
      );
      await expect(review.getByLabel('Session date (optional)')).toHaveValue('2027-04-15');
      const after = await readShare();
      expect(after.linkState).toBe('shared');
      expect(Boolean(shared.shareUrl && shared.shareUrl === after.shareUrl)).toBe(true);
    },
  );
