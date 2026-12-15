import { createRemoteJWKSet, jwtVerify } from 'jose';
import { testerCases, type TesterTarget } from '../../scripts/live-mail-trial-tester';
import { matchesTrialForm, trialExample } from '../../scripts/private-browser/inquiry-cases';

export type TesterEnv = TesterTarget & {
  ACCESS_ISSUER: string;
  ACCESS_AUDIENCE: string;
  TESTER_EMAIL: string;
  ASSETS: Pick<Fetcher, 'fetch'>;
};

const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
async function authenticated(request: Request, env: TesterEnv) {
  const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!assertion || !env.ACCESS_AUDIENCE || !env.TESTER_EMAIL) return false;
  const keyUrl = new URL('/cdn-cgi/access/certs', env.ACCESS_ISSUER);
  if (keyUrl.protocol !== 'https:' || !keyUrl.hostname.endsWith('.cloudflareaccess.com'))
    return false;
  let jwks = keys.get(keyUrl.href);
  if (!jwks) {
    jwks = createRemoteJWKSet(keyUrl);
    keys.set(keyUrl.href, jwks);
  }
  try {
    const { payload } = await jwtVerify(assertion, jwks, {
      algorithms: ['RS256'],
      issuer: env.ACCESS_ISSUER,
      audience: env.ACCESS_AUDIENCE,
      requiredClaims: ['exp', 'sub', 'email'],
    });
    return (
      typeof payload.email === 'string' &&
      payload.email.toLowerCase() === env.TESTER_EMAIL.toLowerCase()
    );
  } catch {
    return false;
  }
}

function page(body: string, apiOrigin: string) {
  return new Response(
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Private inquiry trial</title><main><h1>Private inquiry trial</h1>' +
      body +
      '</main></html>',
    {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'strict-origin',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'self'; worker-src 'self'; connect-src 'self' " +
          apiOrigin +
          "; style-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      },
    },
  );
}

