import type { APIRequestContext, APIResponse, Page, Response } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from './fixtures';
import {
  apiOrigin,
  control,
  sentCount,
  signInOwner,
  syntheticSessionCode,
  webOrigin,
} from './providers';

const baseTime = Date.parse('2026-11-13T12:00:00.000Z');
const day = 86400000;
const requestCode = /request.*code|send.*code|email.*code/i;
const forget = /forget this browser/i;
type OwnerView = {
  linkState: 'private' | 'shared' | 'replacement_required';
  sharingEnabled: boolean;
  message: string;
  verificationAddress: string;
  sharingRevision: string;
  otherClientCount: number;
  shareUrl: string | null;
};
type Share = { id: string; path: string; firstName: string; email: string; message: string };

async function owner<T>(page: Page, path: string, method = 'GET', body?: unknown): Promise<T> {
  return page.evaluate(
    async ({ url, method, body }): Promise<T> => {
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + sessionStorage.getItem('radiant.owner'),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (!response.ok) {
        const operation =
          method === 'GET' && url.endsWith('/session-share')
            ? 'Owner sharing read'
            : 'Owner fixture operation';
        throw new Error(operation + ' returned HTTP ' + response.status);
      }
      if (response.status === 204 && method === 'DELETE') return undefined as T;
      return response.json<T>();
    },
    { url: apiOrigin() + '/admin/clients' + path, method, body },
  );
}
const read = (p: Page, id: string) => owner<OwnerView>(p, '/' + id + '/session-share');
async function details(p: Page, id: string, message: string, recipientEmail: string | null = null) {
  const v = await read(p, id);
  await owner(p, '/' + id + '/session-details', 'PUT', {
    message,
    recipientEmail,
    expectedRevision: v.sharingRevision,
  });
}
async function shareRecord(
  p: Page,
  firstName: string,
  recipient: string | null = null,
): Promise<Share> {
  const email = firstName.toLowerCase() + '@example.invalid';
  const message = 'Session for ' + firstName;
  const { id } = await owner<{ id: string }>(p, '', 'POST', {
    firstName,
    lastName: 'Fixture',
    email,
    phone: null,
    sessionDate: null,
    sessionTypeId: '01K00000000000000000000003',
    notes: 'Owner-only scheduling note',
  });
  await details(p, id, message, recipient);
  return { id, firstName, email: recipient ?? email, message, path: await confirmShare(p, id) };
}
async function confirmShare(p: Page, id: string) {
  const v = await read(p, id);
  const result = await owner<OwnerView>(p, '/' + id + '/session-share', 'PUT', {
    shared: true,
    addressConfirmed: true,
    confirmedAddress: v.verificationAddress,
    reviewedOtherClientCount: v.otherClientCount,
    expectedRevision: v.sharingRevision,
  });
  if (!result.shareUrl || new URL(result.shareUrl).origin !== webOrigin())
    throw new Error('Expected a link on the synthetic web origin');
  return new URL(result.shareUrl).pathname;
}
async function setup(p: Page, r: APIRequestContext) {
  await control(r, { now: new Date(baseTime).toISOString(), sharingEnabled: true });
  await signInOwner(p, r);
}
async function revoke(p: Page, id: string) {
  const v = await read(p, id);
  await owner(p, '/' + id + '/session-share', 'PUT', {
    shared: false,
    expectedRevision: v.sharingRevision,
  });
}
async function open(p: Page, path: string) {
  await p.goto(webOrigin());
  await p.evaluate((value) => location.assign(value), path);
  await p.waitForURL((url) => url.pathname === path);
}
async function has(p: Page, text: string) {
  return p.evaluate((marker) => document.body.innerText.includes(marker), text);
}
async function noSummary(p: Page, s: Share) {
  expect(await has(p, s.firstName)).toBe(false);
  expect(await has(p, s.message)).toBe(false);
}
async function enter(p: Page, r: APIRequestContext, s: Share) {
  const field = p.getByRole('textbox', { name: /code/i });
  await field.fill(await syntheticSessionCode(r, s.email));
  await p.getByRole('button', { name: /^verify|confirm code/i }).click();
}
async function verify(p: Page, r: APIRequestContext, s: Share) {
  await p.bringToFront();
  const delivery = p.waitForResponse(
    (res) => res.url() === apiOrigin() + '/client-session/request-code',
  );
  await p.getByRole('button', { name: requestCode }).click();
  expect((await delivery).status()).toBe(202);
  const result = p.waitForResponse((res) => res.url() === apiOrigin() + '/client-session/verify');
  await enter(p, r, s);
  const res = await result;
  expect(res.status()).toBe(200);
  const data = await res.json();
  expect(Object.keys(data.summary ?? {}).sort()).toEqual([
    'firstName',
    'message',
    'sessionDate',
    'sessionType',
  ]);
  expect((await res.headerValue('cache-control'))?.includes('no-store')).toBe(true);
  expect(await res.headerValue('referrer-policy')).toBe('no-referrer');
  expect(await res.headerValue('x-robots-tag')).toBe('noindex, nofollow');
  await expect.poll(() => has(p, s.message)).toBe(true);
  expect(await has(p, 'Owner-only scheduling note')).toBe(false);
  return data.expiresAt as string;
}

