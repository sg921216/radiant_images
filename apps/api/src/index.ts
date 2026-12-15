import { authRoutes } from './routes/auth';
import { publicRoutes } from './routes/public';
import { imageRoutes } from './routes/images';
import { inquiryRoutes } from './routes/inquiries';
import { contentRoutes } from './routes/admin/content';
import { categoryRoutes } from './routes/admin/categories';
import { testimonialRoutes } from './routes/admin/testimonials';
import { siteContentRoutes } from './routes/admin/siteContent';
import { pricingRoutes } from './routes/admin/pricing';
import { galleryRoutes } from './routes/admin/gallery';
import { bannerRoutes } from './routes/admin/banners';
import { configRoutes } from './routes/admin/config';
import { clientRoutes } from './routes/admin/clients';
import { clientSessionRoutes } from './routes/clientSession';
import { SessionLimit } from './services/clientSession';
import { sessionShareRoutes } from './routes/admin/sessionShare';
import { inquirySharingMode, trialReadRoutes } from './routes/admin/trialRead';
import type { TrialKey } from '../../../scripts/live-mail-trial';
import { checklistRoutes } from './routes/admin/checklist';
import { templateRoutes } from './routes/admin/templates';
import { questionMasterRoutes } from './routes/admin/questionnaire';
import { clientMessageRoutes } from './routes/admin/clientMessages';
import { questionnaireRoutes } from './routes/questionnaire';
import { currentPricing } from './services/pricing';
import { requireOwner } from './middleware/requireOwner';
import { Hono } from 'hono';
import { TrieRouter } from 'hono/router/trie-router';
import { cors } from 'hono/cors';
import { LIMITS } from '@radiant/shared';
import type { AppEnv } from './env';
import { ApiFault } from './middleware/validate';
import { rateLimit } from './middleware/rateLimit';
import { productionRuntime, type Runtime } from './services/runtime';
import { audit, fallbackAudit } from './services/audit';
import { publicationActions, PublicationRefusal, ownerSaveSection } from './services/publication';
import { restoreStatus } from './services/backup';
import { scheduled } from './scheduled';
import { withWriteAdmission } from './services/writeAdmission';
import { authenticate } from './services/session';
import { isGalleryMutation } from './services/galleryMutations';
import { bulkReadKey } from './services/bulkReads';
import { TrialConfiguration } from '../../../scripts/live-mail-trial-configuration';
import { trialStore } from '../../../scripts/live-mail-trial-store';
import { WorkerEntrypoint } from 'cloudflare:workers';
import type { Env } from './env';
import { readConfig } from './services/config';
import { inspectSender } from './services/email';
import { sha256 } from './services/crypto';
import { senderProfileId } from './services/verificationDelivery';
import { ulid } from 'ulid';
export { JpegValidator } from './services/jpegValidator';
export { GalleryMutations } from './services/galleryMutations';
export { ScheduledOperations } from './services/scheduledOperations';
export { ReleaseOperations } from './releaseOperations';
export { BulkReads } from './services/bulkReads';
export function createApp(
  runtime: Runtime = productionRuntime,
  coordinateResources = false,
  reserveGalleryUpload?: () => Promise<number>,
) {
  // Register the route tree during construction. The default SmartRouter compiles
  // every route on the first request, consuming the Free Worker's CPU headroom.
  const app = new Hono<AppEnv>({ router: new TrieRouter() });
  app.use('*', async (c, next) => {
    c.set('requestId', c.env.releaseOperationId ?? c.env.trialDispatchId ?? crypto.randomUUID());
    c.header('X-Request-Id', c.get('requestId'));
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('Cache-Control', 'no-store');
    if (c.req.path.startsWith('/client-session/')) c.header('X-Robots-Tag', 'noindex, nofollow');
    c.header(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    );
    c.header('Strict-Transport-Security', 'max-age=31536000');
    if (await restoreStatus(c.env)) {
      const section = ownerSaveSection(c.req.method, c.req.path);
      if (section)
        fallbackAudit(
          {
            action: publicationActions[section],
            outcome: 'error',
            requestId: c.get('requestId'),
          },
          'maintenance',
        );
      return c.json(
        { error: { code: 'maintenance', message: 'The website is temporarily unavailable.' } },
        503,
      );
    }
    await next();
  });
  app.use(
    '*',
    cors({
      origin: (origin, c) => (origin === c.env.WEB_ORIGIN ? origin : ''),
      allowHeaders: ['Content-Type', 'Authorization', 'If-Match'],
      exposeHeaders: ['ETag'],
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      credentials: false,
      maxAge: 600,
    }),
  );
  app.use('*', async (c, next) => {
    const readKey = coordinateResources && bulkReadKey(c.req.method, c.req.path);
    if (readKey) {
      if (readKey !== 'public')
        await authenticate(c.env, c.req.header('Authorization'), runtime.now());
      const reader = c.env.BULK_READS.getByName(readKey);
      const response =
        readKey === 'public'
          ? await reader.publicBootstrap(c.req.raw)
          : await reader.fetch(c.req.raw);
      if (readKey === 'public' && response.status === 200)
        c.header('Cache-Control', response.headers.get('Cache-Control') ?? 'no-store');
      return c.newResponse(response.body, response);
    }
    if (coordinateResources && isGalleryMutation(c.req.method, c.req.path)) {
      await authenticate(c.env, c.req.header('Authorization'), runtime.now());
      if (!c.env.GALLERY_MUTATIONS)
        throw new ApiFault(
          500,
          'image_validation_unavailable',
          'Image processing is unavailable. No change was made.',
        );
      const response = await c.env.GALLERY_MUTATIONS.getByName('portfolio').fetch(c.req.raw);
      // The coordinator owns the mutation and its audit. Expose its correlation ID to the owner.
      const mutationId = response.headers.get('X-Request-Id');
      if (mutationId) c.header('X-Request-Id', mutationId);
      if (
        response.status === 429 &&
        !mutationId &&
        ownerSaveSection(c.req.method, c.req.path) === 'home'
      ) {
        c.header('Retry-After', response.headers.get('Retry-After') ?? '2');
        throw new ApiFault(
          429,
          'rate_limited',
          'Another photo change is in progress. Try again shortly.',
        );
      }
      return c.newResponse(response.body, response);
    }
    if (c.req.raw.body && !['GET', 'HEAD'].includes(c.req.method)) {
      const limit =
        c.req.path === '/admin/gallery' && c.req.method === 'POST'
          ? LIMITS.uploadBytes
          : LIMITS.jsonBytes;
      const declared = Number(c.req.header('Content-Length') ?? 0);
      if (declared > limit)
        throw new ApiFault(413, 'payload_too_large', 'The request is too large.');
      const reader = c.req.raw.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > limit) {
          await reader.cancel();
          throw new ApiFault(413, 'payload_too_large', 'The request is too large.');
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      c.req.raw = new Request(c.req.raw, { body: bytes });
    }
    await next();
  });
  app.use('/inquiries', async (c, next) =>
    c.req.method === 'POST' ? rateLimit(runtime, 'inquiry', 5, 600)(c, next) : next(),
  );
  app.use('/auth/google/*', rateLimit(runtime, 'auth', 10, 600));
  app.use('/auth/exchange', rateLimit(runtime, 'auth', 10, 600));
  app.use('/questionnaire/:token', async (c, next) =>
    c.req.method === 'POST' ? rateLimit(runtime, 'questionnaire', 5, 600)(c, next) : next(),
  );
  app.notFound((c) =>
    c.json({ error: { code: 'not_found', message: 'This resource was not found.' } }, 404),
  );
  app.onError(async (error, c) => {
    const group = (
      {
        '/client-session/request-code': 'delivery',
        '/client-session/verify': 'verification',
        '/client-session/view': 'sharing',
        '/client-session/forget': 'sharing',
      } as Record<string, string>
    )[c.req.path];
    if (group) {
      const code = error instanceof ApiFault ? error.code : 'internal_error';
      const event = {
        actor: 'system',
        action: group + '.failed',
        outcome: 'error' as const,
        requestId: c.get('requestId'),
        detail: { code },
      };
      await audit(c.env.DB, event).catch(() => fallbackAudit(event, code));
    }
    if (error instanceof SessionLimit) {
      c.header('Retry-After', String(error.seconds));
      if (c.req.header('Origin') === c.env.WEB_ORIGIN)
        c.header('Access-Control-Expose-Headers', 'ETag, Retry-After');
    }
    const section =
      error instanceof PublicationRefusal
        ? error.section
        : ownerSaveSection(c.req.method, c.req.path);
    if (section) {
      const event = {
        actor: c.get('owner')?.email ?? 'system',
        action: publicationActions[section],
        outcome: 'error' as const,
        requestId: c.get('requestId'),
        detail: { code: error instanceof ApiFault ? error.code : 'mutation_failed' },
      };
      try {
        await audit(c.env.DB, event);
      } catch {
        fallbackAudit(event, event.detail.code);
      }
    }
    if (error instanceof ApiFault)
      return c.json(
        {
          error: {
            code: error.code,
            message: error.message,
            ...(error.fields ? { fields: error.fields } : {}),
            ...(error.retryable === undefined ? {} : { retryable: error.retryable }),
          },
        },
        error.status,
      );
    if (!section)
      fallbackAudit(
        { action: 'request.failed', outcome: 'error', requestId: c.get('requestId') },
        'internal_error',
      );
    return c.json(
      {
        error: { code: 'internal_error', message: 'Something went wrong. Please try again later.' },
      },
      500,
    );
  });
  app.use('/admin/*', requireOwner(runtime, true));
  app.route('/admin/trial-read', trialReadRoutes(runtime));
  app.use('/admin/*', async (c, next) => {
    if (
      c.env.TRIAL_TARGET !== 'live-mail-trial' ||
      ['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)
    )
      return next();
    const gate = new TrialConfiguration(trialStore(c.env.RECOVERY));
    const edit = await gate.beginEdit('settings').catch(() => {
      c.header('Retry-After', '60');
      throw new ApiFault(
        503,
        'maintenance',
        'The trial is holding settings. Try again after handoff.',
      );
    });
    try {
      await next();
    } finally {
      await gate.endEdit(edit);
    }
  });
  app.use('/admin/gallery', async (c, next) => {
    if (c.req.method === 'POST' && reserveGalleryUpload) {
      const retryAfter = await reserveGalleryUpload();
      if (retryAfter > 0) {
        c.header('Retry-After', String(retryAfter));
        throw new ApiFault(
          429,
          'rate_limited',
          'The 30-day photo upload allowance is used up. Try again later.',
        );
      }
    }
    await next();
  });
  app.route('/auth', authRoutes(runtime));
  app.route('/public', publicRoutes(runtime));
  app.route('/images', imageRoutes);
  app.route('/inquiries', inquiryRoutes(runtime));
  app.route('/admin', contentRoutes(runtime));
  app.route('/admin/categories', categoryRoutes);
  app.route('/admin/testimonials', testimonialRoutes(runtime));
  app.route('/admin', siteContentRoutes(runtime));
  app.route('/admin/pricing', pricingRoutes(runtime));
  app.route('/admin/gallery', galleryRoutes(runtime));
  app.route('/admin/banners', bannerRoutes(runtime));
  app.route('/admin/config', configRoutes(runtime));
  app.route('/admin/clients', clientRoutes(runtime));
  app.route('/admin/clients', sessionShareRoutes(runtime));
  app.route('/admin', checklistRoutes(runtime));
  app.route('/admin/templates', templateRoutes(runtime));
  app.route('/admin/questionnaire', questionMasterRoutes(runtime));
  app.route('/admin/clients', clientMessageRoutes(runtime));
  app.route('/questionnaire', questionnaireRoutes(runtime));
  app.route('/client-session', clientSessionRoutes(runtime));
  app.get('/pricing', async (c) => {
    const pricing = await currentPricing(c.env.DB);
    c.header('Cache-Control', 'public, max-age=0, s-maxage=20, must-revalidate');
    return c.json(pricing);
  });
  return app;
}
const app = createApp(productionRuntime, true);
async function serve(request: Request, env: Env, ctx: ExecutionContext) {
  if (env.TRIAL_TARGET !== 'live-mail-trial')
    return withWriteAdmission(request, env, (bindings) => app.fetch(request, bindings, ctx));
  const path = new URL(request.url).pathname;
  if (
    request.method === 'POST' &&
    ['/inquiries', '/client-session/request-code'].includes(path) &&
    !env.trialDispatchId
  )
    return new Response(null, { status: 403 });
  const gate = new TrialConfiguration(trialStore(env.RECOVERY));
  return app.fetch(request, { ...env, SESSION_SHARING_ENABLED: String(await gate.enabled()) }, ctx);
}

// Only an explicit private service binding can call these methods.
export class TrialApi extends WorkerEntrypoint<Env> {
  inquirySharingMode(key: TrialKey, probeClient: string) {
    return inquirySharingMode(this.env, key, probeClient, productionRuntime.now());
  }
  async version() {
    if (this.env.TRIAL_TARGET !== 'live-mail-trial' || !this.env.TRIAL_VERSION?.id)
      throw Error('Unavailable trial API');
    return this.env.TRIAL_VERSION.id;
  }
  async profiles() {
    await this.version();
    const config = await readConfig(this.env.DB);
    const sender = await inspectSender(this.env, productionRuntime, config.senderAddress);
    if (sender.status !== 'verified' || !sender.primaryAddress) throw Error('Sender unavailable');
    return {
      sender: await senderProfileId(sender.primaryAddress, config.senderAddress),
      destination: await sha256(config.inquiryRecipient.trim().toLowerCase()),
    };
  }
  async submit(request: Request, version: string, id: string) {
    if (
      version !== (await this.version()) ||
      request.method !== 'POST' ||
      !['/inquiries', '/client-session/request-code'].includes(new URL(request.url).pathname)
    )
      throw Error('Unexpected trial submission');
    const key = 'live-mail-trials/live-mail-trial/responses/' + id;
    const store = trialStore(this.env.RECOVERY);
    const issuance =
      new URL(request.url).pathname === '/client-session/request-code' ? ulid() : null;
    if (!(await store.write(key + '/admission', null, JSON.stringify({ issuance }))))
      return new Response(null, { status: 409 });
    const response = await serve(
      request,
      { ...this.env, trialDispatchId: id, ...(issuance ? { trialIssuanceId: issuance } : {}) },
      this.ctx,
    );
    await this.env.RECOVERY.put(
      key,
      JSON.stringify({ status: response.status, requestId: response.headers.get('X-Request-Id') }),
      { onlyIf: new Headers({ 'If-None-Match': '*' }) },
    );
    return response;
  }
  async settled(id: string) {
    await this.version();
    const key = 'live-mail-trials/live-mail-trial/responses/' + id;
    const store = trialStore(this.env.RECOVERY);
    if (await store.write(key + '/admission', null, 'null')) return 409;
    const admission = await store.read(key + '/admission');
    if (!admission) throw Error('Unreadable API admission');
    const attempt = JSON.parse(admission.value) as { issuance: string | null } | null;
    if (!attempt) return 409;
    const response = await this.env.RECOVERY.get(key);
    if (response) {
      const result = await response.json<{ status: number; requestId: string | null }>();
      return result.requestId === id ? result.status : 502;
    }
    if (attempt.issuance) {
      const accepted = await this.env.DB.prepare(
        'SELECT 1 FROM verification_history_receipts WHERE issuance_id=?1 AND accepted_at IS NOT NULL UNION ALL SELECT 1 FROM client_emails WHERE id=?1 AND gmail_message_id IS NOT NULL LIMIT 1',
      )
        .bind(attempt.issuance)
        .first();
      if (accepted) return 202;
    }
    const audit = await this.env.DB.prepare(
      "SELECT outcome FROM audit_events WHERE request_id=? AND action IN ('inquiry.send','delivery.failed') LIMIT 1",
    )
      .bind(id)
      .first<{ outcome: string }>();
    return audit ? (audit.outcome === 'ok' ? 202 : 502) : null;
  }
}
export default { fetch: serve, scheduled };
