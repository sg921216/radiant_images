import { test, expect } from './fixtures';
import { marketingPaths, documentAliases } from './marketing-routes';
import { createHash } from 'node:crypto';
import { publishDiscovery, syntheticCaptcha } from './providers';
import { discoveryArea, discoveryQuote, discoveryTypes, photoId } from './discovery-data';
import type { V1Bootstrap } from '../packages/shared/src';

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
    // Wait for the client route to mount before reloading the fallback document.
    await expect(page.getByRole('heading', { name: 'Session details' })).toBeVisible();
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

for (const javaScriptEnabled of [false, true]) {
  test(
    'eight document aliases reflect the edited publication with JavaScript ' + javaScriptEnabled,
    async ({ browser, stack, request }) => {
      await publishDiscovery(request, 'seed');
      const context = await browser.newContext({ baseURL: stack.web, javaScriptEnabled });
      try {
        const page = await context.newPage();
        if (javaScriptEnabled) await syntheticCaptcha(page);
        const violations: string[] = [];
        const pageErrors: string[] = [];
        page.on('pageerror', (error) => pageErrors.push(error.name));
        await page.exposeFunction('recordPolicyViolation', (directive: string) =>
          violations.push(directive),
        );
        await page.addInitScript(() =>
          document.addEventListener('securitypolicyviolation', (e) => {
            (
              window as unknown as { recordPolicyViolation: (value: string) => void }
            ).recordPolicyViolation(e.violatedDirective);
          }),
        );
        const titles = new Set<string>(),
          descriptions = new Set<string>();
        for (const edited of [false, true]) {
          if (edited) await publishDiscovery(request, 'edit');
          titles.clear();
          descriptions.clear();
          for (const path of marketingPaths) {
            const query = path === '/portfolio' ? '?category=' + discoveryTypes.school : '';
            const alias = (path === '/' ? '' : path) + '/index.html' + query;
            const document = await page.goto(alias);
            expect(document?.status()).toBe(200);
            if (javaScriptEnabled)
              await expect(page.locator('button[aria-controls="main-navigation"]')).toBeEnabled();
            await expect(page).toHaveURL(stack.web + path + query);
            await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
              'href',
              stack.web + path,
            );
            const structured = page.locator('script[type="application/ld+json"]');
            await expect(structured).toHaveCount(1);
            const business = JSON.parse((await structured.textContent())!);
            expect(business.name).toContain('Radiant Images');
            expect(await page.getByRole('contentinfo').textContent()).toContain('Radiant Images');
            if (['/', '/newborn', '/family'].includes(path)) {
              const area = edited ? 'Revised service area' : discoveryArea;
              await expect(page.getByText(area, { exact: false }).first()).toBeVisible();
              expect(business.areaServed).toBe(area);
            }
            const profile = page
              .getByRole('contentinfo')
              .getByRole('link', { name: 'Studio profile' });
            if (edited) {
              await expect(profile).toHaveCount(0);
              expect(business.sameAs).toBeUndefined();
            } else {
              await expect(profile).toHaveAttribute(
                'href',
                'https://social.example.invalid/studio',
              );
              expect(business.sameAs).toEqual([await profile.getAttribute('href')]);
            }
            if (path === '/portfolio') {
              await expect(page.getByRole('link', { name: 'School', exact: true })).toHaveAttribute(
                'aria-current',
                /page|true/,
              );
              const ids = await page
                .locator('.gallery img')
                .evaluateAll((images) =>
                  images.map((i) => new URL((i as HTMLImageElement).src).pathname.split('/')[2]),
                );
              expect(ids).toEqual([photoId(8), photoId(9)]);
              if (edited)
                await expect(page.locator('meta[name=description]')).toHaveAttribute(
                  'content',
                  /newly published/,
                );
            }
            titles.add(await page.title());
            descriptions.add(
              (await page.locator('meta[name=description]').getAttribute('content'))!,
            );
            const raw = await request.get(alias);
            const html = await raw.text(),
              csp = raw.headers()['content-security-policy']!;
            expect(('Content-Security-Policy: ' + csp).length).toBeLessThanOrEqual(2000);
            const payloads = [
              ...html.matchAll(
                /<script\b[^>]*type="application\/(?:ld\+)?json"[^>]*>([\s\S]*?)<\/script>/gi,
              ),
            ];
            expect(payloads.length).toBe(2);
            for (const [, payload] of payloads) {
              expect(payload).not.toContain('<');
              expect(csp).toContain(
                "'sha256-" + createHash('sha256').update(payload!).digest('base64') + "'",
              );
            }
            expect((await request.head(alias)).status()).toBe(200);
          }
          expect(titles.size).toBe(8);
          expect(descriptions.size).toBe(8);
        }
        if (javaScriptEnabled) {
          await page.goto('/');
          const nav = page.getByRole('navigation', { name: 'Main navigation' });
          if (!(await nav.isVisible())) await page.getByRole('button', { name: 'Menu' }).click();
          await nav.getByRole('link', { name: 'Newborn' }).click();
          await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
          await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
            'href',
            stack.web + '/newborn',
          );
        }
        expect(violations).toEqual([]);
        expect(pageErrors).toEqual([]);
      } finally {
        await context.close();
      }
    },
  );
}