test('verified browsers disclose only their own four fields and retain a code after a refused resend', async ({
  browser,
  page,
  request,
}) => {
  await setup(page, request);
  const a = await shareRecord(page, 'Juniper'),
    b = await shareRecord(page, 'Cedar');
  await using firstContext = await browser.newContext();
  await using secondContext = await browser.newContext();
  const first = await firstContext.newPage();
  const second = await secondContext.newPage();
  const grants: string[] = [];
  for (const [visitor, share] of [
    [first, a],
    [second, b],
  ] as const) {
    await open(visitor, share.path);
    const button = visitor.getByRole('button', { name: requestCode });
    await expect(button).toBeVisible();
    await visitor.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await visitor.keyboard.press('Enter');
    await expect(visitor.getByRole('status')).toContainText('newest');
    const before = await sentCount(request);
    const refused = visitor.waitForResponse(
      (r) => r.url() === apiOrigin() + '/client-session/request-code' && r.status() === 429,
    );
    await button.click();
    await refused;
    const authorized = visitor.waitForResponse(
      (r) => r.url() === apiOrigin() + '/client-session/verify' && r.status() === 200,
    );
    await enter(visitor, request, share);
    grants.push((await (await authorized).json()).rememberedAccess);
    await expect.poll(() => has(visitor, share.message)).toBe(true);
    expect(await sentCount(request)).toBe(before);
    const result = await new AxeBuilder({ page: visitor })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(result.violations.map((v) => v.id)).toEqual([]);
    expect(
      await visitor.evaluate(
        ({ name, message, path }) => {
          const stored = JSON.stringify([
            Object.entries(localStorage),
            Object.entries(sessionStorage),
            history.state,
          ]);
          return [name, message, path.slice(3)].every((marker) => !stored.includes(marker));
        },
        { name: share.firstName, message: share.message, path: share.path },
      ),
    ).toBe(true);
  }
  for (const [index, share] of [a, b].entries()) {
    const visitor = index === 0 ? first : second;
    for (const own of [false, true]) {
      expect(
        await visitor.evaluate(
          async ({ api, token, grant, own, message }) => {
            const r = await fetch(api + '/client-session/view', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token, rememberedAccess: grant }),
            });
            const data = (await r.json()) as { status: string; summary: Record<string, string> };
            return (
              r.ok &&
              (own
                ? data.status === 'verified' &&
                  data.summary.message === message &&
                  Object.keys(data.summary).sort().join(',') ===
                    'firstName,message,sessionDate,sessionType'
                : JSON.stringify(data) === JSON.stringify({ status: 'verification_required' }))
            );
          },
          {
            api: apiOrigin(),
            token: share.path.slice(3),
            grant: grants[own ? index : 1 - index]!,
            own,
            message: share.message,
          },
        ),
      ).toBe(true);
    }
  }
});
async function suspend(r: APIRequestContext, on: boolean) {
  await control(r, { sharingEnabled: !on });
}
async function setTime(r: APIRequestContext, ms: number) {
  await control(r, { now: new Date(ms).toISOString() });
}

test('an unknown session offers local Forget without sending a message', async ({
  page,
  request,
}) => {
  const count = await sentCount(request);
  await open(page, '/s/' + '0'.repeat(64));
  await page.getByRole('button', { name: forget }).click({ timeout: 5000 });
  await expect.poll(() => page.getByRole('status').count()).toBeGreaterThan(0);
  expect(await sentCount(request)).toBe(count);
});

test('two shares retain separate summaries across edits, revocation and a forwarded link', async ({
  page,
  request,
  browser,
  context,
}) => {
  await setup(page, request);
  const a = await shareRecord(page, 'Juniper'),
    b = await shareRecord(page, 'Cedar');
  const first = await context.newPage(),
    second = await browser.newPage(),
    forwarded = await browser.newPage();
  try {
    const n = await sentCount(request);
    await request.get(webOrigin() + a.path, { headers: { Purpose: 'prefetch' } });
    await open(first, a.path);
    await open(second, b.path);
    await open(forwarded, a.path);
    expect(await sentCount(request)).toBe(n);
    await verify(first, request, a);
    await verify(second, request, b);
    await noSummary(forwarded, a);
    await noSummary(first, b);
    await noSummary(second, a);
    for (const [visitor, other, own] of [
      [first, b, a],
      [second, a, b],
    ] as const) {
      await open(visitor, other.path);
      await expect(visitor.getByRole('button', { name: requestCode })).toBeVisible();
      await noSummary(visitor, other);
      await open(visitor, own.path);
      await expect.poll(() => has(visitor, own.message)).toBe(true);
    }
    await details(page, a.id, 'Updated session message');
    await first.reload();
    await expect.poll(() => has(first, 'Updated session message')).toBe(true);
    await revoke(page, a.id);
    await first.reload();
    await expect(first.getByRole('button', { name: forget })).toBeVisible();
    await noSummary(first, a);
    await second.reload();
    await expect.poll(() => has(second, b.message)).toBe(true);
    expect(await sentCount(request)).toBe(n + 2);
    await owner(page, '/' + b.id, 'DELETE');
    await second.reload();
    await expect(second.getByRole('button', { name: forget })).toBeVisible();
    await noSummary(second, b);
  } finally {
    await second.close();
    await forwarded.close();
  }
});

