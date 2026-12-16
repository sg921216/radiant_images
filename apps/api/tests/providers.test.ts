import { env } from 'cloudflare:workers';
import { expect, test, vi } from 'vitest';
import { buildMime, sendEmail, verifiedSender } from '../src/services/email';
import { verifyCaptcha } from '../src/services/turnstile';
import type { Runtime } from '../src/services/runtime';
const message = {
  from: 'studio@example.invalid',
  to: 'visitor@example.invalid',
  replyTo: 'reply@example.invalid',
  subject: 'A résumé 📷',
  body: 'Synthetic message\nSecond line',
};
function runtime(
  send: () => Promise<Response>,
  refresh = () =>
    Promise.resolve(Response.json({ access_token: 'synthetic-access', expires_in: 3600 })),
) {
  return {
    now: () => new Date('2026-11-13T12:00:00Z'),
    fetch: vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('/token') ? refresh() : send(),
    ),
  } satisfies Runtime;
}
test('MIME rejects header injection and safely encodes Unicode subject/body', () => {
  expect(() => buildMime({ ...message, subject: 'Hello\r\nBcc: other@example.invalid' })).toThrow();
  const mime = buildMime(message);
  expect(mime).toContain('Subject: =?UTF-8?B?');
  expect(mime).toContain('Content-Transfer-Encoding: base64');
  expect(mime).toContain('Reply-To: reply@example.invalid');
  expect(mime).not.toContain('résumé');
});
test('one dispatch returns acceptance only with an accepted Gmail response', async () => {
  const r = runtime(async () => Response.json({ id: 'message-id' }));
  expect(await sendEmail(env, r, message)).toEqual({ kind: 'accepted', providerId: 'message-id' });
  expect(r.fetch).toHaveBeenCalledTimes(2);
});
test('the private candidate cannot dispatch mail even with a stale live trial setting', async () => {
  const candidate = { ...env, TRIAL_TARGET: 'private-candidate', TRIAL_LIVE_SENDING: 'enabled' };
  const r = runtime(async () => Response.json({ id: 'unexpected' }));
  const deliverEmail = vi.fn(async () => ({ kind: 'accepted' as const, providerId: 'unexpected' }));
  expect.soft(await sendEmail(candidate, r, message)).toEqual({ kind: 'not_sent' });
  expect
    .soft(await sendEmail(candidate, { ...r, deliverEmail }, message))
    .toEqual({ kind: 'not_sent' });
  expect.soft(r.fetch).not.toHaveBeenCalled();
  expect.soft(deliverEmail).not.toHaveBeenCalled();
});
test.each(['disabled', undefined, 'invalid'])(
  'trial mail with setting %s stops before any sender can dispatch',
  async (setting) => {
    const trial = { ...env, TRIAL_TARGET: 'live-mail-trial' };
    if (setting === undefined) delete trial.TRIAL_LIVE_SENDING;
    else trial.TRIAL_LIVE_SENDING = setting;
    const r = runtime(async () => Response.json({ id: 'unexpected' }));
    const deliverEmail = vi.fn(async () => ({
      kind: 'accepted' as const,
      providerId: 'unexpected',
    }));
    expect(await sendEmail(trial, r, message)).toEqual({ kind: 'not_sent' });
    expect(await sendEmail(trial, { ...r, deliverEmail }, message)).toEqual({ kind: 'not_sent' });
    expect(r.fetch).not.toHaveBeenCalled();
    expect(deliverEmail).not.toHaveBeenCalled();
  },
);
test('refresh failure is definite non-delivery without dispatch', async () => {
  const r = runtime(
    async () => Response.json({ id: 'unused' }),
    async () => new Response('', { status: 400 }),
  );
  expect(await sendEmail(env, r, message)).toEqual({ kind: 'not_sent' });
  expect(r.fetch).toHaveBeenCalledTimes(1);
});
test('dispatch response loss and server errors are uncertain; no automatic retry', async () => {
  for (const send of [
    async () => {
      throw new Error('lost after acceptance');
    },
    async () => new Response('', { status: 503 }),
    async () => Response.json({}),
  ]) {
    const r = runtime(send);
    expect(await sendEmail(env, r, message)).toEqual({ kind: 'unknown' });
    expect(r.fetch).toHaveBeenCalledTimes(2);
  }
});
test('explicit Gmail rejection is definite non-delivery', async () => {
  const r = runtime(async () => new Response('', { status: 403 }));
  expect(await sendEmail(env, r, message)).toEqual({ kind: 'not_sent' });
  expect(r.fetch).toHaveBeenCalledTimes(2);
});
test('a lost rehearsal transport reply stays uncertain and never falls back to Gmail', async () => {
  const external = runtime(async () => new Response(null, { status: 503 }));
  const deliverEmail = vi.fn(async () => {
    throw new Error('Reply lost after dispatch');
  });
  expect(await sendEmail(env, { ...external, deliverEmail }, message)).toEqual({ kind: 'unknown' });
  expect(deliverEmail).toHaveBeenCalledOnce();
  expect(external.fetch).not.toHaveBeenCalled();
});
test('each provider call is aborted within two seconds after dispatch', async () => {
  let aborted = false;
  const r: Runtime = {
    now: () => new Date(),
    fetch: vi.fn(async (input, init) => {
      if (String(input).includes('/token')) return Response.json({ access_token: 'test' });
      return new Promise<Response>((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        }),
      );
    }),
  };
  const start = Date.now();
  expect(await sendEmail(env, r, message)).toEqual({ kind: 'unknown' });
  expect(aborted).toBe(true);
  expect(Date.now() - start).toBeLessThan(2600);
});
test('send-as lookup accepts only a matching verified address', async () => {
  const r = runtime(async () =>
    Response.json({
      sendAs: [
        { sendAsEmail: message.from, verificationStatus: 'accepted' },
        { sendAsEmail: 'unverified@example.invalid', verificationStatus: 'pending' },
      ],
    }),
  );
  expect(await verifiedSender(env, r, message.from)).toBe(true);
  expect(await verifiedSender(env, r, 'unverified@example.invalid')).toBe(false);
});

