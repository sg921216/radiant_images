import assert from 'node:assert/strict';
import { apiOrigin, gateway, webOrigin } from './gateway';
import { fixtureAddress } from './rehearsal-state';

export const clientId = '01K00000000000000000000046';
export const sharePath = '/admin/clients/' + clientId + '/session-share';
export type Exercise = 'owner' | 'desktop';

export function newClientLink(link: unknown, current?: string): link is string {
  const prefix = webOrigin + '/s/';
  return (
    typeof link === 'string' &&
    link !== current &&
    link.startsWith(prefix) &&
    /^[a-f0-9]{64}$/.test(link.slice(prefix.length))
  );
}

const ownerWrites = new Set([
  'POST /auth/exchange',
  'POST /auth/logout',
  'PUT ' + sharePath,
  'PUT /admin/testimonials',
  'PUT /admin/home',
  'PUT /admin/social-links',
  'PUT /admin/page-descriptions',
  'PUT /admin/categories',
  'POST /client-session/view',
  'POST /client-session/request-code',
  'POST /client-session/verify',
  'POST /client-session/forget',
]);

export function participantRequest(
  request: Request,
  origin: string,
  role: Exercise,
  send: (request: Request) => Promise<Response>,
) {
  return gateway(request, origin, async (forwarded) => {
    const path = new URL(forwarded.url).pathname;
    const op = forwarded.method + ' ' + path;
    const reading = ['GET', 'HEAD', 'OPTIONS'].includes(forwarded.method);
    const allowed = reading
      ? !path.startsWith('/auth/google') &&
        (role === 'owner' || !/^\/(admin|auth|s)(\/|$)/.test(path))
      : origin === apiOrigin && (role === 'owner' ? ownerWrites.has(op) : op === 'POST /inquiries');
    return allowed ? send(forwarded) : new Response(null, { status: 403 });
  });
}

export function requireDeployment(
  deployment: { versions: { version_id: string; percentage: number }[] },
  version: string,
) {
  const [only] = deployment.versions;
  assert(
    deployment.versions.length === 1 && only?.version_id === version && only.percentage === 100,
    'Participant version mismatch',
  );
}

export async function observedSend(
  fetchTester: (request: Request) => Promise<Response>,
  recipient: string,
  send: () => Promise<Response>,
  observe: (body: string) => void | Promise<void>,
) {
  const receiver = await subscribe(fetchTester, recipient).catch(() => null);
  // Only this failure is known to precede dispatch. Never retry or label
  // a lost API response or a missing receipt as a definite rejection.
  if (!receiver)
    return Response.json(
      {
        error: {
          code: 'email_not_sent',
          retryable: true,
          message: 'The rehearsal mailbox is unavailable. Nothing was sent.',
        },
      },
      {
        status: 502,
        headers: { 'Access-Control-Allow-Origin': webOrigin, 'Cache-Control': 'no-store' },
      },
    );
  try {
    const response = await send();
    if (response.ok) await observe(await receiver.read());
    return response;
  } finally {
    await receiver.close();
  }
}

// The private tester sends a blank ready line, then at most one message before closing.
// Both lines can arrive in the same chunk. Never print, persist or retry a delivery.
export async function subscribe(
  fetchTester: (request: Request) => Promise<Response>,
  recipient: string,
) {
  assert(fixtureAddress(recipient));
  const subscriptionId = crypto.randomUUID();
  const control = (path: 'subscribe' | 'unsubscribe') =>
    fetchTester(
      new Request('https://fixture.invalid/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient, subscriptionId }),
      }),
    );
  const response = await control('subscribe');
  assert(response.ok && response.body);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  async function line() {
    while (!buffer.includes('\n')) {
      const chunk = await reader.read();
      assert(!chunk.done && buffer.length < 65536, 'Missing fixture observation');
      buffer += decoder.decode(chunk.value, { stream: true });
    }
    const end = buffer.indexOf('\n');
    const value = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    return value;
  }
  // Cancelling the local stream alone may not reach a remote Durable Object.
  // Successful delivery already detaches the listener at the source.
  let delivered = false;
  let closing: Promise<void> | undefined;
  async function release() {
    try {
      if (!delivered) assert((await control('unsubscribe')).status === 204);
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  const close = () => (closing ??= release());
  try {
    assert((await line()) === '', 'Synthetic receiver unavailable');
  } catch (error) {
    await close();
    throw error;
  }
  return {
    close,
    async read(): Promise<string> {
      try {
        const message = JSON.parse(await line());
        assert(
          message.to === recipient && typeof message.body === 'string',
          'Unexpected synthetic message',
        );
        delivered = true;
        return message.body;
      } finally {
        await close();
      }
    },
  };
}