test('Forget on one of two links in the same browser preserves the other grant deadline', async ({
  page,
  request,
  context,
}) => {
  await setup(page, request);
  const a = await shareRecord(page, 'Juniper'),
    b = await shareRecord(page, 'Cedar');
  const x = await context.newPage(),
    y = await context.newPage();
  await open(x, a.path);
  await verify(x, request, a);
  await open(y, b.path);
  const deadline = await verify(y, request, b);
  const count = await sentCount(request);
  await x.bringToFront();
  await x.getByRole('button', { name: forget }).click();
  await expect(x.getByRole('status')).toHaveText(/cleared/i);
  await x.reload();
  await expect(x.getByRole('button', { name: requestCode })).toBeVisible();
  await noSummary(x, a);
  const pending = y.waitForResponse((res) => res.url() === apiOrigin() + '/client-session/view');
  await y.reload();
  const data = await (await pending).json();
  expect(data.expiresAt === deadline).toBe(true);
  await expect.poll(() => has(y, b.message)).toBe(true);
  expect(await sentCount(request)).toBe(count);
});

test('only the browser that forgot a suspended share requires fresh verification after resume', async ({
  page,
  request,
  context,
  browser,
}) => {
  await setup(page, request);
  const s = await shareRecord(page, 'Juniper');
  const first = await context.newPage(),
    sibling = await context.newPage(),
    other = await browser.newPage();
  try {
    await open(first, s.path);
    await verify(first, request, s);
    await setTime(request, baseTime + 60000);
    await open(other, s.path);
    await verify(other, request, s);
    const count = await sentCount(request);
    await suspend(request, true);
    await open(sibling, s.path);
    await sibling.getByRole('button', { name: forget }).click();
    await noSummary(sibling, s);
    await suspend(request, false);
    for (const p of [first, sibling]) {
      await p.reload();
      await expect(p.getByRole('button', { name: requestCode })).toBeVisible();
      await noSummary(p, s);
    }
    await other.reload();
    await expect.poll(() => has(other, s.message)).toBe(true);
    expect(await sentCount(request)).toBe(count);
  } finally {
    await other.close();
  }
});

test('wire and page JavaScript see the same Retry-After on a real throttled request from Home', async ({
  page,
  request,
  context,
}) => {
  await setup(page, request);
  const s = await shareRecord(page, 'Juniper');
  const home = await context.newPage();
  await home.goto(webOrigin());
  const ask = () =>
    home.evaluate(
      async ({ url, path }) => {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: path.slice(3) }),
        });
        return { status: response.status, wait: response.headers.get('Retry-After') };
      },
      { url: apiOrigin() + '/client-session/request-code', path: s.path },
    );
  expect((await ask()).status).toBe(202);
  const wire = home.waitForResponse(
    (response) =>
      response.url() === apiOrigin() + '/client-session/request-code' && response.status() === 429,
  );
  const result = await ask();
  expect(result.status).toBe(429);
  const header = await (await wire).headerValue('retry-after');
  expect(header !== null && Number(header) > 0).toBe(true);
  expect({
    wireSeconds: Number(header),
    browserSeconds: result.wait === null ? null : Number(result.wait),
  }).toEqual({ wireSeconds: Number(header), browserSeconds: Number(header) });
});

