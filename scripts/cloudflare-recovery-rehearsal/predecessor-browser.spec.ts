import { expect, test } from '@playwright/test';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createTestHarness, unstable_splitSqlQuery } from 'wrangler';
import { seedLocalDatabase } from '../../apps/api/src/db/seedData';
import publication from '../../e2e/fixtures/recovered-publication.json' with { type: 'json' };
import { unpackRelease } from '../release-package';
import { readPredecessorSite } from '../release-publication';

// Dispatch the browser's compiled HTTPS URLs to the two archive entry points.
// No live target, login, mail adapter or synthetic API response is involved.
test('packaged Home and Family display the bounded feed and remove a withdrawn portrait', async ({
  context,
  page,
}) => {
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
  const local = {
    compatibility_date: '2026-11-13',
    workers_dev: false,
    preview_urls: false,
    no_bundle: true,
  };
  const classes = ['JpegValidator', 'GalleryMutations', 'ScheduledOperations', 'BulkReads'];
  const server = createTestHarness({
    root: stage,
    workers: [
      {
        config: {
          ...local,
          name: 'bounded-web',
          main: join(archive, 'web/worker.js'),
          assets: {
            directory: join(archive, 'assets'),
            binding: 'ASSETS',
            html_handling: 'drop-trailing-slash',
            run_worker_first: ['/admin', '/admin/*', '/q/*'],
          },
        },
      },
      {
        config: {
          ...local,
          name: 'bounded-api',
          services: [{ binding: 'PRIVATE_WEB', service: 'bounded-web' }],
          main: join(archive, 'api/index.js'),
          compatibility_flags: ['nodejs_compat'],
          vars: { WEB_ORIGIN, API_ORIGIN, SESSION_SHARING_ENABLED: 'false' },
          d1_databases: [
            {
              binding: 'DB',
              database_name: 'local-browser',
              database_id: '00000000-0000-0000-0000-000000000001',
            },
          ],
          r2_buckets: [
            { binding: 'MEDIA', bucket_name: 'local-media' },
            { binding: 'RECOVERY', bucket_name: 'local-recovery' },
          ],
          durable_objects: {
            bindings: classes.map((class_name, i) => ({
              class_name,
              name: ['JPEG_VALIDATOR', 'GALLERY_MUTATIONS', 'SCHEDULED_OPERATIONS', 'BULK_READS'][
                i
              ]!,
            })),
          },
          migrations: [{ tag: 'local', new_sqlite_classes: classes }],
        },
      },
    ],
  });
  try {
    unpackRelease(readFileSync(RI_PREDECESSOR_ZIP), RELEASE_PACKAGE_SHA256, archive);
    await server.listen();
    const api = server.getWorker<{ DB: D1Database; MEDIA: R2Bucket; PRIVATE_WEB: Fetcher }>(
      'bounded-api',
    );
    const { DB, MEDIA, PRIVATE_WEB } = await api.getEnv();
    for (const name of ['0001_initial', '0002_lifecycle', '0003_restore_state']) {
      const statements = unstable_splitSqlQuery(
        readFileSync('apps/api/src/db/migrations/' + name + '.sql', 'utf8'),
      );
      await DB.batch(statements.map((sql) => DB.prepare(sql)));
    }
    await seedLocalDatabase(DB, true, '001');
    const photo = publication.photos.withdrawn;
    await DB.prepare(
      'INSERT INTO gallery_images (id,tag,alt_text,sort_order,width,height,original_width,original_height,original_mime,original_bytes) VALUES (?,?,?,0,3,3,3,3,?,?)',
    )
      .bind(
        photo.id,
        publication.service,
        photo.altText,
        'image/webp',
        Buffer.from(photo.webp.full, 'base64').length,
      )
      .run();
    for (const [variant, bytes] of Object.entries(photo.webp))
      await MEDIA.put(
        'images/' + photo.id + '/' + variant + '.webp',
        Buffer.from(bytes, 'base64'),
        { httpMetadata: { contentType: 'image/webp' } },
      );
    const feed = API_ORIGIN + '/public/001/bootstrap';
    const site = await readPredecessorSite(
      async (request) => {
        if (new URL(request.url).origin === WEB_ORIGIN) return PRIVATE_WEB.fetch(request);
        const response = await api.fetch(request.url);
        return new Response(await response.arrayBuffer(), {
          status: response.status,
          headers: Object.fromEntries(response.headers),
        });
      },
      API_ORIGIN,
      WEB_ORIGIN,
      readFileSync(join(archive, 'assets/index.html')),
    );
    expect(site.archived).toMatchObject({ gallery: [] });
    expect(site.bounded).toMatchObject({ gallery: [{ id: photo.id }] });
    const reads = new Set<string>();
    await context.route('**/*', async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const worker = url.origin === WEB_ORIGIN ? server : url.origin === API_ORIGIN ? api : null;
      if (!worker || req.method() !== 'GET') return route.abort();
      if (url.pathname.endsWith('/bootstrap')) reads.add(url.href);
      const response = await worker.fetch(url.href, { headers: req.headers(), redirect: 'manual' });
      const headers = Object.fromEntries(response.headers);
      delete headers['content-encoding'];
      delete headers['content-length'];
      await route.fulfill({
        status: response.status,
        headers,
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
    const tabs = [page, await context.newPage()];
    for (const [i, tab] of tabs.entries()) {
      const response = await tab.goto(WEB_ORIGIN + (i ? '/family' : '/'));
      expect(response?.status()).toBe(200);
      const portrait = tab.getByAltText(photo.altText);
      await expect(portrait).toBeVisible();
      await expect
        .poll(() => portrait.evaluate((image) => (image as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0);
    }
    await DB.prepare('DELETE FROM gallery_images WHERE id=?').bind(photo.id).run();
    for (const tab of tabs) {
      const refreshed = tab.waitForResponse(feed);
      await tab.evaluate(() => window.dispatchEvent(new Event('focus')));
      expect((await refreshed).status()).toBe(200);
      await expect(tab.getByAltText(photo.altText)).toHaveCount(0);
    }
    expect([...reads]).toEqual([feed]);
  } finally {
    await context.unrouteAll({ behavior: 'wait' });
    await server.close();
    if (dirname(stage) === parent && realpathSync(stage) === stage)
      rmSync(stage, { recursive: true, maxRetries: 5, retryDelay: 200 });
  }
});
