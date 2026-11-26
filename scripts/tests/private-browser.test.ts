import { expect, test, vi } from 'vitest';
import { apiOrigin, gateway, webOrigin } from '../private-browser/gateway';
import webGateway from '../private-browser/web';
import webWorker from '../../apps/web/worker';
import { marketingPaths, documentAliases } from '../../e2e/marketing-routes';
import { sendEmail, type EmailMessage, type EmailOutcome } from '../../apps/api/src/services/email';
import type { Env } from '../../apps/api/src/env';

test.each([
  new Request('http://rebound.example.test:8793/admin/config'),
  new Request(apiOrigin + '/admin/config', { headers: { Host: 'rebound.example.test' } }),
  new Request(apiOrigin + '/admin/config', {
    headers: { Origin: 'https://unrelated.example.test' },
  }),
  new Request(apiOrigin + '/inquiries', { method: 'POST' }),
  new Request(apiOrigin + '/auth/google/start', { headers: { 'Sec-Fetch-Site': 'cross-site' } }),
  new Request(apiOrigin + '/auth/google/callback', { headers: { 'Sec-Fetch-Site': 'cross-site' } }),
])(
  'denies a nonlocal host or untrusted browser request without calling the API %#',
  async (request) => {
    const upstream = vi.fn(async () => new Response('Sensitive fixture'));
    const response = await gateway(request, apiOrigin, upstream);
    expect(response.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
  },
);

test('passes an authorized-origin request once without manufacturing an owner session or retrying', async () => {
  const request = new Request(apiOrigin + '/admin/config', {
    method: 'PUT',
    headers: {
      Origin: webOrigin,
      Authorization: 'Bearer synthetic-fixture',
      'Content-Type': 'application/json',
    },
    body: '{"fixture":true}',
  });
  const response = new Response('Unknown send outcome', { status: 504 });
  const upstream = vi.fn(async (forwarded: Request) => {
    expect(forwarded).toBe(request);
    expect(await forwarded.text()).toBe('{"fixture":true}');
    return response;
  });
  expect(await gateway(request, apiOrigin, upstream)).toBe(response);
  expect(upstream).toHaveBeenCalledTimes(1);
});

type Scope = { target: string; run: string };
type ClockStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
};
type Receiver = (message: EmailMessage) => void;
type Rehearsal = {
  setClock(scope: Scope, store: ClockStore, instant: string): Promise<void>;
  proofTime(scope: Scope, store: Pick<ClockStore, 'get'>): Promise<Date>;
  subscribe(scope: Scope, recipient: string, receiver: Receiver): () => void;
  send(scope: Scope, recipient: string, message: EmailMessage): Promise<EmailOutcome>;
};

async function rehearsalBoundary(): Promise<Rehearsal> {
  const modules = import.meta.glob<Rehearsal>('../private-browser/rehearsal-api.ts');
  const candidate = modules['../private-browser/rehearsal-api.ts'];
  if (candidate) return candidate();
  // Exercise 001's real time and delivery dependencies until the private entry point exists.
  const { productionRuntime } = await import('../../apps/api/src/services/runtime');
  return {
    setClock: async () => {},
    proofTime: async () => productionRuntime.now(),
    subscribe: () => () => {},
    send: (_scope, _recipient, message) =>
      sendEmail(
        {
          GOOGLE_CLIENT_ID: 'synthetic',
          GOOGLE_CLIENT_SECRET: 'synthetic',
          GMAIL_REFRESH_TOKEN: 'synthetic',
        } as Env,
        productionRuntime,
        message,
      ),
  };
}
function clockStorage(): ClockStore {
  const values = new Map<string, string>();
  return {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => {
      values.set(key, value);
    },
  };
}

const runA = { target: 'private-candidate', run: 'run-a' };
const runB = { ...runA, run: 'run-b' };
const targetB = { target: 'disposable-recovery', run: runA.run };