async function issue(r: APIRequestContext, s: Share) {
  const res = await r.post(apiOrigin() + '/client-session/request-code', {
    data: { token: s.path.slice(3) },
  });
  expect(res.status()).toBe(202);
}
for (const useOriginal of [false, true]) {
  test(
    'overlapping resend limits ' +
      (useOriginal
        ? 'preserve original code entry'
        : 'require an explicit resend at the last boundary'),
    async ({ page, request, context }) => {
      await setup(page, request);
      const subject = await shareRecord(page, 'Juniper'),
        other = await shareRecord(page, 'Cedar');
      const at = baseTime + day - 125000;
      for (const [ms, share] of [
        [baseTime, subject],
        [at - 555000, other],
        [at - 480000, subject],
        [at - 360000, subject],
        [at - 180000, subject],
        [at - 30000, subject],
      ] as const) {
        await setTime(request, ms);
        await issue(request, share);
      }
      await setTime(request, at);
      const visitor = await context.newPage();
      await visitor.clock.install({ time: at });
      await visitor.clock.pauseAt(at + 1000);
      await open(visitor, subject.path);
      const resend = visitor.getByRole('button', { name: requestCode });
      const denied = visitor.waitForResponse(
        (r) => r.url() === apiOrigin() + '/client-session/request-code',
      );
      await resend.click();
      const res = await denied;
      expect(res.status()).toBe(429);
      expect(await res.headerValue('retry-after')).toBe('125');
      await expect
        .poll(() =>
          visitor.evaluate(() =>
            /125\s*(?:s|seconds)|2\s*(?:m|minutes).*5\s*(?:s|seconds)|2:05/i.test(
              document.body.innerText,
            ),
          ),
        )
        .toBe(true);
      const count = await sentCount(request);
      await expect(visitor.getByRole('textbox', { name: /code/i })).toBeEnabled();
      if (useOriginal) {
        await enter(visitor, request, subject);
        await expect.poll(() => has(visitor, subject.message)).toBe(true);
        expect(await sentCount(request)).toBe(count);
        return;
      }
      let before = 0;
      for (const elapsed of [30, 45, 124, 125]) {
        await setTime(request, at + elapsed * 1000);
        // Jump to each quota boundary. The countdown uses elapsed time on wake.
        await visitor.clock.fastForward((elapsed - before) * 1000);
        before = elapsed;
        if (elapsed < 125) await expect(resend).toBeDisabled();
        else await expect(resend).toBeEnabled();
        expect(await sentCount(request), 'Delivery count at ' + elapsed + ' seconds').toBe(count);
      }
      await resend.click();
      await expect.poll(() => sentCount(request)).toBe(count + 1);
    },
  );
}
function holdResponse(page: Page, operation: 'view' | 'verify') {
  let held!: () => void, release!: () => void;
  const ready = new Promise<void>((r) => (held = r)),
    gate = new Promise<void>((r) => (release = r));
  const pattern = apiOrigin() + '/client-session/' + operation;
  return {
    ready,
    release,
    install: () =>
      page.route(
        pattern,
        async (route) => {
          const response = await route.fetch();
          held();
          await gate;
          await route.fulfill({ response });
        },
        { times: 1 },
      ),
  };
}
for (const outcome of ['edited', 'forgotten', 'offline'] as const) {
  test(
    'Back waits for fresh authorization when the summary is ' + outcome,
    async ({ page, request, context }) => {
      await setup(page, request);
      const s = await shareRecord(page, 'Juniper'),
        visitor = await context.newPage();
      await open(visitor, s.path);
      await verify(visitor, request, s);
      await visitor.goto(webOrigin() + '/about');
      if (outcome === 'edited') await details(page, s.id, 'Updated studio message');
      if (outcome === 'forgotten') {
        const other = await context.newPage();
        await open(other, s.path);
        await other.getByRole('button', { name: forget }).click();
      }
      const pattern = apiOrigin() + '/client-session/view';
      let reached!: () => void, proceed!: () => void;
      const pending = new Promise<void>((r) => (reached = r)),
        release = new Promise<void>((r) => (proceed = r));
      await visitor.route(
        pattern,
        async (route) => {
          const res = outcome === 'offline' ? null : await route.fetch();
          reached();
          await release;
          if (res) await route.fulfill({ response: res });
          else await route.abort('internetdisconnected');
        },
        { times: 1 },
      );
      try {
        await visitor.goBack({ waitUntil: 'commit' });
        await pending;
        await noSummary(visitor, s);
      } finally {
        proceed();
      }
      if (outcome === 'edited')
        await expect.poll(() => has(visitor, 'Updated studio message')).toBe(true);
      else {
        await expect(
          visitor.getByRole('button', {
            name: outcome === 'offline' ? /retry|try again/i : requestCode,
          }),
        ).toBeVisible();
        await noSummary(visitor, s);
      }
    },
  );
}
test('a held verification response arriving after same-browser Forget keeps both tabs clear', async ({
  page,
  request,
  browser,
  context,
}) => {
  await setup(page, request);
  const s = await shareRecord(page, 'Juniper');
  const first = await context.newPage(),
    second = await context.newPage(),
    other = await browser.newPage();
  try {
    await open(other, s.path);
    await verify(other, request, s);
    await setTime(request, baseTime + 60000);
    await open(first, s.path);
    const issued = first.waitForResponse(
      (res) => res.url() === apiOrigin() + '/client-session/request-code',
    );
    await first.getByRole('button', { name: requestCode }).click();
    expect((await issued).status()).toBe(202);
    const held = holdResponse(first, 'verify');
    await held.install();
    try {
      await enter(first, request, s);
      await held.ready;
      await suspend(request, true);
      await open(second, s.path);
      await second.getByRole('button', { name: forget }).click();
    } finally {
      held.release();
    }
    await noSummary(first, s);
    await noSummary(second, s);
    await suspend(request, false);
    for (const visitor of [first, second]) {
      await visitor.reload();
      await expect(visitor.getByRole('button', { name: requestCode })).toBeVisible();
      await noSummary(visitor, s);
    }
    await other.reload();
    await expect.poll(() => has(other, s.message)).toBe(true);
    await setTime(request, baseTime + 120000);
    await verify(first, request, s);
  } finally {
    await other.close();
  }
});
for (const [offset, delay] of [
  [-day, 2000],
  [day, 5000],
] as const) {
  test(
    'FR-002e independent device offset ' + offset / day + ' and held response ' + delay,
    async ({ page, request, browser }) => {
      await setup(page, request);
      const s = await shareRecord(page, 'Juniper');
      const isolated = await browser.newContext(),
        visitor = await isolated.newPage();
      try {
        await open(visitor, s.path);
        const expiry = Date.parse(await verify(visitor, request, s));
        const at = expiry - 5000;
        await setTime(request, at);
        await visitor.clock.install({ time: at + offset - 1000 });
        await visitor.clock.pauseAt(at + offset);
        const held = holdResponse(visitor, 'view');
        await held.install();
        try {
          await visitor.reload({ waitUntil: 'domcontentloaded' });
          await held.ready;
          await noSummary(visitor, s);
          await visitor.clock.runFor(delay);
        } finally {
          held.release();
        }
        if (delay < 5000) {
          await expect.poll(() => has(visitor, s.message)).toBe(true);
          await isolated.setOffline(true);
          await visitor.clock.runFor(5000 - delay - 1);
          expect(await has(visitor, s.message)).toBe(true);
          await visitor.clock.runFor(1);
        } else
          await expect(
            visitor
              .getByRole('button', { name: /retry|try again|request.*code|forget this browser/i })
              .first(),
          ).toBeVisible();
        await noSummary(visitor, s);
      } finally {
        await isolated.close();
      }
    },
  );
}
test('FR-002e the offline page clears after wall-clock rollback and reauthorizes on return', async ({
  page,
  request,
  browser,
}) => {
  await setup(page, request);
  const s = await shareRecord(page, 'Juniper');
  const isolated = await browser.newContext(),
    visitor = await isolated.newPage();
  try {
    await visitor.clock.install({ time: baseTime - 1000 });
    await visitor.clock.pauseAt(baseTime);
    await open(visitor, s.path);
    await verify(visitor, request, s);
    await isolated.setOffline(true);
    await visitor.clock.setSystemTime(baseTime - 3600000);
    await visitor.clock.runFor(250);
    await noSummary(visitor, s);
    const retry = visitor.getByRole('button', { name: /retry|try again/i });
    await expect(retry).toBeVisible();
    await isolated.setOffline(false);
    const held = holdResponse(visitor, 'view');
    await held.install();
    try {
      await retry.click();
      await held.ready;
      await noSummary(visitor, s);
    } finally {
      held.release();
    }
    await expect.poll(() => has(visitor, s.message)).toBe(true);
  } finally {
    await isolated.close();
  }
});

