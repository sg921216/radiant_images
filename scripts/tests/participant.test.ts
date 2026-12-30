import { expect, test, vi } from 'vitest';
import { apiOrigin, webOrigin } from '../private-browser/gateway';
import { rehearsalConfigs } from '../private-browser/prepare-rehearsal';
import {
  newClientLink,
  observedSend,
  participantRequest,
  requireDeployment,
  subscribe,
} from '../private-browser/participant';

test('a busy receiver returns a readable definite failure without posting or retrying', async () => {
  const send = vi.fn();
  const result = await observedSend(
    async () => new Response(null, { status: 409 }),
    'test@example.invalid',
    send,
    vi.fn(),
  );
  expect(send).not.toHaveBeenCalled();
  expect(result.status).toBe(502);
  expect(result.headers.get('Access-Control-Allow-Origin')).toBe(webOrigin);
  expect(await result.json()).toMatchObject({ error: { code: 'email_not_sent', retryable: true } });
});

test('a lost response after dispatch stays uncertain and never triggers another send', async () => {
  const send = vi.fn(async () => {
    throw Error('lost response');
  });
  const tester = vi.fn(async (request: Request) =>
    new URL(request.url).pathname === '/subscribe'
      ? new Response('\n')
      : new Response(null, { status: 204 }),
  );
  await expect(observedSend(tester, 'test@example.invalid', send, vi.fn())).rejects.toThrow(
    'lost response',
  );
  expect(send).toHaveBeenCalledOnce();
  expect(tester).toHaveBeenCalledTimes(2);
});

test('a success response without a matching synthetic receipt stops preflight', async () => {
  const send = vi.fn(async () => Response.json({ status: 'sent' }, { status: 202 }));
  const observe = vi.fn();
  const tester = async (request: Request) =>
    new URL(request.url).pathname === '/subscribe'
      ? new Response(
          '\n' + JSON.stringify({ to: 'another@example.invalid', body: 'wrong delivery' }) + '\n',
        )
      : new Response(null, { status: 204 });
  await expect(observedSend(tester, 'test@example.invalid', send, observe)).rejects.toThrow(
    'Unexpected synthetic message',
  );
  expect(observe).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledOnce();
});

test('only the isolated loopback owner/visitor rehearsal opts into simulated verification', () => {
  function vars(target = 'private-candidate', web = webOrigin, api = apiOrigin, mode = 'on') {
    return rehearsalConfigs(
      { target, run: 'test' },
      crypto.randomUUID(),
      ['test@example.invalid'],
      web,
      api,
      mode,
    ).api.vars;
  }
  expect(vars()).toHaveProperty('REHEARSAL_TURNSTILE', 'simulated');
  for (const other of [
    vars('cutover-rehearsal'),
    vars('disposable-recovery'),
    vars(undefined, 'https://example.invalid'),
    vars(undefined, undefined, 'https://api.example.invalid'),
    vars(undefined, undefined, undefined, 'off'),
  ])
    expect(other).not.toHaveProperty('REHEARSAL_TURNSTILE');
});

test('closing an unused listener explicitly releases its own subscription exactly once', async () => {
  const calls: Request[] = [];
  const listener = await subscribe(async (request) => {
    calls.push(request);
    return calls.length === 1 ? new Response('\n') : new Response(null, { status: 204 });
  }, 'fixture@example.invalid');
  await Promise.all([listener.close(), listener.close()]);
  expect(calls.map((r) => new URL(r.url).pathname)).toEqual(['/subscribe', '/unsubscribe']);
  const subscription = await calls[0]!.json();
  expect(subscription).toHaveProperty('subscriptionId', expect.any(String));
  expect(await calls[1]!.json()).toEqual(subscription);
});

test('a replacement share opens a fresh window while the revoked one stays available for observation', () => {
  const old = webOrigin + '/s/' + 'a'.repeat(64);
  const next = webOrigin + '/s/' + 'b'.repeat(64);
  expect(newClientLink(old)).toBe(true);
  expect(newClientLink(old, old)).toBe(false);
  expect(newClientLink(null, old)).toBe(false);
  expect.soft(newClientLink(next, old)).toBe(true);
  expect.soft(newClientLink(next + '?unexpected')).toBe(false);
  expect.soft(newClientLink(next.replace(webOrigin, 'https://unrelated.invalid'))).toBe(false);
});

const version = '24c755cd-bd77-4a16-9d63-4933bb4edc0e';
const serving = { version_id: version, percentage: 100 };

test('requires the pinned participant version alone at 100 percent', () => {
  expect(() => requireDeployment({ versions: [serving] }, version)).not.toThrow();
  for (const versions of [
    [],
    [serving, serving],
    [{ ...serving, percentage: 99 }],
    [{ ...serving, version_id: 'different' }],
  ])
    expect(() => requireDeployment({ versions }, version)).toThrow();
});

test('restricts the two exercises to their own writes and applies the private origin checks', async () => {
  const upstream = vi.fn(async () => new Response(null, { status: 204 }));
  const send = (role: 'owner' | 'desktop', path: string, method: string, origin = webOrigin) =>
    participantRequest(
      new Request(apiOrigin + path, { method, headers: { Origin: origin } }),
      apiOrigin,
      role,
      upstream,
    );
  expect((await send('owner', '/admin/home', 'PUT')).status).toBe(204);
  expect((await send('desktop', '/inquiries', 'POST')).status).toBe(204);
  expect((await send('owner', '/admin/home', 'PUT', 'https://untrusted.invalid')).status).toBe(403);
  expect((await send('owner', '/inquiries', 'POST')).status).toBe(403);
  expect((await send('owner', '/admin/config', 'PUT')).status).toBe(403);
  expect((await send('owner', '/admin/clients/any/emails', 'POST')).status).toBe(403);
  expect((await send('desktop', '/admin/home', 'PUT')).status).toBe(403);
  expect((await send('desktop', '/auth/exchange', 'POST')).status).toBe(403);
  expect(upstream).toHaveBeenCalledTimes(2);
});

test('requires a ready synthetic receiver and checks its recipient without logging the message', async () => {
  const address = 'family@example.invalid';
  const receive = (to: string, ready = true) =>
    vi.fn(
      async () =>
        new Response((ready ? '\n' : '') + JSON.stringify({ to, body: 'fictional' }) + '\n'),
    );
  const stream = receive(address);
  const observer = await subscribe(stream, address);
  expect(stream).toHaveBeenCalledOnce();
  expect(await observer.read()).toBe('fictional');
  await expect(subscribe(stream, 'real@example.com')).rejects.toThrow();
  expect(stream).toHaveBeenCalledOnce();
  await expect(subscribe(receive(address, false), address)).rejects.toThrow();
  await expect(
    (await subscribe(receive('other@example.invalid'), address)).read(),
  ).rejects.toThrow();
});
