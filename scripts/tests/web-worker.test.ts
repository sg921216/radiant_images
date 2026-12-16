import { afterEach, expect, test, vi } from 'vitest';
import { discovery } from '../../apps/web/tests/helpers/discovery';
import webGateway from '../private-browser/web';
import { webOrigin } from '../private-browser/gateway';
import worker from '../../apps/web/worker';
import { marketingPaths, documentAliases } from '../../e2e/marketing-routes';

test.each([
  { path: '/admin/callback', method: 'POST', status: 405 },
  { path: '/admin', method: 'GET', status: 503 },
  { path: '/s/fixture', method: 'POST', status: 405 },
  { path: '/s/fixture', method: 'GET', status: 503 },
  { path: '/missing.js', method: 'GET', status: 404 },
])(
  'generated $status responses retain privacy and script restrictions',
  async ({ path, method, status }) => {
    const response = await worker.fetch(
      new Request('https://web.example.invalid' + path, { method }),
      {
        ASSETS: {
          fetch: async (request) =>
            new URL(request.url).pathname === '/security-policy.json'
              ? new Response(null, { status: 404 })
              : new Response('<html>Fallback</html>'),
        },
      },
    );
    expect(response.status).toBe(status);
    expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  },
);

const origin = 'https://web.example.invalid';
const assets = {
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path === '/security-policy.json')
      return Response.json({ 'Content-Security-Policy': "default-src 'self'" });
    const document =
      path === '/__spa-fallback'
        ? 'Private shell'
        : marketingPaths.includes(path)
          ? template
          : null;
    return new Response(request.method === 'HEAD' ? null : document, {
      status: document ? 200 : 404,
      headers: {
        'Content-Type': 'text/html',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'",
      },
    });
  },
};
test.each(['GET', 'HEAD'])(
  'serves a direct or repeated private navigation with a protected fallback (%s)',
  async (method) => {
    for (let read = 0; read < 2; read++) {
      const result = await worker.fetch(new Request(origin + '/s/fixture', { method }), {
        ASSETS: assets,
      });
      expect(result.status).toBe(200);
      expect(result.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      expect(result.headers.get('Cache-Control')).toBe('no-store');
      expect(result.headers.get('Referrer-Policy')).toBe('no-referrer');
      expect(await result.text()).toBe(method === 'HEAD' ? '' : 'Private shell');
    }
  },
);
test.each(marketingPaths)(
  'serves the canonical document %s and redirects all its aliases in one hop',
  async (path) => {
    for (const method of ['GET', 'HEAD']) {
      const canonical = await worker.fetch(
        new Request(origin + path + '?filter=family', { method }),
        {
          ASSETS: assets,
          API_ORIGIN: fixtureApi,
          API: { fetch: async () => Response.json(discovery) },
        },
      );
      expect.soft(canonical.status).toBe(200);
      const body = await canonical.text();
      if (method === 'HEAD') expect.soft(body).toBe('');
      else expect.soft(body).toContain('href="' + new URL(path, origin).href + '"');
      for (const alias of documentAliases(path)) {
        const request = new Request(origin + alias + '?filter=family', { method });
        const result = await worker.fetch(request, { ASSETS: assets });
        expect.soft([301, 302, 307, 308]).toContain(result.status);
        expect
          .soft(new URL(result.headers.get('Location') ?? '/absent', request.url).href)
          .toBe(origin + path + '?filter=family');
      }
    }
  },
);

type Feed = (request: Request) => Promise<Response>;
const fixtureApi = 'https://candidate-api.example.invalid';
const fixtureEmail = 'studio@example.invalid';
const template =
  '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"/><title>Radiant Images</title><meta name="description" content="Studio"><link rel="canonical" href="' +
  origin +
  '/"><link rel="modulepreload" href="/entry.js"/><script type="application/ld+json">{}</script><script id="studio-publication" type="application/json">null</script></head><body><header></header><main id="main"></main><footer></footer></body></html>';
const documentAssets = {
  async fetch(request: Request) {
    return new URL(request.url).pathname === '/security-policy.json'
      ? Response.json({ 'Content-Security-Policy': "default-src 'self'; script-src 'self'" })
      : new Response(template, {
          headers: { 'Content-Security-Policy': "default-src 'self'; script-src 'self'" },
        });
  },
};
function renderDocument(mode: 'origin' | 'binding', read: Feed, method = 'GET', path = '/') {
  if (mode === 'origin') vi.stubGlobal('fetch', read);
  else
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        throw new Error('Unexpected network request');
      }),
    );
  const env = {
    ASSETS: documentAssets,
    API_ORIGIN: fixtureApi,
    PUBLIC_CONTACT_EMAIL: fixtureEmail,
    ...(mode === 'binding' ? { API: { fetch: read } } : {}),
  };
  return worker.fetch(
    new Request(origin + path, {
      method,
      headers: { Cookie: 'visitor=example', Authorization: 'Bearer example' },
    }),
    env,
  );
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
test('repeated Portfolio reads respect the selected category, current publication and upstream failures', async () => {
  const family = discovery.categories.find((category) => category.serviceKey === 'family')!;
  const photo = {
    id: '01K00000000000000000000071',
    categoryId: family.id,
    altText: 'Family portrait',
    width: 800,
    height: 600,
    sortOrder: 0,
    urls: { card: origin + '/card', thumb: origin + '/thumb', full: origin + '/full' },
  };
  const published = { ...discovery, gallery: [photo] };
  const read = vi.fn(async () => Response.json(published));
  const page = (query: string) => renderDocument('binding', read, 'GET', '/portfolio' + query);
  for (const query of ['', '?utm_source=studio', '?category=' + family.id]) {
    const result = await page(query);
    const html = await result.text();
    expect(result.status).toBe(200);
    expect(html).toContain('alt="Family portrait"');
    const image = html.indexOf('<link rel="preload" as="image"');
    expect(image).toBeGreaterThan(html.indexOf('<meta name="viewport"'));
    expect(image).toBeLessThan(html.indexOf('<link rel="modulepreload"'));
    expect(image).toBeLessThan(html.indexOf('<script id="studio-publication"'));
    expect(html.match(/<link rel="preload" as="image"/g)).toHaveLength(1);
    expect(html.includes('href="/contact?sessionTypeId=' + family.id + '"')).toBe(
      query.includes('category='),
    );
  }
  const other = discovery.categories.find((category) => category.serviceKey === 'newborn')!;
  expect(await (await page('?category=' + other.id)).text()).not.toContain('alt="Family portrait"');
  published.gallery = [];
  const empty = await (await page('')).text();
  expect(empty).not.toContain('Family portrait');
  expect(empty).not.toContain('<link rel="preload" as="image"');
  read.mockResolvedValueOnce(Response.json({ ...published, categories: null }));
  expect((await page('')).status).toBe(503);
  read.mockResolvedValueOnce(new Response(null, { status: 503 }));
  expect((await page('')).status).toBe(503);
  expect(read).toHaveBeenCalledTimes(7);
});
test('Portfolio escapes a published description in the head and preserves its literal hydration value', async () => {
  const description =
    'Family "portraits" & studio memories with <natural> light for every family’s story.';
  const response = await renderDocument(
    'binding',
    async () =>
      Response.json({
        ...discovery,
        pageDescriptions: { ...discovery.pageDescriptions, portfolio: description },
      }),
    'GET',
    '/portfolio',
  );
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain(
    'content="Family &quot;portraits&quot; &amp; studio memories with &lt;natural&gt;',
  );
  const hydration = html.match(/<script id="studio-publication"[^>]*>([\s\S]*?)<\/script>/)![1]!;
  expect(JSON.parse(hydration).pageDescriptions.portfolio).toBe(description);
});
test('Portfolio observes a banner expiring between reads of identical publication bytes', async () => {
  vi.useFakeTimers();
  const endsAt = Date.parse('2026-12-03T01:00:00Z');
  vi.setSystemTime(endsAt - 1);
  const read = async () =>
    Response.json({
      ...discovery,
      banner: {
        id: '01K00000000000000000000072',
        message: 'Studio opening',
        linkUrl: null,
        startsAt: '2026-12-02T01:00:00Z',
        endsAt: new Date(endsAt).toISOString(),
      },
    });
  const page = () => renderDocument('binding', read, 'GET', '/portfolio');
  expect(await (await page()).text()).toContain('aria-label="Announcement"');
  vi.setSystemTime(endsAt);
  expect(await (await page()).text()).not.toContain('aria-label="Announcement"');
});
for (const transport of ['origin', 'binding'] as const) {
  test(
    'renders the current publication from one credential-free ' +
      transport +
      ' read, and refuses an invalid publication',
    async () => {
      const data = {
        ...discovery,
        home: { ...discovery.home, homeIntroMd: 'Paper studio portraits.' },
      };
      const read = vi.fn(async (_request: Request) => Response.json(data));
      const result = await renderDocument(transport, read);
      expect(result.status).toBe(200);
      expect(await result.text()).toContain('<p>Paper studio portraits.</p>');
      expect(result.headers.get('Cache-Control')).toBe('no-store');
      expect(read).toHaveBeenCalledTimes(1);
      const [request] = read.mock.calls[0]!;
      expect(request.url).toBe(fixtureApi + '/public/v1/bootstrap');
      expect(request.headers.has('Cookie') || request.headers.has('Authorization')).toBe(false);
      const invalid = await renderDocument(transport, async () =>
        Response.json({ ...data, gallery: 'invalid' }),
      );
      expect(invalid.status).toBe(503);
      expect(await invalid.text()).not.toContain('Paper studio portraits.');
    },
  );
  for (const phase of ['headers', 'body'] as const)
    test.each(['GET', 'HEAD'])(
      transport + ' cancels a stalled ' + phase + ' read at two seconds for %s',
      async (method) => {
        vi.useFakeTimers();
        for (const path of marketingPaths) {
          const query = '?category=school';
          const alias = (path === '/' ? '' : path) + '/index.html' + query;
          const aborted: number[] = [];
          const read = vi.fn((request: Request) => {
            const signal = request.signal;
            const wait = new Promise<Response>((_, reject) => {
              signal.addEventListener(
                'abort',
                () => {
                  aborted.push(Date.now());
                  reject(new Error('Cancelled fixture read'));
                },
                { once: true },
              );
            });
            if (phase === 'headers') return wait;
            return Promise.resolve(
              new Response(
                new ReadableStream({
                  start(controller) {
                    controller.enqueue(new TextEncoder().encode('{'));
                    void wait.catch((error) => controller.error(error));
                  },
                }),
              ),
            );
          });
          const redirect = await renderDocument(transport, read, method, alias);
          expect(redirect.status).toBe(308);
          const location = new URL(redirect.headers.get('Location')!);
          expect(location.pathname + location.search).toBe(path + query);
          expect(read).not.toHaveBeenCalled();
          const start = Date.now();
          const pending = renderDocument(
            transport,
            read,
            method,
            location.pathname + location.search,
          );
          await vi.advanceTimersByTimeAsync(1999);
          expect(aborted).toHaveLength(0);
          await vi.advanceTimersByTimeAsync(501);
          expect(aborted.map((t) => t - start)).toEqual([2000]);
          const response = await pending;
          expect(read).toHaveBeenCalledTimes(1);
          expect(response.status).toBe(503);
          expect(response.headers.get('Retry-After')).toBe('2');
          expect(response.headers.get('Cache-Control')).toBe('no-store');
          const body = await response.text();
          if (method === 'HEAD') expect(body).toBe('');
          else {
            expect(body).toContain('href="' + path + query + '"');
            expect(body).toContain('href="mailto:' + fixtureEmail + '"');
          }
        }
        const next = await renderDocument(transport, async () => Response.json(discovery));
        expect(next.status).toBe(200);
        expect(await next.text()).toContain(discovery.home.homeIntroMd);
      },
    );
}
test('private gateway GET and HEAD show a committed quotation removal on a script-free Home', async () => {
  const quotation = 'A studio portrait for our wall.';
  let testimonials = [
    {
      id: '01K00000000000000000000071',
      quote: quotation,
      attribution: 'Studio family',
      sortOrder: 0,
    },
  ];
  vi.stubGlobal('fetch', async () => Response.json({ ...discovery, testimonials }));
  const env = { ASSETS: documentAssets } as unknown as PrivateBrowserWebEnv;
  const request = (method: string) =>
    webGateway.fetch(
      new Request(webOrigin + '/', { method }) as Parameters<typeof webGateway.fetch>[0],
      env,
    );
  expect(await (await request('GET')).text()).toContain(
    '<blockquote>' + quotation + '</blockquote>',
  );
  testimonials = [];
  const next = await request('GET');
  expect(next.status).toBe(200);
  expect(await next.text()).not.toContain(quotation);
  const head = await request('HEAD');
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
});

test('a service binding that ignores cancellation still yields a complete recovery document by the deadline', async () => {
  vi.useFakeTimers();
  let status: number | undefined;
  const pending = renderDocument(
    'binding',
    async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array([123]));
          },
        }),
      ),
  );
  void pending.then((response) => {
    status = response.status;
  });
  await vi.advanceTimersByTimeAsync(2500);
  expect(status).toBe(503);
});
test('an incomplete marketing template returns the recovery document', async () => {
  const result = await worker.fetch(new Request(origin + '/'), {
    ASSETS: {
      fetch: async () =>
        new Response('<p>Old studio page</p>', {
          headers: { 'Content-Security-Policy': "script-src 'self'" },
        }),
    },
    API_ORIGIN: fixtureApi,
    API: { fetch: async () => Response.json(discovery) },
  });
  expect(result.status).toBe(503);
  expect(await result.text()).not.toContain('Old studio page');
});