for (const separate of [false, true]) {
  test(
    'an old ordinary draft recovers after an email correction with ' +
      (separate ? 'a separate verification address' : 'the record address'),
    async ({ page, request, context }) => {
      await setup(page, request);
      const s = await shareRecord(page, 'Juniper', separate ? 'guardian@example.invalid' : null);
      const correction = 'corrected@example.invalid';
      const visitor = await context.newPage();
      await open(visitor, s.path);
      await verify(visitor, request, s);
      await page.goto(webOrigin() + '/admin/clients/' + s.id);
      const notes = page.getByLabel('Client notes');
      await notes.fill('Reapplied studio notes');
      const second = await context.newPage();
      await signInOwner(second, request);
      await second.goto(webOrigin() + '/admin/clients/' + s.id);
      await second.getByRole('textbox', { name: 'Client email', exact: true }).fill(correction);
      const saved = second.waitForResponse(
        (r) => r.url() === apiOrigin() + '/admin/clients/' + s.id && r.request().method() === 'PUT',
      );
      await second.getByRole('button', { name: 'Save client' }).click();
      expect((await saved).status()).toBe(200);
      if (!separate) {
        s.path = await confirmShare(second, s.id);
        s.email = correction;
        await open(visitor, s.path);
        await verify(visitor, request, s);
      } else {
        await visitor.reload();
        await expect.poll(() => has(visitor, s.message)).toBe(true);
      }
      const conflict = page.waitForResponse(
        (r) => r.url() === apiOrigin() + '/admin/clients/' + s.id && r.request().method() === 'PUT',
      );
      await page.getByRole('button', { name: 'Save client' }).click();
      expect((await conflict).status()).toBe(409);
      const current = await owner<{ email: string; notes: string }>(second, '/' + s.id);
      expect(current.email === correction && current.notes === 'Owner-only scheduling note').toBe(
        true,
      );
      await page.getByRole('button', { name: 'Start with current record' }).click();
      await notes.fill('Reapplied studio notes');
      const retry = page.waitForResponse(
        (r) => r.url() === apiOrigin() + '/admin/clients/' + s.id && r.request().method() === 'PUT',
      );
      await page.getByRole('button', { name: 'Save client' }).click();
      expect((await retry).status()).toBe(200);
      const after = await owner<{ email: string; notes: string }>(second, '/' + s.id);
      expect(after.email === correction && after.notes === 'Reapplied studio notes').toBe(true);
      await visitor.reload();
      await expect.poll(() => has(visitor, s.message)).toBe(true);
      if (separate) {
        await owner(second, '/' + s.id + '/emails', 'POST', {
          subject: 'Studio update',
          body: 'Ordinary message',
        });
        const response = await request.get(apiOrigin() + '/__test/messages', {
          headers: { 'X-Synthetic-Test': 'local-only' },
        });
        const { messages } = (await response.json()) as { messages: string[] };
        const raw: string = JSON.parse(messages.at(-1) ?? '{}').raw;
        expect(
          Buffer.from(raw, 'base64url')
            .toString('utf8')
            .split('\r\n')
            .includes('To: ' + correction),
        ).toBe(true);
      }
    },
  );
}
test('a lost owner response is recovered from the current sharing state after another tab revokes', async ({
  page,
  request,
  context,
}) => {
  await setup(page, request);
  const s = await shareRecord(page, 'Juniper');
  await revoke(page, s.id);
  await page.goto(webOrigin() + '/admin/clients/' + s.id);
  const other = await context.newPage();
  await signInOwner(other, request);
  const pattern = apiOrigin() + '/admin/clients/' + s.id + '/session-share';
  const confirmation = page.getByRole('checkbox', { name: /confirm|reviewed/i });
  await confirmation.check();
  let reached!: () => void, release!: () => void;
  const committed = new Promise<void>((r) => (reached = r)),
    drop = new Promise<void>((r) => (release = r));
  await page.route(pattern, async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.continue();
      return;
    }
    const res = await route.fetch();
    expect(res.status()).toBe(200);
    reached();
    await drop;
    await route.abort('failed');
  });
  const visitor = await context.newPage();
  try {
    await page
      .getByRole('button', { name: /^share( a link| link| session| details| summary)?$/i })
      .click();
    await committed;
    const active = await read(other, s.id);
    if (!active.shareUrl) throw new Error('Expected a committed owner share');
    await open(visitor, new URL(active.shareUrl).pathname);
    await verify(visitor, request, s);
    await revoke(other, s.id);
  } finally {
    release();
  }
  await expect(confirmation).not.toBeChecked();
  expect((await read(other, s.id)).shareUrl === null).toBe(true);
  await visitor.reload();
  await expect(visitor.getByRole('button', { name: forget })).toBeVisible();
  await noSummary(visitor, s);
});

