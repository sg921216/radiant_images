import { renderToString, renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { v1BootstrapSchema, type V1Bootstrap } from '@radiant/shared';
import { PublishedSnapshot } from './app/lib/publicContent';
import { routeMetadata, serialized, studioEmail } from './app/lib/metadata';
import { PublicBody } from './app/components/PublicBody';
import { StructuredData } from './app/components/StructuredData';
import { ServicePage } from './app/components/ServicePage';
import Home from './app/routes/public/home';
import About from './app/routes/public/about';
import Portfolio from './app/routes/public/portfolio';
import Contact from './app/routes/public/contact';
import Faq from './app/routes/public/faq';

type Binding = { fetch(request: Request): Promise<Response> };
export type WebEnvironment = {
  TRIAL_VERSION?: { id: string };
  ASSETS: Binding;
  API?: Binding;
  API_ORIGIN?: string;
  WEB_ORIGIN?: string;
  PUBLIC_CONTACT_EMAIL?: string;
};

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
  return v1BootstrapSchema.parse(
    await new Response(response.body.pipeThrough(new TransformStream(), { signal })).json(),
  );
}

function route(path: string) {
  switch (path) {
    case '/':
      return <Home />;
    case '/portfolio':
      return <Portfolio />;
    case '/about':
      return <About />;
    case '/faq':
      return <Faq />;
    case '/contact':
      return <Contact />;
    case '/maternity':
    case '/newborn':
    case '/family':
      return <ServicePage type={path.slice(1) as 'maternity' | 'newborn' | 'family'} />;
    default:
      throw new Error('Unknown marketing route');
  }
}

function render(template: string, url: URL, data: V1Bootstrap, origin: string) {
  const metadata = routeMetadata(url.pathname, data, origin);
  const title = renderToStaticMarkup(<title>{metadata.title}</title>);
  const description = renderToStaticMarkup(
    <meta name="description" content={metadata.description} />,
  );
  const canonical = renderToStaticMarkup(<link rel="canonical" href={metadata.canonical!} />);
  const structured = renderToStaticMarkup(
    <StructuredData path={url.pathname} data={data} origin={origin} />,
  );
  const hydration = renderToStaticMarkup(
    <script
      id="studio-publication"
      type="application/json"
      dangerouslySetInnerHTML={{ __html: serialized(data) }}
    />,
  );
  const body = renderToString(
    <StaticRouter location={url.pathname + url.search}>
      <PublishedSnapshot data={data}>
        <PublicBody>{route(url.pathname)}</PublicBody>
      </PublishedSnapshot>
    </StaticRouter>,
  );
  // React includes high-priority image preload links ahead of its rendered content.
  const preloads = body.match(/^(?:<link\b[^>]*\/?>)*/)?.[0] ?? '';
  return template
    .replace(/<title>[\s\S]*?<\/title>/i, () => title)
    .replace(/<meta name="description"[^>]*>/i, () => description)
    .replace(/<link rel="canonical"[^>]*>/i, () => canonical)
    .replace(/<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/i, () => structured)
    .replace(/<script id="studio-publication"[^>]*>[\s\S]*?<\/script>/i, () => hydration)
    .replace(/<link rel="preload" as="image"[^>]*stationery[^>]*>/gi, '')
    .replace('</head>', () => preloads + '</head>')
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
      : '<!doctype html>' +
        renderToStaticMarkup(
          <html lang="en">
            <head>
              <meta charSet="utf-8" />
              <meta name="viewport" content="width=device-width, initial-scale=1" />
              <title>Studio temporarily unavailable</title>
            </head>
            <body>
              <main>
                <h1>Studio content is temporarily unavailable</h1>
                <p>Please try again in a moment.</p>
                <a href={url.pathname + url.search}>Try again</a>
                <p>
                  Contact the studio at <a href={'mailto:' + email}>{email}</a>.
                </p>
              </main>
            </body>
          </html>,
        );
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
    const html = render(template, url, data, env.WEB_ORIGIN || url.origin);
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
