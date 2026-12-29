import { test, expect } from './fixtures';
import { errors } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { cpus, totalmem, platform, release } from 'node:os';
import { parse } from 'yaml';
import {
  preparePerformance,
  mobileProfile,
  publicUsable,
  performanceSessionCode,
  performanceSessionGrant,
} from './performance-helpers';
import { syntheticCaptcha, apiOrigin, webOrigin, control } from './providers';
import { selectPerformanceReads } from './performance-inventory';
import { benchmarkPhotos, benchmarkTotal, studioBenchmark } from './performance-gallery';
import { assertContract, type ContractDocument } from '../apps/api/tests/helpers/contracts';
test.use({ screenshot: 'off', trace: 'off' });
const runner = {
  os: `${platform()} ${release()}`,
  cpu: cpus()[0]?.model,
  logicalCpus: cpus().length,
  memoryGiB: Math.round(totalmem() / 1024 ** 3),
  playwright: '1.65.1',
  fixture: studioBenchmark
    ? 'Private T050 photographs for local benchmarking'
    : 'Synthetic CI gallery matching the T050 service mix',
  gallery: { ...benchmarkPhotos, total: benchmarkTotal },
  captcha: 'deterministic adapter; 200 ms readiness; not live Turnstile',
  fixtureClock: 'API date fixed to runner time at each reset; native browser clocks',
};
test('all JSON GETs meet nearest-rank p95 with 38 photos and 200 synthetic clients', async ({
  request,
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium' || info.project.name !== 'chromium-desktop',
    'Runner-independent API profile runs once.',
  );
  test.setTimeout(300000);
  const [historical, candidate] = await Promise.all(
    ['001-radiant-images-website', '002-radiant-images-v1-intent'].map(
      async (feature) =>
        parse(
          await readFile('specs/' + feature + '/contracts/openapi.yaml', 'utf8'),
        ) as ContractDocument,
    ),
  );
  const profile = process.env.RI_GET_PROFILE ?? 'release';
  const reads = selectPerformanceReads({ historical: historical!, candidate: candidate!, profile });
  const results: unknown[] = [];
  for (const read of reads) {
    const fixture = await preparePerformance(request);
    const path = read.path
      .replace('{id}', fixture.clientId)
      .replace('{token}', fixture.questionnaireToken);
    const sample = async () => {
      const start = performance.now();
      const response = await request.get(`${apiOrigin()}${path}?_performance=${Date.now()}`, {
        headers: { Authorization: `Bearer ${fixture.ownerToken}`, 'Cache-Control': 'no-cache' },
      });
      const bytes = await response.body();
      const elapsed = performance.now() - start;
      if (response.status() !== 200)
        throw new Error(`Unexpected read status for ${read.path}: ${response.status()}`);
      return {
        elapsed,
        reply: new Response(new Uint8Array(bytes), {
          status: response.status(),
          headers: response.headers(),
        }),
      };
    };
    for (let n = 0; n < 10; n++)
      await assertContract(candidate!, read.template, 'get', (await sample()).reply);
    const samples: number[] = [];
    for (let n = 0; n < 20; n++) {
      const batch = await Promise.all(Array.from({ length: 5 }, sample));
      await Promise.all(
        batch.map((result) => assertContract(candidate!, read.template, 'get', result.reply)),
      );
      samples.push(...batch.map((result) => result.elapsed));
    }
    const p95 = [...samples].sort((a, b) => a - b)[94]!;
    results.push({ operation: read.path, samples, p95 });
    expect.soft(p95, read.path).toBeLessThan(500);
  }
  await info.attach('api-latency.json', {
    body: Buffer.from(JSON.stringify({ runner, profile, results }, null, 2)),
    contentType: 'application/json',
  });
});
for (const operation of ['view', 'verify', 'forget'] as const) {
  test(`independent session ${operation} requests meet the release p95`, async ({
    request,
  }, info) => {
    test.skip(
      info.project.name !== 'chromium-desktop',
      'Runner-independent API profile runs once.',
    );
    test.setTimeout(300000);
    const fixture = await preparePerformance(request);
    const contract = parse(
      await readFile('specs/002-radiant-images-v1-intent/contracts/openapi.yaml', 'utf8'),
    ) as ContractDocument;
    const samples: number[] = [];
    for (let start = 0; start < 110; start += 5) {
      // Each group has a fresh network quota window and each request a distinct client.
      await control(request, {
        now: new Date(Date.parse(fixture.fixtureAt) + (start / 5) * 600001).toISOString(),
        sharingEnabled: true,
        providerDelay: 0,
      });
      const clients = fixture.clientIds.slice(start, start + 5);
      const inputs = await Promise.all(
        clients.map(async (client) => {
          const proof = await performanceSessionCode(request, fixture.ownerToken, client);
          if (operation === 'verify') return proof;
          const { token, rememberedAccess } = await performanceSessionGrant(request, proof);
          return { token, rememberedAccess };
        }),
      );
      const batch = await Promise.all(
        inputs.map(async (data) => {
          const began = performance.now();
          const reply = await request.post(apiOrigin() + '/client-session/' + operation, { data });
          const bytes = await reply.body();
          const elapsed = performance.now() - began;
          expect(reply.status()).toBe(operation === 'forget' ? 204 : 200);
          await assertContract(
            contract,
            '/client-session/' + operation,
            'post',
            new Response(reply.status() === 204 ? null : new Uint8Array(bytes), {
              status: reply.status(),
              headers: reply.headers(),
            }),
          );
          if (operation !== 'forget') {
            const body = JSON.parse(bytes.toString());
            expect(body.status).toBe('verified');
            expect(body.summary.firstName).toBe('Synthetic');
          } else {
            const check = await request.post(apiOrigin() + '/client-session/view', { data });
            expect(check.status()).toBe(200);
            expect((await check.json()).status).toBe('verification_required');
          }
          return elapsed;
        }),
      );
      if (start >= 10) samples.push(...batch);
    }
    const p95 = [...samples].sort((a, b) => a - b)[94]!;
    await info.attach('session-latency.json', {
      body: Buffer.from(JSON.stringify({ runner, operation, p95, samples })),
      contentType: 'application/json',
    });
    expect(samples).toHaveLength(100);
    expect(p95).toBeLessThan(500);
  });
}
test('five cold mobile runs per public route record visible usable, LCP, CLS and transfer budgets', async ({
  browser,
  request,
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium' || info.project.name !== 'chromium-desktop',
    'Specified CDP mobile profile runs once.',
  );
  test.setTimeout(600000);
  const results: unknown[] = [];
  const reportPath = info.outputPath('mobile-profile.json');
  await writeFile(
    reportPath,
    JSON.stringify({ runner, browser: browser.version(), results }, null, 2),
  );
  await info.attach('mobile-profile.json', { path: reportPath, contentType: 'application/json' });
  for (const route of [
    '/',
    '/maternity',
    '/newborn',
    '/family',
    '/about',
    '/faq',
    '/contact',
    '/portfolio',
    '/q/{token}',
    '/s/{token}',
  ]) {
    const samples: number[] = [];
    for (let run = 0; run < 5; run++) {
      const fixture = await preparePerformance(request);
      let path = route.replace('{token}', fixture.questionnaireToken);
      let localStorage: { name: string; value: string }[] = [];
      if (route === '/s/{token}') {
        await control(request, { sharingEnabled: true });
        const proof = await performanceSessionCode(request, fixture.ownerToken, fixture.clientId);
        const { token, rememberedAccess, expiresAt } = await performanceSessionGrant(
          request,
          proof,
        );
        path = '/s/' + token;
        localStorage = [
          {
            name: 'radiant.session.' + createHash('sha256').update(token).digest('hex'),
            value: JSON.stringify({ generation: randomUUID(), rememberedAccess, expiresAt }),
          },
        ];
      }
      const context = await browser.newContext({
          viewport: { width: 375, height: 812 },
          deviceScaleFactor: 1,
          baseURL: webOrigin(),
          serviceWorkers: 'block',
          storageState: { cookies: [], origins: [{ origin: webOrigin(), localStorage }] },
        }),
        page = await context.newPage();
      const imageResponses = new Map<string, Promise<number>>();
      page.on('response', (response) => {
        if (response.request().resourceType() === 'image')
          imageResponses.set(
            response.url(),
            response
              .body()
              .then((bytes) => bytes.length)
              .catch(() => -1),
          );
      });
      await mobileProfile(page);
      await syntheticCaptcha(page, 200);
      const started = performance.now();
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const { interactionMs, confirmedAt } = await publicUsable(page, route);
      const usable = confirmedAt - started;
      samples.push(usable);
      if (route === '/portfolio') {
        const ordered = await page
          .locator('.gallery img')
          .evaluateAll(
            (images, ids) =>
              images.every((image, index) =>
                image.getAttribute('src')?.includes('/images/' + ids[index] + '/'),
              ),
            fixture.galleryIds,
          );
        expect(ordered, 'Portfolio must preserve the benchmark photo order').toBe(true);
      }
      const metrics = await page.evaluate(() => {
        const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
        const above = Array.from(document.images)
          .filter((image) => {
            const rect = image.getBoundingClientRect();
            return rect.top < innerHeight && rect.bottom > 0;
          })
          .map((image) => image.currentSrc);
        const lab = (window as unknown as { __lab: { lcp: number; cls: number } }).__lab;
        const navigation = performance.getEntriesByType(
          'navigation',
        )[0] as PerformanceNavigationTiming;
        const inlineJsBytes = new TextEncoder().encode(
          Array.from(document.scripts)
            .filter((script) => !script.src)
            .map((script) => script.textContent ?? '')
            .join('\n'),
        ).byteLength;
        return {
          ...lab,
          inlineJsBytes,
          navigation: {
            requestStart: navigation.requestStart,
            responseStart: navigation.responseStart,
            responseEnd: navigation.responseEnd,
            domContentLoaded: navigation.domContentLoadedEventEnd,
          },
          jsBytes: resources
            .filter((resource) => /\.js(?:\?|$)/.test(resource.name))
            .reduce((sum, resource) => sum + resource.encodedBodySize, inlineJsBytes),
          above,
        };
      });
      const imageBytes = (
        await Promise.all(
          metrics.above.map((url) => {
            const bytes = imageResponses.get(url);
            if (!bytes) throw new Error('Missing visible image transfer');
            return bytes.then((value) => {
              if (value < 0) throw new Error('Visible image transfer failed');
              return value;
            });
          }),
        )
      ).reduce((sum, value) => sum + value, 0);
      const { above: _above, ...retainedMetrics } = metrics;
      results.push({
        route,
        run,
        fixtureAt: fixture.fixtureAt,
        usable,
        interactionMs,
        ...retainedMetrics,
        imageBytes,
      });
      await writeFile(
        reportPath,
        JSON.stringify({ runner, browser: browser.version(), results }, null, 2),
      );
      expect.soft(metrics.jsBytes, `${route} JS`).toBeLessThanOrEqual(250 * 1024);
      expect.soft(imageBytes, `${route} images`).toBeLessThanOrEqual(500 * 1024);
      expect.soft(metrics.lcp, `${route} LCP`).toBeLessThanOrEqual(2500);
      expect.soft(metrics.cls, `${route} CLS`).toBeLessThanOrEqual(0.1);
      await context.close();
    }
    expect
      .soft([...samples].sort((a, b) => a - b)[2]!, `${route} usable median`)
      .toBeLessThanOrEqual(3000);
  }
  await info.attach('mobile-profile.json', {
    body: Buffer.from(JSON.stringify({ runner, browser: browser.version(), results }, null, 2)),
    contentType: 'application/json',
  });
});
test('twenty independent mobile inquiries each reach acceptance within five seconds', async ({
  browser,
  request,
  browserName,
}, info) => {
  test.skip(
    browserName !== 'chromium' || info.project.name !== 'chromium-desktop',
    'Specified CDP mobile profile runs once.',
  );
  test.setTimeout(300000);
  const samples: number[] = [];
  const unconfirmedAttempts: number[] = [];
  try {
    for (let run = 0; run < 20; run++) {
      await preparePerformance(request);
      const context = await browser.newContext({
        viewport: { width: 375, height: 812 },
        deviceScaleFactor: 1,
        baseURL: webOrigin(),
        serviceWorkers: 'block',
      });
      try {
        const page = await context.newPage();
        await mobileProfile(page);
        await syntheticCaptcha(page, 200);
        await page.goto('/contact');
        await page.getByLabel('First name', { exact: true }).fill('Synthetic');
        await page.getByLabel('Last name', { exact: true }).fill(`Inquiry ${run}`);
        await page.getByLabel('Email address', { exact: true }).fill(`perf-${run}@example.invalid`);
        await page.getByLabel('Session type', { exact: true }).selectOption({ label: 'Family' });
        await page
          .getByLabel('Message', { exact: true })
          .fill(`Synthetic unique performance inquiry ${run}`);
        await page.getByRole('button', { name: 'Complete test verification' }).click();
        const started = performance.now();
        let accepted = false;
        try {
          await page.getByRole('button', { name: 'Send inquiry' }).click();
          await page.getByRole('status').filter({ hasText: 'accepted for delivery' }).waitFor({
            state: 'visible',
            timeout: 5000,
          });
          accepted = true;
        } catch (error) {
          if (!(error instanceof errors.TimeoutError)) throw error;
        } finally {
          samples.push(performance.now() - started);
          if (!accepted) unconfirmedAttempts.push(run + 1);
        }
        expect.soft(accepted, `inquiry ${run + 1} visible acceptance`).toBe(true);
        expect.soft(samples[run], `inquiry ${run + 1}`).toBeLessThan(5000);
      } finally {
        await context.close();
      }
    }
  } finally {
    // An unconfirmed sample measures time spent waiting, never provider acceptance.
    await info.attach('inquiry-latency.json', {
      body: Buffer.from(
        JSON.stringify(
          { runner, browser: browser.version(), samples, unconfirmedAttempts },
          null,
          2,
        ),
      ),
      contentType: 'application/json',
    });
  }
});