test('a recovered client retains its details and requires a newly confirmed share', async ({
  page,
  request,
  context,
  stack,
}) => {
  await setup(page, request);
  const s = await shareRecord(page, 'Juniper'),
    visitor = await context.newPage();
  await open(visitor, s.path);
  await verify(visitor, request, s);
  await stack.recoverFixture(new Date(baseTime));
  await visitor.reload();
  await expect(visitor.getByRole('button', { name: forget })).toBeVisible();
  await noSummary(visitor, s);
  const count = await sentCount(request);
  await signInOwner(page, request);
  const current = await read(page, s.id);
  expect(current.message === s.message && current.shareUrl === null).toBe(true);
  const fresh = await confirmShare(page, s.id);
  expect(fresh !== s.path).toBe(true);
  await open(visitor, fresh);
  await expect(visitor.getByRole('button', { name: requestCode })).toBeVisible();
  expect(await sentCount(request)).toBe(count);
  await verify(visitor, request, { ...s, path: fresh });
});

test('two-generation signing-key rollback preserves retirement and permits newly confirmed replacements', async ({
  page,
  request,
  browser,
  stack,
}) => {
  test.setTimeout(120000);
  const release = await stack.captureSessionApi();
  await setup(page, request);
  const first = await shareRecord(page, 'Juniper');
  const untouched = await shareRecord(page, 'Cedar');
  const cutoff = new Date(baseTime + 61000);
  {
    await using visitor = await browser.newPage();
    await open(visitor, first.path);
    expect(Date.parse(await verify(visitor, request, first)) > +cutoff).toBe(true);
  }
  await using remembered = await browser.newPage();
  await open(remembered, untouched.path);
  expect(Date.parse(await verify(remembered, request, untouched)) > +cutoff).toBe(true);
  const isView = (response: Response) =>
    response.url() === apiOrigin() + '/client-session/view' &&
    response.request().method() === 'POST';
  const [authorizedView] = await Promise.all([
    remembered.waitForResponse(isView),
    remembered.reload(),
  ]);
  expect(authorizedView.status()).toBe(200);
  expect(Boolean(authorizedView.request().postDataJSON()?.rememberedAccess)).toBe(true);
  await expect.poll(() => has(remembered, untouched.message)).toBe(true);
  await remembered.goto('about:blank');
  await setTime(request, +cutoff);
  for (const share of [first, untouched]) await issue(request, share);
  await release.rotate([first.id, untouched.id], cutoff);
  await signInOwner(page, request);
  const initialRetirement = await read(page, first.id);
  await release.rotate([first.id, untouched.id], cutoff);
  await signInOwner(page, request);
  expect((await read(page, first.id)).sharingRevision === initialRetirement.sharingRevision).toBe(
    true,
  );
  await page.goto(webOrigin() + '/admin/clients/' + first.id);
  await expect(page.getByText(/a security update closed the previous link/i)).toBeVisible();
  await expect(page.getByRole('button', { name: /share a new link/i })).toBeDisabled();

  await expect(release.rollback('captured')).rejects.toThrow('Retired signing generation');
  for (const origin of [webOrigin(), apiOrigin()]) {
    const reachable = await request.get(origin, { timeout: 2000 }).then(
      () => true,
      () => false,
    );
    expect(reachable).toBe(false);
  }
  await release.rollback('approved');
  await signInOwner(page, request);
  const recovered = await read(page, untouched.id);
  expect(
    recovered.linkState === 'replacement_required' &&
      recovered.sharingEnabled &&
      recovered.shareUrl === null &&
      recovered.message === untouched.message,
  ).toBe(true);
  const visitor = await browser.newPage();
  try {
    const before = await sentCount(request);
    const [rememberedView] = await Promise.all([
      remembered.waitForResponse(isView),
      open(remembered, untouched.path),
    ]);
    expect(Boolean(rememberedView.request().postDataJSON()?.rememberedAccess)).toBe(true);
    // The local pending-code control pairs a public test value with a fresh read of retired rows.
    const verification = await request.post(apiOrigin() + '/client-session/verify', {
      data: { token: untouched.path.slice(3), code: 'A'.repeat(8) },
    });
    const observe = async (response: APIResponse | Response) => ({
      status: response.status(),
      body: await response.json().catch(() => null),
    });
    await release.checkRecoveredAccess({
      rememberedView: await observe(rememberedView),
      verification: await observe(verification),
    });
    await expect(remembered.getByText(/not available|unavailable/i).first()).toBeVisible();
    await noSummary(remembered, untouched);
    await open(visitor, untouched.path);
    await expect(visitor.getByText(/not available|unavailable/i).first()).toBeVisible();
    await noSummary(visitor, untouched);
    const fresh = await confirmShare(page, untouched.id);
    expect(fresh !== untouched.path).toBe(true);
    await open(visitor, fresh);
    await expect(visitor.getByRole('button', { name: requestCode })).toBeVisible();
    await noSummary(visitor, untouched);
    await revoke(page, untouched.id);
    await visitor.reload();
    await expect(visitor.getByText(/not available|unavailable/i).first()).toBeVisible();
    await noSummary(visitor, untouched);
    expect(await sentCount(request)).toBe(before);
    const replacement = await confirmShare(page, first.id);
    expect(replacement !== first.path).toBe(true);
    await open(visitor, replacement);
    await verify(visitor, request, { ...first, path: replacement });
    expect(await sentCount(request)).toBe(before + 1);
    await revoke(page, first.id);
  } finally {
    await visitor.close();
  }
});