function denied(status = 403) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
}
function incoming(request: Request) {
  const headers = new Headers();
  for (const key of ['Accept', 'Content-Type', 'Origin', 'CF-Connecting-IP']) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  return new Request(request, { headers, redirect: 'manual' });
}
function cors(response: Response, env: TesterEnv, caseId?: string) {
  const headers = new Headers(response.headers);
  headers.delete('Set-Cookie');
  headers.set('Access-Control-Allow-Origin', env.WEB_ORIGIN);
  headers.set('Access-Control-Allow-Credentials', 'true');
  headers.set('Access-Control-Expose-Headers', 'X-Request-Id, X-Trial-Case');
  headers.set('Cache-Control', 'no-store');
  if (caseId) headers.set('X-Trial-Case', caseId);
  return new Response(response.body, { status: response.status, headers });
}
export async function testerRequest(request: Request, env: TesterEnv) {
  const url = new URL(request.url);
  const side = url.origin === env.API_ORIGIN ? 'api' : 'web';
  const get = request.method === 'GET';
  const post = request.method === 'POST';
  if (post && request.headers.get('Origin') !== env.WEB_ORIGIN) return denied();
  const path = url.pathname;
  if (
    side === 'api' &&
    get &&
    path === '/trial/ready' &&
    request.headers.get('Origin') === env.WEB_ORIGIN
  ) {
    await env.RECOVERY.put(
      'live-mail-trials/live-mail-trial/tester-access/' + env.TRIAL_RUN_ID + '/api',
      JSON.stringify({ at: new Date().toISOString() }),
    );
    return cors(Response.json({ ready: true }), env);
  }
  if (get && ['/', '/trial', '/trial/session'].includes(path)) {
    await env.RECOVERY.put(
      'live-mail-trials/live-mail-trial/tester-access/' + env.TRIAL_RUN_ID + '/' + side,
      JSON.stringify({ at: new Date().toISOString() }),
    );
    if (side === 'api') return Response.redirect(env.WEB_ORIGIN + '/trial?connected=1', 303);
    return page(
      '<p><a href="' +
        env.API_ORIGIN +
        '/trial/session">Connect the trial API</a></p><p id="progress" role="status">Checking trial status…</p><section id="case" hidden><p>Check every listed field. Leave unlisted optional fields empty.</p><ul id="case-fields"></ul><form method="post" action="/trial/open" target="_blank" rel="noopener"><input type="hidden" name="id"><button type="submit">Open Contact for this case</button></form></section><p>Keep each original email for the local mailbox check.</p><script src="/trial/steps.js" defer></script>',
      env.API_ORIGIN,
    );
  }
  if (side === 'web' && get && ['/trial/observer.js', '/trial/steps.js'].includes(path)) {
    const file = await env.ASSETS.fetch(new Request(new URL(path, env.WEB_ORIGIN)));
    if (file.status !== 200) return denied(404);
    const headers = new Headers({
      'Content-Type': 'text/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Service-Worker-Allowed': '/contact',
    });
    return new Response(file.body, { headers });
  }
  if (
    side === 'web' &&
    get &&
    (path === '/contact' ||
      /^\/assets\/[\w.-]+$/.test(path) ||
      /^\/(lavender-sprig|stationery-(480|960))\.webp$/.test(path))
  ) {
    const res = await env.WEB.fetch(incoming(request));
    if (path === '/contact') {
      const cases = await testerCases(env);
      if (
        res.status !== 200 ||
        res.headers.get('X-Trial-Web-Version') !== cases.plan.artifacts.webVersion
      )
        return denied(503);
      if (
        request.headers.get('Sec-Fetch-Mode') === 'navigate' &&
        ['document', 'empty'].includes(request.headers.get('Sec-Fetch-Dest') ?? '') &&
        url.searchParams.get('trial') === env.TRIAL_RUN_ID
      ) {
        const ticket = await cases.pageTicket();
        const headers = new Headers(res.headers);
        headers.set('Cache-Control', 'no-store');
        if (ticket) headers.set('X-Trial-Page', ticket);
        return new Response(res.body, { status: res.status, headers });
      }
    }
    return res;
  }
  if (side === 'api' && get && ['/public/v1/bootstrap', '/public/bootstrap'].includes(path)) {
    const publication = await env.API.fetch(new URL(path, env.API_ORIGIN), {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
    });
    return cors(publication, env);
  }
  const cases = await testerCases(env);
  if (side === 'web' && get && path === '/trial/status') {
    const state = await cases.status();
    return Response.json(
      {
        ...state,
        example: state.next ? trialExample(state.next) : null,
        apiOrigin: env.API_ORIGIN,
        runId: env.TRIAL_RUN_ID,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
  if (side === 'web' && post && path === '/trial/open') {
    const id = (await request.formData()).get('id');
    if (typeof id !== 'string') return denied();
    await cases.prepare(id);
    return Response.redirect(
      env.WEB_ORIGIN + '/contact?trial=' + encodeURIComponent(env.TRIAL_RUN_ID),
      303,
    );
  }
  if (side === 'web' && post && path === '/trial/observed') {
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return denied();
    await cases.observed(await request.json());
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  }
  if (side === 'api' && post && path === '/inquiries') {
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return denied();
    const fields = await request.clone().json<Record<string, unknown>>();
    if (
      !fields ||
      typeof fields.firstName !== 'string' ||
      !matchesTrialForm(fields.firstName, fields)
    )
      return cors(denied(400), env);
    const response = await cases.submit(
      fields.firstName,
      incoming(request),
      request.headers.get('X-Trial-Page') ?? '',
    );
    return cors(response, env, fields.firstName);
  }
  return denied(404);
}
export default {
  async fetch(request: Request, env: TesterEnv) {
    if (
      ![env.WEB_ORIGIN, env.API_ORIGIN].includes(new URL(request.url).origin) ||
      !(await authenticated(request, env))
    )
      return denied();
    try {
      return await testerRequest(request, env);
    } catch {
      return cors(denied(409), env);
    }
  },
} satisfies ExportedHandler<TesterEnv>;
