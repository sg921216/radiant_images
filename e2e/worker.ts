// Test-only entrypoint. The production Worker never imports this module.
import { DurableObject } from 'cloudflare:workers';
import { createApp } from '../apps/api/src';
import { withWriteAdmission } from '../apps/api/src/services/writeAdmission';
import { ScheduledOperations } from '../apps/api/src/services/scheduledOperations';
import type { Env } from '../apps/api/src/env';
import { resetSynthetic } from './adapter';
import { transitionSharing } from './sharing-transition';
import { changeDiscovery } from './discovery-data';
import { assertLocalTarget } from '../scripts/local-target';
import {
  barrierControls,
  rehearsalWriteDatabase,
  WriteBarrier,
} from '../scripts/private-browser/write-barrier';
import { sha256 } from '../apps/api/src/services/crypto';
import { InvalidImage, type VerifiedImages } from '../apps/api/src/services/imageProvider';
import { seedPerformanceData } from './performance-data';
import {
  galleryUploadSchema,
  idSchema,
  imageHeader,
  IMAGE_VARIANTS,
  SERVICE_CATEGORY_IDS,
} from '../packages/shared/src';
type Mode = 'accepted' | 'rejected' | 'lost' | 'captcha_failed' | 'captcha_outage';
type HarnessEnv = Env & { DECODER_ORIGIN?: string };
export class SyntheticOperations extends ScheduledOperations {
  resetRelease() {
    return this.ctx.storage.deleteAll();
  }
}