test('FR-002e a background tab returning offline clears private fields at expiry', async ({
  page,
  request,
  browser,
}) => {
  await setup(page, request);
  const s = await shareRecord(page, 'Juniper');
  const isolated = await browser.newContext(),
    visitor = await isolated.newPage();
  try {
    await open(visitor, s.path);
    const expiry = Date.parse(await verify(visitor, request, s));
    const sample = expiry - 5000;
    await setTime(request, sample);
    await visitor.clock.install({ time: sample - 1000 });
    await visitor.clock.pauseAt(sample);
    await visitor.reload();
    await expect.poll(() => has(visitor, s.message)).toBe(true);
    const foreground = await isolated.newPage();
    await foreground.goto(webOrigin());
    await foreground.bringToFront();
    await isolated.setOffline(true);
    await visitor.clock.fastForward(5000);
    await visitor.bringToFront();
    await noSummary(visitor, s);
  } finally {
    await isolated.close();
  }
});

test('a category rename reaches the verified summary and new email preview while preserving sent history', async ({
  page,
  request,
  browser,
}) => {
  await setup(page, request);
  const record = await shareRecord(page, 'Studio');
  await using client = await browser.newContext();
  const visitor = await client.newPage();
  await open(visitor, record.path);
  await verify(visitor, request, record);
  expect(await has(visitor, 'Family')).toBe(true);
  const clientPath = '/admin/clients/' + record.id;
  await page.goto(clientPath);
  await page.getByLabel('Email subject', { exact: true }).fill('Session information');
  const template = 'Your session is {{shootType}}.';
  await page.getByLabel('Email message', { exact: true }).fill(template);
  await page.getByRole('button', { name: 'Send email', exact: true }).click();
  const history = page.getByRole('region', { name: 'Email history' });
  await expect(history).toContainText('Your session is Family.');
  await page.getByRole('link', { name: 'Categories', exact: true }).click();
  await page.getByRole('textbox', { name: 'Category name' }).nth(2).fill('Household portraits');
  await page.getByRole('button', { name: 'Save categories' }).click();
  await expect(page.getByRole('status')).toContainText('Saved');
  await visitor.reload();
  await expect.poll(() => has(visitor, 'Household portraits')).toBe(true);
  await page.goto(clientPath);
  await page.getByLabel('Email message', { exact: true }).fill(template);
  await page.getByText('Preview email', { exact: true }).click();
  await expect(
    page
      .getByRole('region', { name: 'Client email' })
      .getByText('Your session is Household portraits.', { exact: true }),
  ).toBeVisible();
  await expect(history).toContainText('Your session is Family.');
  await expect(history).not.toContainText('Household portraits');
  await revoke(page, record.id);
  await visitor.reload();
  await expect(visitor.getByText('This page is not available.')).toBeVisible();
  await noSummary(visitor, record);
});

