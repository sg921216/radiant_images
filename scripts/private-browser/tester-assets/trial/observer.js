/* global self, URL, fetch, caches, Response, Headers */
// A tester operates the ordinary Contact page. This observer only handles that
// document and its first-party API requests. The verification widget runs normally.
const config = new URL(self.location.href).searchParams;
const apiOrigin = config.get('api');
const webVersion = config.get('version');
const metadata = 'radiant-t071-' + webVersion;
const local = (path) => new URL('/trial/' + path, self.location.origin).href;
const trialDocument = (url) =>
  url.origin === self.location.origin &&
  url.pathname === '/contact' &&
  url.searchParams.get('trial') === config.get('run');

self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
async function confirm(cache, key) {
  const entry = await cache.match(key);
  if (!entry) return;
  const response = await fetch(local('observed'), {
    method: 'POST',
    credentials: 'same-origin',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: await entry.text(),
  });
  if (response.status === 204) await cache.delete(key);
}
self.addEventListener('message', (event) => {
  if (
    event.data !== 'retry-observations' ||
    !event.source?.url ||
    new URL(event.source.url).origin !== self.location.origin
  )
    return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(metadata);
      for (const key of await cache.keys())
        if (new URL(key.url).pathname.startsWith('/trial/ack/'))
          await confirm(cache, key).catch(() => {});
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const r = event.request,
    url = new URL(r.url);
  if (r.mode === 'navigate' && r.destination === 'document' && trialDocument(url)) {
    event.respondWith(
      (async () => {
        const response = await fetch(r);
        const version = response.headers.get('X-Trial-Web-Version'),
          ticket = response.headers.get('X-Trial-Page');
        if (
          response.status === 200 &&
          version === webVersion &&
          ticket &&
          event.resultingClientId
        ) {
          const cache = await caches.open(metadata);
          await cache.put(
            local('doc/' + event.resultingClientId),
            Response.json({ version, ticket }),
          );
        }
        return response;
      })(),
    );
    return;
  }
  if (url.origin !== apiOrigin) return;
  if (r.method === 'GET' && ['/public/v1/bootstrap', '/public/bootstrap'].includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const client = await self.clients.get(event.clientId);
        return client && trialDocument(new URL(client.url))
          ? fetch(r, { credentials: 'include' })
          : fetch(r);
      })(),
    );
    return;
  }
  if (r.method !== 'POST' || url.pathname !== '/inquiries') return;
  const startedAt = new Date().toISOString();
  // Keep the acknowledgement alive if the visitor immediately closes Contact.
  let finished;
  event.waitUntil(
    new Promise((resolve) => {
      finished = resolve;
    }),
  );
  event.respondWith(
    (async () => {
      let ack;
      try {
        const client = await self.clients.get(event.clientId);
        if (!client || !trialDocument(new URL(client.url))) return fetch(r);
        const cache = await caches.open(metadata);
        const entry = await cache.match(local('doc/' + event.clientId));
        if (client.frameType !== 'top-level' || !entry) return new Response(null, { status: 409 });
        const document = await entry.json(),
          headers = new Headers(r.headers);
        headers.set('X-Trial-Page', document.ticket + ' ' + startedAt);
        const response = await fetch(r, { credentials: 'include', headers, redirect: 'error' });
        const requestId = response.headers.get('X-Request-Id'),
          caseId = response.headers.get('X-Trial-Case');
        if (response.status === 202 && requestId && caseId) {
          const key = local('ack/' + requestId);
          await cache.put(
            key,
            Response.json({ requestId, caseId, webVersion: document.version, startedAt }),
          );
          ack = confirm(cache, key).catch(() => {});
        }
        return response;
      } finally {
        Promise.resolve(ack).finally(finished);
      }
    })(),
  );
});
