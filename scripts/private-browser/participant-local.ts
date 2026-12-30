import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { chromium } from '@playwright/test';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { createTestHarness } from 'wrangler';
import type { Env } from '../../apps/api/src/env';
import { seedLocalDatabase } from '../../apps/api/src/db/seedData';
import { webOrigin, apiOrigin } from './gateway';
import { checkInquiries, listen } from './participant-browser';
import { observedSend } from './participant';
import { rehearsalConfigs } from './prepare-rehearsal';

// Use the pinned browser assets, local Worker sources and disposable storage.
// No hosted bindings, existing participant data or deployment credentials.
export async function localInquiryCheck(
  archive: string,
  stage: (step: string) => void,
  interactive = false,
) {
  const recipient = 'inquiries@example.invalid';
  const configs = rehearsalConfigs(
    { target: 'private-candidate', run: 'check-local' },
    crypto.randomUUID(),
    [recipient],
    webOrigin,
    apiOrigin,
    'on',
  );
  configs.web.assets.directory = join(archive, 'build/apps/web/build/client');
  configs.web.main = join(archive, 'web-module/worker.js');
  const dir = await mkdtemp(join(tmpdir(), 'ri-local-check-'));
  try {
    const workers = [];
    for (const [key, config] of Object.entries(configs)) {
      const configPath = join(dir, key + '.jsonc');
      await writeFile(configPath, JSON.stringify(config));
      workers.push({
        configPath,
        ...(key === 'api' ? { vars: { RATE_LIMIT_KEY: 'synthetic-rate-key-only' } } : {}),
      });
    }
    const server = createTestHarness({ root: dir, workers });
    try {
      await server.listen();
      const api = server.getWorker<Env>(configs.api.name);
      await api.applyD1Migrations('DB');
      const { DB } = await api.getEnv();
      await seedLocalDatabase(DB, true);
      const { ASSETS } = await server.getWorker<{ ASSETS: Fetcher }>(configs.web.name).getEnv();
      // Direct harness dispatch does not apply the static assets routing layer.
      const service = (key: 'api' | 'web' | 'tester') => ({
        async fetch(request: Request) {
          if (
            key === 'web' &&
            !['/', ...configs.web.assets.run_worker_first].includes(new URL(request.url).pathname)
          )
            return ASSETS.fetch(request.url);
          const response = await server.getWorker(configs[key].name).fetch(request.url, {
            method: request.method,
            headers: Object.fromEntries(request.headers),
            ...(request.body ? { body: await request.arrayBuffer() } : {}),
            redirect: 'manual',
          });
          return new Response(response.body as ReadableStream<Uint8Array> | null, {
            status: response.status,
            headers: Object.fromEntries(response.headers),
          });
        },
      });
      const services = { API: service('api'), WEB: service('web'), TESTER: service('tester') };
      await checkInquiries(services, recipient, !interactive, stage, true);
      stage('local delivery count');
      assert(
        (await DB.prepare(
          "SELECT count(*) AS n FROM audit_events WHERE action='inquiry.send' AND outcome='ok'",
        ).first('n')) === (interactive ? 1 : 2),
      );
      if (interactive) {
        stage('local desktop practice');
        const servers: Server[] = [];
        const browser = await chromium.launch({ channel: 'chrome', headless: false });
        try {
          const send = (request: Request) =>
            observedSend(
              services.TESTER.fetch,
              recipient,
              () => services.API.fetch(request),
              () => {
                console.log('Local synthetic receipt observed.');
              },
            );
          servers.push(await listen(apiOrigin, 'desktop', services.API, send));
          servers.push(await listen(webOrigin, 'desktop', services.WEB, send));
          const page = await browser.newPage({ viewport: null });
          assert((await page.goto(webOrigin + '/'))?.status() === 200);
          await page.getByRole('main').waitFor();
          console.log(
            'Ready for local desktop practice. Use fictional details only. Close this browser to finish.',
          );
          await new Promise<void>((done) => browser.once('disconnected', () => done()));
        } finally {
          await browser.close().catch(() => {});
          for (const s of servers) {
            s.close();
            s.closeAllConnections();
          }
        }
      }
    } finally {
      await server.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 });
  }
}