test('a rejected save preserves raw Home and a successful concurrent hero replacement keeps HTML and hydration together', async ({
  request,
  browser,
  stack,
}) => {
  await publishDiscovery(request, 'seed');
  await publishDiscovery(request, 'hero');
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    const read = async () => {
      const raw = await request.get('/');
      expect(raw.status()).toBe(200);
      await page.setContent(await raw.text());
      const snapshot = JSON.parse(
        (await page.locator('script[type="application/json"]').textContent({ timeout: 3000 }))!,
      ) as V1Bootstrap;
      const old = snapshot.home.heroImageId === photoId(0);
      expect(snapshot.home.heroImageId).toBe(photoId(old ? 0 : 1));
      expect(snapshot.gallery.some((p) => p.id === photoId(0))).toBe(old);
      await expect(page.locator('.home-intro img')).toHaveAttribute(
        'alt',
        old ? 'General featured fixture' : 'General control fixture',
      );
      const names = await page
        .locator('.gallery img')
        .evaluateAll((images) => images.map((i) => i.getAttribute('alt')));
      expect(names).toEqual(
        snapshot.gallery.filter((p) => p.id !== snapshot.home.heroImageId).map((p) => p.altText),
      );
      return old;
    };
    expect(await read()).toBe(true);
    await publishDiscovery(request, 'invalid-hero');
    expect(await read()).toBe(true);
    await Promise.all([read(), publishDiscovery(request, 'replace-hero')]);
    expect(await read()).toBe(false);
    expect((await request.get(stack.api + '/public/v1/bootstrap')).status()).toBe(200);
  } finally {
    await context.close();
  }
});

test('a failed public read at each built alias offers a script-free retry and recovers on the next read', async ({
  browser,
  request,
  stack,
}) => {
  await publishDiscovery(request, 'seed');
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: stack.web });
  try {
    const page = await context.newPage();
    await publishDiscovery(request, 'withhold');
    for (const path of marketingPaths) {
      const alias = (path === '/' ? '' : path) + '/index.html?category=' + discoveryTypes.school;
      for (const method of ['GET', 'HEAD']) {
        const result = await request.fetch(alias, { method });
        expect(result.status()).toBe(503);
        expect(result.headers()['retry-after']).toBe('2');
        expect(result.headers()['cache-control']).toBe('no-store');
        if (method === 'HEAD') expect(await result.body()).toHaveLength(0);
      }
    }
    await page.goto('/index.html');
    const retry = page.getByRole('link', { name: /retry|try again/i });
    await retry.focus();
    await expect(retry).toBeFocused();
    await expect(page.getByRole('link', { name: 'radiantimages.ct@gmail.com' })).toHaveAttribute(
      'href',
      'mailto:radiantimages.ct@gmail.com',
    );
    await publishDiscovery(request, 'resume');
    await retry.press('Enter');
    await expect(page.getByText(discoveryQuote)).toBeVisible();
  } finally {
    await context.close();
  }
});