for (const expired of [false, true]) {
  test(
    'suspension and reactivation with two browsers and a pending code ' +
      (expired ? 'at expiry' : 'before expiry'),
    async ({ page, browser, request }) => {
      await setup(page, request);
      const s = await shareRecord(page, 'Birch');
      await using forgotten = await browser.newPage();
      await using retained = await browser.newPage();
      await using fresh = await browser.newPage();
      await open(forgotten, s.path);
      await verify(forgotten, request, s);
      await setTime(request, baseTime + 60000);
      await open(retained, s.path);
      const deadline = await verify(retained, request, s);
      const issuedAt = baseTime + 120000;
      await setTime(request, issuedAt);
      await issue(request, s);
      const pending = await syntheticSessionCode(request, s.email);
      const count = await sentCount(request);
      expect(count).toBe(3);
      const view = (p: Page) =>
        p.waitForResponse(
          (r) => r.url().endsWith('/client-session/view') && r.request().method() === 'POST',
        );
      const submit = () =>
        fresh.evaluate(
          async ({ token, code, url }) => {
            const response = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token, code }),
            });
            return response.status;
          },
          { token: s.path.slice(3), code: pending, url: apiOrigin() + '/client-session/verify' },
        );
      const probe = await owner<{ id: string }>(page, '', 'POST', {
        firstName: 'Activation',
        lastName: 'Control',
        email: 'activation@example.invalid',
        sessionTypeId: '01K00000000000000000000003',
      });
      const transition = async (operation: 'promote' | 'activate-sharing') =>
        request.post(apiOrigin() + '/__test/control', {
          headers: {
            'X-Synthetic-Test': 'local-only',
            Authorization:
              'Bearer ' + (await page.evaluate(() => sessionStorage.getItem('radiant.owner'))),
          },
          data: { operation, clientId: probe.id },
        });
      // An on pair must refuse a second activation before any deployment.
      expect((await transition('activate-sharing')).status()).toBe(409);
      const off = await transition('promote');
      expect(off.status()).toBe(200);
      expect(await off.json()).toMatchObject({
        sharingMode: 'off',
        issued: 0,
        sent: 0,
        ownerActivity: true,
      });
      for (const p of [forgotten, retained]) {
        const [reply] = await Promise.all([view(p), p.reload()]);
        expect(reply.status()).toBe(404);
        await expect(p.getByText(/not available|unavailable/i).first()).toBeVisible();
        await noSummary(p, s);
      }
      await open(fresh, s.path);
      expect(await submit()).toBe(404);
      const forgetReply = forgotten.waitForResponse(
        (r) => r.url().endsWith('/client-session/forget') && r.request().method() === 'POST',
      );
      await forgotten.getByRole('button', { name: forget }).click();
      expect((await forgetReply).status()).toBe(404);
      expect(await sentCount(request)).toBe(count);
      const on = await transition('activate-sharing');
      expect(on.status()).toBe(200);
      expect(await on.json()).toMatchObject({
        sharingMode: 'on',
        issued: 0,
        sent: 0,
        ownerActivity: true,
        revoked: 'not_available',
      });
      const check = await shareRecord(page, 'Probe');
      await open(fresh, check.path);
      await expect(fresh.getByRole('button', { name: requestCode })).toBeVisible();
      await noSummary(fresh, check);
      await revoke(page, check.id);
      await fresh.reload();
      await expect(fresh.getByText(/not available|unavailable/i).first()).toBeVisible();
      await forgotten.reload();
      await expect(forgotten.getByRole('button', { name: requestCode })).toBeVisible();
      await noSummary(forgotten, s);
      const [reply] = await Promise.all([view(retained), retained.reload()]);
      expect((await reply.json()).expiresAt === deadline).toBe(true);
      await expect.poll(() => has(retained, s.message)).toBe(true);
      await setTime(request, issuedAt + 15 * 60000 - (expired ? 0 : 1));
      await open(fresh, s.path);
      await expect(fresh.getByRole('button', { name: requestCode })).toBeVisible();
      const verifyReply = fresh.waitForResponse(
        (r) => r.url().endsWith('/client-session/verify') && r.request().method() === 'POST',
      );
      await enter(fresh, request, s);
      expect((await verifyReply).status()).toBe(expired ? 400 : 200);
      if (expired) await noSummary(fresh, s);
      else await expect.poll(() => has(fresh, s.message)).toBe(true);
      expect(await submit()).toBe(400);
      await setTime(request, Date.parse(deadline));
      await retained.reload();
      await expect(retained.getByRole('button', { name: requestCode })).toBeVisible();
      await noSummary(retained, s);
      expect(await sentCount(request)).toBe(count);
    },
  );
}
