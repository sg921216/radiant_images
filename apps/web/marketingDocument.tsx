import { v1BootstrapSchema, type V1Bootstrap } from '@radiant/shared/schemas/content';
import { businessDetails, routeMetadata, serialized, studioEmail } from './app/lib/metadata';
import { portfolioBody, escapeHtml } from './portfolioDocument';

type Binding = { fetch(request: Request): Promise<Response> };
export type WebEnvironment = {
  TRIAL_VERSION?: { id: string };
  ASSETS: Binding;
  API?: Binding;
  API_ORIGIN?: string;
  WEB_ORIGIN?: string;
  PUBLIC_CONTACT_EMAIL?: string;
};

type Publication = {
  source: string;
  data: V1Bootstrap;
  hydration: string;
};

// One validated public snapshot per isolate. Every request still reads the authoritative body.
let previousPublication: Publication | undefined;

async function readPublication(env: WebEnvironment, signal: AbortSignal) {
  if (!env.API_ORIGIN) throw new Error('Missing public API origin');
  const request = new Request(new URL('/public/v1/bootstrap', env.API_ORIGIN), {
    signal,
    redirect: 'manual',
  });
  const response = await (env.API ? env.API.fetch(request) : fetch(request));
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error('Publication unavailable');
  }
  const reader = response.body.getReader();
  const abort = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener('abort', abort, { once: true });
  let source = '';
  try {
    if (signal.aborted) abort();
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      source += decoder.decode(value, { stream: true });
    }
    source += decoder.decode();
  } finally {
    signal.removeEventListener('abort', abort);
    reader.releaseLock();
  }
  if (previousPublication?.source === source) return previousPublication;
  const data = v1BootstrapSchema.parse(JSON.parse(source));
  previousPublication = {
    source,
    data,
    hydration:
      '<script id="studio-publication" type="application/json">' + serialized(data) + '</script>',
  };
  return previousPublication;
}

async function render(template: string, url: URL, publication: Publication, origin: string) {
  const { data } = publication;
  const metadata = routeMetadata(url.pathname, data, origin);
  const title = '<title>' + escapeHtml(metadata.title) + '</title>';
  const description =
    '<meta name="description" content="' + escapeHtml(metadata.description) + '"/>';
  const canonical = '<link rel="canonical" href="' + escapeHtml(metadata.canonical!) + '"/>';
  const structured =
    '<script type="application/ld+json">' +
    serialized(businessDetails(url.pathname, data, origin)) +
    '</script>';
  const portfolio =
    url.pathname === '/portfolio' ? portfolioBody(template, data, url.search) : undefined;
  const body = portfolio ?? (await import('./marketingReact')).renderReactBody(url, data);
  // React includes high-priority image preload links ahead of its rendered content.
  const preloads = body.match(/^(?:<link\b[^>]*\/?>)*/)?.[0] ?? '';
  // Select the first responsive image after the viewport declaration, before
  // the browser encounters the module requests and the full gallery snapshot.
  const firstModuleOrData = /<link rel="modulepreload"|<script id="studio-publication"/i;
  return template
    .replace(/<title>[\s\S]*?<\/title>/i, () => title)
    .replace(/<meta name="description"[^>]*>/i, () => description)
    .replace(/<link rel="canonical"[^>]*>/i, () => canonical)
    .replace(/<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/i, () => structured)
    .replace(
      /<script id="studio-publication"[^>]*>[\s\S]*?<\/script>/i,
      () => publication.hydration,
    )
    .replace(/<link rel="preload" as="image"[^>]*stationery[^>]*>/gi, '')
    .replace(firstModuleOrData, (tag) => preloads + tag)
    .replace(/<\/header>[\s\S]*?<\/footer>/, () => '</header>' + body.slice(preloads.length));
}

async function scriptHash(value: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)),
  );
  return "'sha256-" + btoa(String.fromCharCode(...bytes)) + "'";
}
function unavailable(url: URL, method: string, email: string) {
  const html =
    method === 'HEAD'
      ? null
      : '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><title>Studio temporarily unavailable</title></head><body><main><h1>Studio content is temporarily unavailable</h1><p>Please try again in a moment.</p><a href="' +
        escapeHtml(url.pathname + url.search) +
        '">Try again</a><p>Contact the studio at <a href="mailto:' +
        escapeHtml(email) +
        '">' +
        escapeHtml(email) +
        '</a>.</p></main></body></html>';
  return new Response(html, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=UTF-8',
      'Cache-Control': 'no-store',
      'Retry-After': '2',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
export async function marketingResponse(request: Request, env: WebEnvironment) {
  const url = new URL(request.url);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const resources = Promise.all([
      readPublication(env, controller.signal),
      env.ASSETS.fetch(
        new Request(new URL(url.pathname, url.origin), { signal: controller.signal }),
      ).then(async (asset) => {
        if (!asset.ok) throw new Error('Missing marketing template');
        return { headers: asset.headers, template: await asset.text() };
      }),
    ]);
    const deadline = new Promise<never>((_, reject) =>
      controller.signal.addEventListener(
        'abort',
        () => reject(new Error('Publication read timed out')),
        { once: true },
      ),
    );
    const [data, { headers: assetHeaders, template }] = await Promise.race([resources, deadline]);
    const html = await render(template, url, data, env.WEB_ORIGIN || url.origin);
    const headers = new Headers(assetHeaders);
    const policy = headers.get('Content-Security-Policy');
    if (!policy?.includes('script-src ')) throw new Error('Missing script policy');
    const scripts = [
      ...html.matchAll(
        /<script\b[^>]*type="application\/(?:ld\+)?json"[^>]*>([\s\S]*?)<\/script>/gi,
      ),
    ];
    if (scripts.length !== 2 || !html.includes('</main>'))
      throw new Error('Incomplete marketing template');
    const hashes = await Promise.all(scripts.map((match) => scriptHash(match[1]!)));
    const csp = policy.replace(
      'script-src ',
      'script-src ' + hashes.filter((hash) => !policy.includes(hash)).join(' ') + ' ',
    );
    if (('Content-Security-Policy: ' + csp).length > 2000)
      throw new Error('Policy exceeds header budget');
    headers.set('Content-Security-Policy', csp);
    for (const key of ['ETag', 'Last-Modified', 'Content-Length', 'Content-Encoding'])
      headers.delete(key);
    headers.set('Content-Type', 'text/html; charset=UTF-8');
    headers.set('Cache-Control', 'no-store');
    return new Response(request.method === 'HEAD' ? null : html, { headers });
  } catch {
    return unavailable(url, request.method, env.PUBLIC_CONTACT_EMAIL || studioEmail);
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}