test('a fixed proof clock survives API replacement and runner restart at code and grant deadlines', async () => {
  const store = clockStorage();
  const clockReader = { get: store.get };
  const start = Date.UTC(2031, 4, 2, 8);
  const codeDeadline = start + 600000,
    grantDeadline = start + 30 * 86400000;
  let runner = await rehearsalBoundary();
  await runner.setClock(runA, store, new Date(start).toISOString());
  await runner.setClock(targetB, store, new Date(start + 1000).toISOString());
  await runner.setClock(runB, store, new Date(start + 2000).toISOString());
  vi.resetModules();
  const replacement = await rehearsalBoundary();
  // A new API instance has only the target, run and read binding, just as after deployment.
  const api = {
    async fetch(_request: Request) {
      const observed = (await replacement.proofTime(runA, clockReader)).getTime();
      return Response.json({
        observed,
        codeValid: observed < codeDeadline,
        grantValid: observed < grantDeadline,
      });
    },
  };
  const status = async () =>
    (await api.fetch(new Request('https://fixture.invalid/status'))).json() as Promise<{
      observed: number;
      codeValid: boolean;
      grantValid: boolean;
    }>;
  expect.soft((await status()).observed).toBe(start);
  vi.resetModules();
  runner = await rehearsalBoundary();
  for (const at of [codeDeadline - 1, codeDeadline, grantDeadline - 1, grantDeadline]) {
    await runner.setClock(runA, store, new Date(at).toISOString());
    const { observed, codeValid, grantValid } = await status();
    expect.soft(observed).toBe(at);
    expect.soft([codeValid, grantValid]).toEqual([at < codeDeadline, at < grantDeadline]);
  }
  expect.soft((await replacement.proofTime(targetB, clockReader)).getTime()).toBe(start + 1000);
  expect.soft((await replacement.proofTime(runB, clockReader)).getTime()).toBe(start + 2000);
  await expect(replacement.proofTime({ ...runA, run: 'missing' }, clockReader)).rejects.toThrow();
});

test.each(['production', 'live-mail'])(
  'the %s target excludes fixture clock controls',
  async (target) => {
    const boundary = await rehearsalBoundary(),
      store = clockStorage(),
      scope = { target, run: 'fixture' };
    await expect(boundary.setClock(scope, store, '2031-05-02T08:00:00.000Z')).rejects.toThrow();
    await expect(boundary.proofTime(scope, store)).rejects.toThrow();
  },
);