test('code requests meet the separate four-second deadline with synthetic delivery', async ({
  request,
}, info) => {
  test.skip(info.project.name !== 'chromium-desktop', 'Runner-independent API profile runs once.');
  test.setTimeout(180000);
  const fixture = await preparePerformance(request);
  const timings: number[] = [];
  for (let start = 0; start < 110; start += 5) {
    // Give each group a fresh network quota window.
    await control(request, {
      now: new Date(Date.parse(fixture.fixtureAt) + (start / 5) * 600001).toISOString(),
      sharingEnabled: true,
      providerDelay: 200,
    });
    await Promise.all(
      fixture.clientIds
        .slice(start, start + 5)
        .map((client) =>
          performanceSessionCode(request, fixture.ownerToken, client, (ms) => timings.push(ms)),
        ),
    );
    expect(timings).toHaveLength(start + 5);
  }
  const warmups = timings.slice(0, 10);
  const samples = timings.slice(10);
  const p95 = [...samples].sort((a, b) => a - b)[94]!;
  await info.attach('code-latency.json', {
    body: Buffer.from(JSON.stringify({ runner, providerDelayMs: 200, warmups, samples, p95 })),
    contentType: 'application/json',
  });
  expect(Math.max(...timings)).toBeLessThan(4000);
});
