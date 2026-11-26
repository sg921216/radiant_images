import { expect, test } from 'vitest';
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
          ? 'Document ' + path
          : null;
    return new Response(request.method === 'HEAD' ? null : document, {
      status: document ? 200 : 404,
      headers: { 'Content-Type': 'text/html' },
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
        { ASSETS: assets },
      );
      expect.soft(canonical.status).toBe(200);
      expect.soft(await canonical.text()).toBe(method === 'HEAD' ? '' : 'Document ' + path);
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
