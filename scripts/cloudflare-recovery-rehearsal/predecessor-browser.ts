import { test as base, type Request } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { convertV4MiniflareOptions, Miniflare, Response as LocalResponse } from 'miniflare';
import { unstable_splitSqlQuery } from 'wrangler';
import { seedLocalDatabase } from '../../apps/api/src/db/seedData';
import { unpackRelease } from '../release-package';
import { readPredecessorSite } from '../release-publication';

type Package = {
  DB: D1Database;
  MEDIA: R2Bucket;
  web: string;
  feed: string;
  reads: Set<string>;
  publication: () => ReturnType<typeof readPredecessorSite>;
  mail: { mode: 'accepted' | 'rejected' | 'uncertain'; attempts: number; delivered: number };
  beforeReply?: (request: Request, status: number) => Promise<void>;
};

export const test = base.extend<{ packaged: Package }>({
  packaged: async ({ context }, use) => {
    const { RI_PREDECESSOR_ZIP, RELEASE_PACKAGE_SHA256, WEB_ORIGIN, API_ORIGIN } = process.env;
    if (
      !RI_PREDECESSOR_ZIP ||
      !RELEASE_PACKAGE_SHA256 ||
      !WEB_ORIGIN ||
      !API_ORIGIN ||
      WEB_ORIGIN === API_ORIGIN
    )
      throw Error('Missing package settings');
    const base = resolve('.wrangler');
    mkdirSync(base, { recursive: true });
    const parent = realpathSync(base);
    const stage = mkdtempSync(join(parent, 'browser-001-'));
    const archive = join(stage, 'archive');
    const mail: Package['mail'] = { mode: 'accepted', attempts: 0, delivered: 0 };
    let server: Miniflare | undefined;
    try {
      unpackRelease(readFileSync(RI_PREDECESSOR_ZIP), RELEASE_PACKAGE_SHA256, archive);
      const local = { compatibilityDate: '2026-11-13', modules: true };
      // Run the unchanged upload bytes. Both Workers have only local outbound handlers.
      server = new Miniflare(
        convertV4MiniflareOptions({
          cf: false,
          workers: [
            {
              ...local,
              name: 'bounded-web',
              scriptPath: join(archive, 'web/worker.js'),
              assets: {
                directory: join(archive, 'assets'),
                binding: 'ASSETS',
                assetConfig: { html_handling: 'drop-trailing-slash' },
                run_worker_first: ['/admin', '/admin/*', '/q/*'],
              },
              outboundService: () => new LocalResponse(null, { status: 503 }),
            },
            {
              ...local,
              name: 'bounded-api',
              routes: [API_ORIGIN + '/*'],
              scriptPath: join(archive, 'api/index.js'),
              compatibilityFlags: ['nodejs_compat'],
              bindings: {
                WEB_ORIGIN,
                API_ORIGIN,
                SESSION_SHARING_ENABLED: 'false',
                RELEASE_TARGET: 'local-browser',
                GOOGLE_CLIENT_ID: 'test-client',
                GOOGLE_CLIENT_SECRET: 'test-only',
                GMAIL_REFRESH_TOKEN: 'test-only',
                TURNSTILE_SECRET: 'test-only',
                RATE_LIMIT_KEY: crypto.randomUUID(),
              },
              d1Databases: ['DB'],
              r2Buckets: ['MEDIA', 'RECOVERY'],
              durableObjects: {
                JPEG_VALIDATOR: { className: 'JpegValidator', useSQLite: true },
                GALLERY_MUTATIONS: { className: 'GalleryMutations', useSQLite: true },
                SCHEDULED_OPERATIONS: { className: 'ScheduledOperations', useSQLite: true },
                BULK_READS: { className: 'BulkReads', useSQLite: true },
              },
              outboundService: async (request) => {
                if (request.method === 'POST') {
                  if (request.url === 'https://challenges.cloudflare.com/turnstile/v0/siteverify') {
                    const token = new URLSearchParams(await request.text()).get('response');
                    return LocalResponse.json({
                      success: token?.startsWith('synthetic-captcha-') === true,
                      action: 'inquiry',
                      hostname: new URL(WEB_ORIGIN).hostname,
                    });
                  }
                  if (request.url === 'https://oauth2.googleapis.com/token')
                    return LocalResponse.json({ access_token: 'local-only' });
                  if (
                    request.url === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
                  ) {
                    mail.attempts++;
                    if (mail.mode === 'rejected') return LocalResponse.json({}, { status: 403 });
                    mail.delivered++;
                    return LocalResponse.json(mail.mode === 'accepted' ? { id: 'synthetic' } : {});
                  }
                }
                return new LocalResponse(null, { status: 503 });
              },
            },
          ],
        }),
      );
      const { DB, MEDIA } = await server.getBindings<{ DB: D1Database; MEDIA: R2Bucket }>(
        'bounded-api',
      );
      for (const name of ['0001_initial', '0002_lifecycle', '0003_restore_state']) {
        const statements = unstable_splitSqlQuery(
          readFileSync('apps/api/src/db/migrations/' + name + '.sql', 'utf8'),
        );
        await DB.batch(statements.map((sql) => DB.prepare(sql)));
      }
      await seedLocalDatabase(DB, true, '001');
      const dispatch = server.dispatchFetch;
      const packaged: Package = {
        DB,
        MEDIA,
        mail,
        web: WEB_ORIGIN,
        feed: API_ORIGIN + '/public/001/bootstrap',
        reads: new Set(),
        publication: () =>
          readPredecessorSite(
            async (request) => {
              const response = await dispatch(request.url, { redirect: 'manual' });
              return new Response(await response.arrayBuffer(), {
                status: response.status,
                headers: Object.fromEntries(response.headers),
              });
            },
            API_ORIGIN,
            WEB_ORIGIN,
            readFileSync(join(archive, 'assets/index.html')),
          ),
      };
      await context.route('**/*', async (route) => {
        const req = route.request();
        const url = new URL(req.url());
        const inquiry = url.origin === API_ORIGIN && url.pathname === '/inquiries';
        const method = req.method();
        if (
          (url.origin !== WEB_ORIGIN && url.origin !== API_ORIGIN) ||
          (method !== 'GET' && !(inquiry && ['POST', 'OPTIONS'].includes(method)))
        )
          return route.abort();
        if (url.pathname.endsWith('/bootstrap')) packaged.reads.add(url.href);
        const init = {
          method,
          headers: req.headers(),
          redirect: 'manual' as const,
          ...(method === 'POST' && { body: req.postData() }),
        };
        const response = await dispatch(url.href, init);
        const headers = Object.fromEntries(response.headers);
        delete headers['content-encoding'];
        delete headers['content-length'];
        const body = Buffer.from(await response.arrayBuffer());
        await packaged.beforeReply?.(req, response.status);
        await route.fulfill({ status: response.status, headers, body });
      });
      await use(packaged);
    } finally {
      await context.unrouteAll({ behavior: 'wait' });
      await server?.dispose();
      if (dirname(stage) === parent && realpathSync(stage) === stage)
        rmSync(stage, { recursive: true, maxRetries: 5, retryDelay: 200 });
    }
  },
});
