import { DurableObject, WorkerEntrypoint } from 'cloudflare:workers';
import { barrierControls, WriteBarrier } from './write-barrier';
import {
  createMailbox,
  fixtureAddress,
  proofTime,
  scopeKey,
  setClock,
  type Scope,
} from './rehearsal-state';
import type { EmailMessage } from '../../apps/api/src/services/email';

interface MailboxEnv {
  REHEARSAL_TARGET: string;
  REHEARSAL_RUN: string;
  REHEARSAL_RECIPIENTS: string;
  REHEARSAL_CLOCK: R2Bucket;
  INBOX: DurableObjectNamespace;
}
function authorized(request: Request, env: MailboxEnv): Scope | null {
  const scope = { target: env.REHEARSAL_TARGET, run: env.REHEARSAL_RUN };
  try {
    scopeKey(scope);
  } catch {
    return null;
  }
  return request.headers.get('X-Rehearsal-Run') === scope.run &&
    request.headers.get('X-Rehearsal-Target') === scope.target
    ? scope
    : null;
}
function forward(request: Request, env: MailboxEnv, role: 'sender' | 'tester') {
  const path = new URL(request.url).pathname;
  const allowed =
    role === 'sender'
      ? ['GET /clock', 'POST /deliver', 'POST /write-barrier/arrive']
      : ['GET /clock', 'POST /clock', 'POST /subscribe', 'POST /unsubscribe', ...barrierControls];
  if (!allowed.includes(request.method + ' ' + path)) return new Response(null, { status: 404 });
  const scope = authorized(request, env);
  if (!scope || !env.INBOX || !env.REHEARSAL_CLOCK) return new Response(null, { status: 503 });
  return env.INBOX.getByName(scopeKey(scope)).fetch(request);
}
// Only the tester binding resolves this entry point. The API resolves the default sender.
export class FixtureRunner extends WorkerEntrypoint<MailboxEnv> {
  fetch(request: Request) {
    return forward(request, this.env, 'tester');
  }
}
export default { fetch: (request: Request, env: MailboxEnv) => forward(request, env, 'sender') };
export class Inbox extends DurableObject<MailboxEnv> {
  private mailbox = createMailbox();
  private listeners = new Map<string, { id: string; close: () => void }>();
  private barrier = new WriteBarrier();
  async fetch(request: Request) {
    const scope = authorized(request, this.env);
    if (!scope) return new Response(null, { status: 403 });
    try {
      const path = new URL(request.url).pathname;
      if (path.startsWith('/write-barrier/'))
        return this.barrier.fetch(path.slice('/write-barrier/'.length), request);
      const clock = {
        get: async (key: string) => (await this.env.REHEARSAL_CLOCK.get(key))?.text() ?? null,
        put: async (key: string, value: string) => {
          await this.env.REHEARSAL_CLOCK.put(key, value);
        },
      };
      if (new URL(request.url).pathname === '/clock') {
        if (request.method === 'POST') {
          const { at } = await request.json<{ at: string }>();
          await setClock(scope, clock, at);
        }
        return Response.json(
          { at: (await proofTime(scope, clock)).toISOString() },
          { headers: { 'Cache-Control': 'no-store' } },
        );
      }
      const recipients = this.env.REHEARSAL_RECIPIENTS.split(',').map((value) => value.trim());
      if (!recipients.length || !recipients.every(fixtureAddress))
        return new Response(null, { status: 503 });
      if (new URL(request.url).pathname === '/deliver') {
        const mail = await request.json<EmailMessage>();
        if (!recipients.includes(mail.to)) return new Response(null, { status: 403 });
        return Response.json(await this.mailbox.send(scope, mail.to, mail), {
          headers: { 'Cache-Control': 'no-store' },
        });
      }
      const { recipient, subscriptionId } = await request.json<{
        recipient: string;
        subscriptionId?: string;
      }>();
      if (!recipients.includes(recipient)) return new Response(null, { status: 403 });
      if (
        subscriptionId !== undefined &&
        (typeof subscriptionId !== 'string' ||
          !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(subscriptionId))
      )
        return new Response(null, { status: 400 });
      if (path === '/unsubscribe') {
        if (!subscriptionId) return new Response(null, { status: 400 });
        const listener = this.listeners.get(recipient);
        if (listener?.id === subscriptionId) listener.close();
        return new Response(null, { status: 204 });
      }
      if (this.listeners.has(recipient)) return new Response(null, { status: 409 });
      let stop: () => void;
      let timer: ReturnType<typeof setTimeout>;
      const id = subscriptionId ?? crypto.randomUUID();
      const cancel = () => {
        clearTimeout(timer);
        stop?.();
        if (this.listeners.get(recipient)?.id === id) this.listeners.delete(recipient);
      };
      const stream = new ReadableStream<Uint8Array>({
        start: (controller) => {
          const encoder = new TextEncoder();
          stop = this.mailbox.subscribe(scope, recipient, (mail) => {
            cancel();
            controller.enqueue(encoder.encode(JSON.stringify(mail) + '\n'));
            controller.close();
          });
          const close = () => {
            cancel();
            controller.close();
          };
          this.listeners.set(recipient, { id, close });
          timer = setTimeout(close, 60000);
          controller.enqueue(encoder.encode('\n'));
        },
        cancel,
      });
      return new Response(stream, {
        headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' },
      });
    } catch {
      return new Response(null, { status: 503 });
    }
  }
}