async function settingsHold(env: Env, hold: boolean) {
  const stub = env.SCHEDULED_OPERATIONS.getByName('recovery');
  const key = 'release/local/owner';
  const prior = await stub.readRelease(key);
  const releaseId = 'local-release';
  const record = hold
    ? {
        intent: {
          releaseId,
          target: 'local',
          schema: '0004',
          intended: { apiVersion: 'local-api', sharingMode: 'on' },
        },
        phase: 'resume',
        opening: { openingId: crypto.randomUUID(), state: 'requested' },
      }
    : JSON.parse(prior!.value);
  if (!hold) {
    record.phase = 'block';
    record.opening.state = 'confirmed';
    record.opening.outcome = 'blocked';
  }
  if (!(await stub.writeRelease(key, prior?.version ?? null, JSON.stringify(record))))
    throw Error('Concurrent fixture');
  const result = await stub.control(
    'local',
    'release/settings/' + (hold ? 'hold' : 'release'),
    true,
    { releaseId, openingId: record.opening.openingId },
  );
  if (result.status !== 200) throw Error('Fixture hold failed');
}
const initialClock = '2026-11-13T12:00:00.000Z';
export function createSyntheticHarness(
  initial = initialClock,
  persistClock?: (instant: string) => Promise<void>,
) {
  let mode: Mode = 'accepted';
  const barrier = new WriteBarrier();
  let now = new Date(initial);
  async function setClock(value: string) {
    const next = new Date(value);
    await persistClock?.(next.toISOString());
    now = next;
  }
  let sent: string[] = [];
  let arrivals: string[] = [];
  let attempts = 0;
  let providerDelay = 0;
  let sharingEnabled: boolean | undefined;
  const trialDigest = 'a'.repeat(64);
  function testApp(decoderOrigin: string | undefined) {
    const app = createApp({
      now: () => new Date(now),
      proofTime: async () => new Date(now),
      validateImages: async (input) => {
        const body = new FormData();
        for (const name of ['original', 'full', 'card', 'thumb'] as const)
          body.set(name, new Blob([new Uint8Array(input[name])]), name);
        if (!decoderOrigin) throw new Error('Missing local image decoder');
        assertLocalTarget(decoderOrigin);
        const response = await fetch(decoderOrigin + '/validate', {
          method: 'POST',
          body,
          signal: AbortSignal.timeout(20000),
        });
        if (response.status === 400) throw new InvalidImage();
        if (!response.ok) throw new Error('Local image provider unavailable');
        const data = (await response.json()) as { original: VerifiedImages['original'] } & Record<
          'full' | 'card' | 'thumb',
          { width: number; height: number; base64: string }
        >;
        return {
          original: data.original,
          ...Object.fromEntries(
            (['full', 'card', 'thumb'] as const).map((name) => [
              name,
              {
                width: data[name].width,
                height: data[name].height,
                bytes: Uint8Array.from(atob(data[name].base64), (c) => c.charCodeAt(0)),
              },
            ]),
          ),
        } as VerifiedImages;
      },
      fetch: async (input, init) => {
        if (providerDelay) await new Promise((resolve) => setTimeout(resolve, providerDelay));
        const url = String(input);
        if (url === 'https://oauth2.googleapis.com/token')
          return Response.json({ access_token: 'synthetic-token' });
        if (url.includes('turnstile/v0/siteverify')) {
          if (mode === 'captcha_outage') throw new Error('synthetic outage');
          return Response.json({
            success: mode !== 'captcha_failed',
            hostname: '127.0.0.1',
            action: 'inquiry',
          });
        }
        if (url.endsWith('/settings/sendAs'))
          return Response.json({
            sendAs: [
              { sendAsEmail: 'owner@example.invalid', isPrimary: true },
              { sendAsEmail: 'portraits@example.invalid', verificationStatus: 'accepted' },
            ],
          });
        if (url.endsWith('/messages/send')) {
          attempts++;
          if (mode === 'rejected') return new Response('', { status: 403 });
          sent.push(String(init?.body));
          arrivals.push(new Date().toISOString());
          if (mode === 'lost') throw new Error('synthetic response loss');
          return Response.json({ id: `synthetic-${sent.length}` });
        }
        throw new Error('Unapproved external provider boundary');
      },
    });
    // A known tag lets the browser test CORS before the pricing reader emits its own.
    app.get('/admin/fixture-edit-tag', (c) => {
      c.header('ETag', '"00000000000000000000000000000001"');
      return c.body(null, 200);
    });
    return app;
  }
  let app: ReturnType<typeof testApp> | undefined;
  return {
    async fetch(request: Request, env: HarnessEnv) {
      assertLocalTarget(env.WEB_ORIGIN);
      assertLocalTarget(env.API_ORIGIN);
      const url = new URL(request.url);
      if (url.pathname.startsWith('/__test/')) {
        assertLocalTarget(url.href);
        if (request.headers.get('X-Synthetic-Test') !== 'local-only')
          return new Response('', { status: 403 });
        if (barrierControls.includes(request.method + ' ' + url.pathname.slice('/__test'.length)))
          return barrier.fetch(url.pathname.split('/').pop()!, request);
        if (url.pathname === '/__test/discovery' && request.method === 'POST')
          return changeDiscovery(env, await request.json());
        if (url.pathname === '/__test/reset' && request.method === 'POST') {
          if (env.RELEASE_TARGET === 'local') {
            const local = env.SCHEDULED_OPERATIONS.getByName(
              'recovery',
            ) as DurableObjectStub<ScheduledOperations> & { resetRelease(): Promise<void> };
            await local.resetRelease();
          }
          await resetSynthetic(env);
          mode = 'accepted';
          providerDelay = 0;
          sharingEnabled = undefined;
          sent = [];
          arrivals = [];
          attempts = 0;
          await setClock(initialClock);
          return Response.json({ ok: true });
        }
        if (url.pathname === '/__test/control' && request.method === 'POST') {
          const value = (await request.json()) as {
            mode?: Mode;
            now?: string;
            checklistFailure?: boolean;
            historyFailure?: boolean;
            providerDelay?: number;
            sharingEnabled?: boolean;
            qualifyPortraitSender?: boolean;
            settingsHold?: boolean;
            operation?: 'promote' | 'activate-sharing';
            clientId?: string;
          };
          if (value.operation) {
            if (!value.clientId || !['promote', 'activate-sharing'].includes(value.operation))
              return new Response(null, { status: 400 });
            const authorization = request.headers.get('Authorization') ?? '';
            return transitionSharing(env, value.operation, value.clientId, {
              get enabled() {
                return sharingEnabled ?? env.SESSION_SHARING_ENABLED === 'true';
              },
              deploy: async (enabled) => {
                sharingEnabled = enabled;
                await setClock(new Date(now.getTime() + 1).toISOString());
              },
              attempts: () => attempts,
              send: async (path, method, data) => {
                const probe = new Request(env.API_ORIGIN + path, {
                  method,
                  headers: {
                    'Content-Type': 'application/json',
                    Origin: env.WEB_ORIGIN,
                    ...(path.startsWith('/admin/') && { Authorization: authorization }),
                  },
                  ...(data && { body: JSON.stringify(data) }),
                });
                const bindings = {
                  ...env,
                  SESSION_SHARING_ENABLED: String(sharingEnabled),
                  VERIFICATION_DELIVERY_DIGEST: trialDigest,
                };
                const handler = (app ??= testApp(env.DECODER_ORIGIN));
                return withWriteAdmission(probe, bindings, (b) => handler.fetch(probe, b));
              },
            });
          }
          if (value.settingsHold !== undefined) await settingsHold(env, value.settingsHold);
          if (value.mode) mode = value.mode;
          if (value.now) await setClock(value.now);
          if (value.sharingEnabled !== undefined) sharingEnabled = value.sharingEnabled;
          if (value.qualifyPortraitSender) {
            const senderProfileId = await sha256(
              JSON.stringify(['owner@example.invalid', 'portraits@example.invalid']),
            );
            await env.RECOVERY.put(
              `verification-delivery/${trialDigest}/${senderProfileId}.json`,
              JSON.stringify({
                status: 'passed',
                deliveryDigest: trialDigest,
                senderProfileId,
                started: 10,
                summaryCount: 10,
                receivedWithinFiveMinutes: 10,
              }),
            );
          }
          if (value.providerDelay !== undefined)
            providerDelay = value.providerDelay === 200 ? 200 : 0;
          if (value.checklistFailure === true)
            await env.DB.exec(
              "CREATE TRIGGER IF NOT EXISTS synthetic_checklist_failure BEFORE INSERT ON client_checklist_state BEGIN SELECT RAISE(ABORT,'synthetic checklist failure'); END;",
            );
          if (value.checklistFailure === false)
            await env.DB.exec('DROP TRIGGER IF EXISTS synthetic_checklist_failure');
          if (value.historyFailure === true)
            await env.DB.exec(
              "CREATE TRIGGER IF NOT EXISTS synthetic_history_failure BEFORE INSERT ON client_emails BEGIN SELECT RAISE(ABORT,'synthetic history failure'); END;",
            );
          if (value.historyFailure === false)
            await env.DB.exec('DROP TRIGGER IF EXISTS synthetic_history_failure');
          return Response.json({ ok: true });
        }
        if (url.pathname === '/__test/performance' && request.method === 'POST')
          return Response.json(await seedPerformanceData(env, now));
        if (url.pathname === '/__test/fixture-image' && request.method === 'POST') {
          const form = await request.formData();
          const id = idSchema.parse(form.get('id'));
          const metadata = galleryUploadSchema.parse(JSON.parse(String(form.get('metadata'))));
          for (const variant of ['full', 'card', 'thumb'] as const) {
            const part = form.get(variant);
            if (!(part instanceof File) || part.size > IMAGE_VARIANTS[variant].bytes)
              return new Response('', { status: 400 });
            const bytes = new Uint8Array(await part.arrayBuffer()),
              info = imageHeader(bytes);
            if (
              info.mime !== 'image/webp' ||
              info.hasMetadata ||
              info.animated ||
              Math.max(info.width, info.height) > IMAGE_VARIANTS[variant].edge
            )
              return new Response('', { status: 400 });
            await env.MEDIA.put(`images/${id}/${variant}.webp`, bytes, {
              httpMetadata: { contentType: 'image/webp' },
            });
            if (variant === 'full')
              await env.MEDIA.put(`originals/${id}/source`, bytes, {
                httpMetadata: { contentType: 'image/webp' },
              });
          }
          await env.DB.prepare(
            'INSERT INTO gallery_images(id,category_id,alt_text,sort_order,width,height,original_mime,original_bytes,original_width,original_height) VALUES (?,?,?,(SELECT COUNT(*) FROM gallery_images),?,?,?,?,?,?)',
          )
            .bind(
              id,
              metadata.tag === 'general' ? null : SERVICE_CATEGORY_IDS[metadata.tag],
              metadata.altText,
              metadata.width,
              metadata.height,
              metadata.originalMime,
              metadata.originalBytes,
              metadata.width,
              metadata.height,
            )
            .run();
          return Response.json({ ok: true });
        }
        if (url.pathname === '/__test/grant' && request.method === 'POST') {
          const code = 'synthetic-identity-grant-00000000000000000000';
          await env.DB.prepare(
            'INSERT OR REPLACE INTO exchange_codes (code_hash,owner_email,created_at,expires_at) VALUES (?,?,?,?)',
          )
            .bind(
              await sha256(code),
              'owner@example.invalid',
              now.toISOString(),
              new Date(now.getTime() + 60000).toISOString(),
            )
            .run();
          return Response.json({ code });
        }
        if (url.pathname === '/__test/clock' && request.method === 'GET')
          return Response.json(
            { now: now.toISOString() },
            { headers: { 'Cache-Control': 'no-store' } },
          );
        if (url.pathname === '/__test/messages' && request.method === 'GET')
          return Response.json(
            { count: sent.length, messages: sent, arrivals, attempts },
            { headers: { 'Cache-Control': 'no-store' } },
          );
        return new Response('', { status: 404 });
      }
      const bindings = {
        ...env,
        DB: rehearsalWriteDatabase(request, env.DB, (operationId) =>
          barrier.fetch(
            'arrive',
            new Request('https://fixture.invalid/write-barrier/arrive', {
              method: 'POST',
              body: JSON.stringify({ operationId }),
            }),
          ),
        ),
        SESSION_SHARING_ENABLED: String(sharingEnabled ?? env.SESSION_SHARING_ENABLED === 'true'),
        VERIFICATION_DELIVERY_DIGEST: trialDigest,
      };
      app ??= testApp(env.DECODER_ORIGIN);
      const api = app;
      return withWriteAdmission(request, bindings, (admitted) => api.fetch(request, admitted));
    },
  };
}

// Keep a worker's controls, mail and application together across requests from separate browser contexts.
export class SyntheticCoordinator extends DurableObject<HarnessEnv> {
  private readonly harness: Promise<ReturnType<typeof createSyntheticHarness>>;
  constructor(ctx: DurableObjectState, env: HarnessEnv) {
    super(ctx, env);
    this.harness = ctx.blockConcurrencyWhile(async () =>
      createSyntheticHarness(await ctx.storage.get<string>('fixture-clock'), (instant) =>
        ctx.storage.put('fixture-clock', instant),
      ),
    );
  }
  async fetch(request: Request) {
    return (await this.harness).fetch(request, this.env);
  }
}
export default {
  fetch(request: Request, env: HarnessEnv & { SYNTHETIC_COORDINATOR: DurableObjectNamespace }) {
    assertLocalTarget(env.API_ORIGIN);
    assertLocalTarget(env.WEB_ORIGIN);
    return env.SYNTHETIC_COORDINATOR.getByName('local').fetch(request);
  },
};