test('send-as lookup accepts the primary address without alias-only verification status', async () => {
  const r = runtime(async () =>
    Response.json({
      sendAs: [
        { sendAsEmail: message.from, isPrimary: true },
        { sendAsEmail: 'pending@example.invalid', isPrimary: false, verificationStatus: 'pending' },
        { sendAsEmail: 'missing@example.invalid', isPrimary: false },
        { sendAsEmail: 'malformed@example.invalid', isPrimary: 'true' },
      ],
    }),
  );
  expect(await verifiedSender(env, r, message.from.toUpperCase())).toBe(true);
  for (const address of ['pending', 'missing', 'malformed', 'absent'])
    expect(await verifiedSender(env, r, `${address}@example.invalid`)).toBe(false);
});
test('CAPTCHA validates action and hostname, and fails closed on expiry/outage', async () => {
  const r = runtime(async () =>
    Response.json({ success: true, hostname: new URL(env.WEB_ORIGIN).hostname, action: 'inquiry' }),
  );
  await expect(verifyCaptcha(env, r, 'synthetic')).resolves.toBeUndefined();
  for (const body of [
    { success: false, 'error-codes': ['timeout-or-duplicate'] },
    { success: true, hostname: 'forged.invalid', action: 'inquiry' },
    { success: true, hostname: new URL(env.WEB_ORIGIN).hostname, action: 'other' },
  ]) {
    await expect(
      verifyCaptcha(
        env,
        runtime(async () => Response.json(body)),
        'synthetic',
      ),
    ).rejects.toMatchObject({ status: 400 });
  }
  await expect(
    verifyCaptcha(
      env,
      runtime(async () => {
        throw new Error('unavailable');
      }),
      'synthetic',
    ),
  ).rejects.toMatchObject({ status: 502 });
});
