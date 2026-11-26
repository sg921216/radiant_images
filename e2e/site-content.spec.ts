import type { Category } from '../packages/shared/src';
import { expect, test } from './fixtures';
import { apiOrigin, signInOwner } from './providers';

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