test('rehearsal delivery requires the subscribed run and synthetic recipient, with zero provider requests', async () => {
  const blocked = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', blocked);
  try {
    const boundary = await rehearsalBoundary();
    const recipient = 'fixture-a@example.invalid';
    const message = {
      from: 'studio@example.invalid',
      replyTo: 'studio@example.invalid',
      to: recipient,
      subject: 'Studio appointment',
      body: 'Synthetic rehearsal',
    };
    const received: EmailMessage[] = [],
      others: EmailMessage[] = [];
    const stop = boundary.subscribe(runA, recipient, (mail) => received.push(mail));
    const stopOther = boundary.subscribe(runB, 'fixture-b@example.invalid', (mail) =>
      others.push(mail),
    );
    try {
      expect.soft((await boundary.send(runA, recipient, message)).kind).toBe('accepted');
      expect.soft(received.length).toBe(1);
      expect.soft(received[0]?.body === message.body).toBe(true);
      for (const [scope, to] of [
        [runB, recipient],
        [targetB, recipient],
        [runA, 'other@example.invalid'],
      ] as const)
        expect
          .soft((await boundary.send(scope, recipient, { ...message, to })).kind)
          .toBe('not_sent');
      expect.soft(others.length).toBe(0);
      expect.soft(received.length).toBe(1);
    } finally {
      stop();
      stopOther();
    }
    expect.soft((await boundary.send(runA, recipient, message)).kind).toBe('not_sent');
    expect(blocked).toHaveBeenCalledTimes(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('passes the Google callback only as a top-level GET navigation without consuming its redirect', async () => {
  const request = new Request(apiOrigin + '/auth/google/callback?state=synthetic&code=synthetic', {
    headers: {
      'Sec-Fetch-Site': 'cross-site',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Dest': 'document',
    },
  });
  const response = new Response(null, {
    status: 302,
    headers: { Location: webOrigin + '/admin/callback#code=synthetic' },
  });
  const upstream = vi.fn(async () => response);
  expect(await gateway(request, apiOrigin, upstream)).toBe(response);
  expect(upstream).toHaveBeenCalledOnce();
});

test('serves a local web navigation and API preflight without bypassing API CORS', async () => {
  const upstream = vi.fn(async () => new Response(null, { status: 204 }));
  expect((await gateway(new Request(webOrigin + '/admin/login'), webOrigin, upstream)).status).toBe(
    204,
  );
  const preflight = new Request(apiOrigin + '/admin/config', {
    method: 'OPTIONS',
    headers: { Origin: webOrigin, 'Access-Control-Request-Method': 'PUT' },
  });
  const response = await gateway(preflight, apiOrigin, upstream);
  expect(response.status).toBe(204);
  expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
});

test.each(['/q/fixture', '/admin/callback'])(
  'allows top-level navigation to %s from mail or Google without allowing cross-site API reads',
  async (path) => {
    const headers = {
      'Sec-Fetch-Site': 'cross-site',
      'Sec-Fetch-Mode': 'navigate',
      'Sec-Fetch-Dest': 'document',
    };
    const upstream = vi.fn(async () => new Response('Application shell'));
    expect(
      (await gateway(new Request(webOrigin + path, { headers }), webOrigin, upstream)).status,
    ).toBe(200);
    expect(
      (await gateway(new Request(apiOrigin + '/admin/config', { headers }), apiOrigin, upstream))
        .status,
    ).toBe(403);
    expect(
      (
        await gateway(
          new Request(webOrigin + path, { headers: { ...headers, 'Sec-Fetch-Mode': 'cors' } }),
          webOrigin,
          upstream,
        )
      ).status,
    ).toBe(403);
    expect(upstream).toHaveBeenCalledOnce();
  },
);

test.each(['GET', 'HEAD'])(
  'private rehearsal sends every authorized %s document through the web Worker',
  async (method) => {
    const assetReads: string[] = [];
    const assets = {
      fetch: async (request: Request) => {
        const path = new URL(request.url).pathname;
        assetReads.push(path);
        if (path === '/security-policy.json') return Response.json({});
        return new Response(method === 'GET' ? 'Prerendered ' + path : null);
      },
    };
    const bindings = { ASSETS: assets, API_ORIGIN: apiOrigin } as unknown as PrivateBrowserWebEnv;
    const fetchGateway = (request: Request, env: PrivateBrowserWebEnv) =>
      webGateway.fetch(request as Parameters<typeof webGateway.fetch>[0], env);
    const dispatch = vi.spyOn(webWorker, 'fetch');
    try {
      for (const path of marketingPaths) {
        dispatch.mockClear();
        assetReads.length = 0;
        const document = await fetchGateway(new Request(webOrigin + path, { method }), bindings);
        expect.soft(dispatch.mock.calls.length).toBe(1);
        expect.soft(assetReads).toContain(path);
        expect.soft(document.status).toBe(200);
        expect.soft(await document.text()).toBe(method === 'HEAD' ? '' : 'Prerendered ' + path);
        for (const alias of documentAliases(path)) {
          const url = webOrigin + alias + '?filter=family';
          const redirect = await fetchGateway(new Request(url, { method }), bindings);
          expect.soft([301, 302, 307, 308]).toContain(redirect.status);
          expect
            .soft(new URL(redirect.headers.get('Location') ?? '/absent', url).href)
            .toBe(webOrigin + path + '?filter=family');
        }
      }
      dispatch.mockClear();
      expect(
        (await fetchGateway(new Request(webOrigin + '/assets/studio.webp', { method }), bindings))
          .status,
      ).toBe(200);
      expect(dispatch).not.toHaveBeenCalled();
      const privateResponse = await fetchGateway(
        new Request(webOrigin + '/s/fixture', { method }),
        bindings,
      );
      expect.soft(privateResponse.headers.get('Cache-Control')).toBe('no-store');
      expect.soft(privateResponse.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      dispatch.mockClear();
      const rejected = await fetchGateway(
        new Request(webOrigin + '/portfolio', {
          method,
          headers: { Origin: 'https://unrelated.example.invalid' },
        }),
        bindings,
      );
      expect(rejected.status).toBe(403);
      expect(dispatch).not.toHaveBeenCalled();
    } finally {
      dispatch.mockRestore();
    }
  },
);
