import { test, expect } from './fixtures';
import { marketingPaths, documentAliases } from './marketing-routes';

test('direct and reloaded session documents retain the private fallback policy', async ({
  page,
}) => {
  for (const navigate of [() => page.goto('/s/invalid'), () => page.reload()]) {
    const document = await navigate();
    expect(document?.status()).toBe(200);
    const headers = document!.headers();
    expect(headers['cache-control']).toBe('no-store');
    expect(headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(headers['referrer-policy']).toBe('no-referrer');
    expect(await page.locator('link[rel=canonical]').count()).toBe(0);
  }
});
test('public prerenders expose headings, canonical metadata and sitemap; private routes remain noindex', async ({
  request,
}) => {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const path of marketingPaths) {
    const response = await request.get(path),
      html = await response.text();
    expect(response.status()).toBe(200);
    expect(html).toMatch(/<h1\b/);
    expect(html).toContain('name="description"');
    expect(html).toContain('name="robots" content="index, follow"');
    const canonical = html.match(/rel="canonical" href="([^"]+)"/)?.[1];
    expect(canonical).toBeTruthy();
    expect(new URL(canonical!).pathname).toBe(path);
    expect(sitemap).toContain(`<loc>${canonical}</loc>`);
  }
  for (const path of ['/admin', '/admin/callback', '/q/invalid', '/s/invalid']) {
    const response = await request.get(path),
      html = await response.text();
    expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
    expect(html).not.toContain('rel="canonical"');
  }
  expect(sitemap).not.toMatch(/\/admin|\/(q|s)\//);
  expect(sitemap.match(/<loc>/g)).toHaveLength(marketingPaths.length);
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toMatch(/^Disallow: \/s\/$/m);
});

test('asset routing canonicalizes each document alias in one GET or HEAD with its query intact', async ({
  request,
}) => {
  for (const path of marketingPaths) {
    for (const method of ['GET', 'HEAD']) {
      const canonical = await request.fetch(path + '?filter=family', { method, maxRedirects: 0 });
      expect.soft(canonical.status()).toBe(200);
      if (method === 'HEAD') expect.soft((await canonical.body()).length).toBe(0);
      for (const alias of documentAliases(path)) {
        const result = await request.fetch(alias + '?filter=family', { method, maxRedirects: 0 });
        expect.soft([301, 302, 307, 308]).toContain(result.status());
        const location = new URL(result.headers().location ?? '/absent', result.url());
        expect.soft(location.href).toBe(new URL(path + '?filter=family', result.url()).href);
      }
    }
  }
});
