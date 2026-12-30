import { expect, test, vi } from 'vitest';
import { apiOrigin, webOrigin } from '../private-browser/gateway';
import {
  newClientLink,
  participantRequest,
  requireDeployment,
  subscribe,
} from '../private-browser/participant';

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
