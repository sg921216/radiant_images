import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { launchStack as launch } from '../scripts/e2e-server';
import fixture from './fixtures/recovered-publication.json' with { type: 'json' };
const testHeader = { 'X-Synthetic-Test': 'local-only' };
type Stack = Awaited<ReturnType<typeof launch>>;
const test = base.extend<{ stacks: [Stack, Stack] }>({
  stacks: [
    async ({ playwright: _playwright }, use) => {
      const first = await launch();
      try {
        const second = await launch();
        try {
          await use([first, second]);
        } finally {
          await second.stop();
        }
      } finally {
        await first.stop();
      }
    },
    { timeout: 180000 },
  ],
});
async function seed(stack: Stack, context: BrowserContext, index: number) {
  const send = (path: string, data?: object) =>
    context.request.post(stack.api + path, { headers: testHeader, ...(data ? { data } : {}) });
  expect((await send('/__test/reset')).ok()).toBe(true);
  const now = ['2027-01-01T12:00:00.000Z', '2028-02-02T12:00:00.000Z'][index]!;
  expect((await send('/__test/control', { now })).ok()).toBe(true);
  const setup = await send('/__test/performance');
  expect(setup.ok()).toBe(true);
  const { clientId: seedId, ownerToken } = (await setup.json()) as {
    clientId: string;
    ownerToken: string;
  };
  const headers = { Authorization: 'Bearer ' + ownerToken };
  const marker = ['Synthetic north studio', 'Synthetic south studio'][index]!;
  const seedRecord = await context.request.get(stack.api + '/admin/clients/' + seedId, { headers });
  expect(seedRecord.ok()).toBe(true);
  const inherited = await seedRecord.json();
  const added = await context.request.post(stack.api + '/admin/clients', {
    headers,
    data: {
      firstName: 'Studio',
      lastName: index === 0 ? 'North' : 'South',
      email: 'studio-' + index + '@example.invalid',
      sessionTypeId: inherited.sessionTypeId,
    },
  });
  expect(added.status()).toBe(201);
  const { id: clientId } = (await added.json()) as { id: string };
  const photo = index === 0 ? fixture.photos.withdrawn : fixture.photos.approved;
  const multipart = Object.fromEntries(
    Object.entries(photo.webp).map(([name, value]) => [
      name,
      { name: name + '.webp', mimeType: 'image/webp', buffer: Buffer.from(value, 'base64') },
    ]),
  );
  const upload = await context.request.post(stack.api + '/__test/fixture-image', {
    headers: testHeader,
    multipart: {
      ...multipart,
      id: photo.id,
      metadata: JSON.stringify({
        tag: 'family',
        altText: marker,
        width: 3,
        height: 3,
        originalMime: 'image/webp',
        originalBytes: Buffer.from(photo.webp.full, 'base64').length,
      }),
    },
  });
  expect(upload.ok()).toBe(true);
  const mail = await context.request.post(stack.api + '/admin/clients/' + clientId + '/emails', {
    headers,
    data: { subject: marker, body: marker },
  });
  expect(mail.status()).toBe(201);
  const mailbox = await context.request.get(stack.api + '/__test/messages', {
    headers: testHeader,
  });
  const messages = (await mailbox.json()).messages as string[];
  expect(messages).toHaveLength(1);
  const mime = Buffer.from(JSON.parse(messages[0]!).raw, 'base64url').toString();
  expect(Buffer.from(mime.split('\r\n\r\n')[1]!, 'base64').toString() === marker).toBe(true);
  const clock = await context.request.get(stack.api + '/__test/clock', { headers: testHeader });
  expect((await clock.json()).now).toBe(now);
  return { now, headers, clientId, marker, photo };
}
async function observe(stack: Stack, peer: Stack, page: Page, marker: string, other: string) {
  // Request interception disables the HTTP cache. Require an actual bootstrap response on every visit.
  const read = page.waitForResponse(
    (res) =>
      new URL(res.url()).origin === stack.api &&
      /^\/public\/(?:v1\/)?bootstrap$/.test(new URL(res.url()).pathname) &&
      res.status() === 200,
  );
  const [navigation, bootstrap] = await Promise.all([page.goto(stack.web + '/portfolio'), read]);
  expect(navigation?.ok()).toBe(true);
  expect(bootstrap.fromServiceWorker()).toBe(false);
  const connect = (await navigation?.headerValue('Content-Security-Policy'))
    ?.split(';')
    .find((part) => part.trim().startsWith('connect-src '))
    ?.trim()
    .split(/\s+/);
  expect(connect).toContain(stack.api);
  expect(connect).not.toContain(peer.api);
  await expect(page.getByRole('img', { name: marker, exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: other, exact: true })).toHaveCount(0);
  return { web: new URL(navigation!.url()).origin, api: new URL(bootstrap.url()).origin };
}
test('an application worker keeps its data and React publication after peer reset and shutdown', async ({
  browser,
  stacks,
}) => {
  test.setTimeout(200000);
  const [left, right] = stacks;
  await Promise.all(stacks.map((stack) => stack.ready()));
  expect(new Set([left.web, left.api, right.web, right.api]).size).toBe(4);
  const a = await browser.newContext({ serviceWorkers: 'block' }),
    b = await browser.newContext({ serviceWorkers: 'block' });
  try {
    await Promise.all([a, b].map((context) => context.route('**/*', (route) => route.continue())));
    const [one, two] = await Promise.all([seed(left, a, 0), seed(right, b, 1)]);
    const [p, q] = await Promise.all([a.newPage(), b.newPage()]);
    const initial = await Promise.all([
      observe(left, right, p, one.marker, two.marker),
      observe(right, left, q, two.marker, one.marker),
    ]);
    async function checkSurvivor() {
      const origins = await observe(right, left, q, two.marker, one.marker);
      const detail = await b.request.get(right.api + '/admin/clients/' + two.clientId, {
        headers: two.headers,
      });
      expect(detail.status()).toBe(200);
      expect((await detail.json()).id).toBe(two.clientId);
      expect(
        (
          await b.request.get(right.api + '/admin/clients/' + one.clientId, {
            headers: two.headers,
          })
        ).status(),
      ).toBe(404);
      const image = await b.request.get(right.api + '/images/' + two.photo.id + '/full');
      expect(image.status()).toBe(200);
      expect((await image.body()).equals(Buffer.from(two.photo.webp.full, 'base64'))).toBe(true);
      const clock = await b.request.get(right.api + '/__test/clock', { headers: testHeader });
      expect((await clock.json()).now).toBe(two.now);
      const mailbox = await b.request.get(right.api + '/__test/messages', { headers: testHeader });
      const { messages } = (await mailbox.json()) as { messages: string[] };
      expect(messages.length).toBe(1);
      const mime = Buffer.from(JSON.parse(messages[0]!).raw, 'base64url').toString();
      const body = Buffer.from(mime.split('\r\n\r\n')[1]!, 'base64').toString();
      expect(body === two.marker && !body.includes(one.marker)).toBe(true);
      return origins;
    }
    expect((await a.request.post(left.api + '/__test/reset', { headers: testHeader })).ok()).toBe(
      true,
    );
    expect(
      (await (await a.request.get(left.api + '/__test/messages', { headers: testHeader })).json())
        .count,
    ).toBe(0);
    const afterReset = await test.step('Surviving browser reads after peer reset', checkSurvivor);
    await left.stop();
    const afterShutdown = await test.step(
      'Surviving browser reads after peer shutdown',
      checkSurvivor,
    );
    await test.info().attach('browser-origins.json', {
      contentType: 'application/json',
      body: Buffer.from(JSON.stringify({ initial, afterReset, afterShutdown })),
    });
    // The opt-in rehearsal checks a full retry after both stacks have been exercised.
    if (process.env.RI_ISOLATION_RETRY === '1')
      expect(test.info().retry, 'Controlled worker-isolation retry').toBe(1);
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
});
