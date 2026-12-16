import { test, expect } from 'vitest';
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { basename, dirname, extname, join, resolve, sep } from 'node:path';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { archiveTexts, privateText } from '../privacy-gates';

const require = createRequire(import.meta.url);
async function files(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)],
    ),
  );
  return groups.flat();
}

// Exercise the pinned viewer in a local browser only after the artifact gate accepts the retry.
async function inspectTimeline(archive: string) {
  const playwrightRoot = dirname(require.resolve('@playwright/test/package.json'));
  const runner = createRequire(join(playwrightRoot, 'package.json')).resolve(
    'playwright/package.json',
  );
  const core = dirname(createRequire(runner).resolve('playwright-core/package.json'));
  const viewer = resolve(core, 'lib/vite/traceViewer');
  const types: Record<string, string> = {
    '.html': 'text/html',
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
    '.zip': 'application/zip',
    '.ttf': 'font/ttf',
  };
  const server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url ?? '/', 'http://localhost').pathname;
      const target =
        path === '/trial.zip'
          ? archive
          : resolve(viewer, '.' + (path === '/' ? '/index.html' : path));
      if (target !== archive && !target.startsWith(viewer + sep)) {
        res.writeHead(404).end();
        return;
      }
      const data = await readFile(target);
      res
        .writeHead(200, {
          'Content-Type': types[extname(target)] ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
        })
        .end(data);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done));
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Viewer unavailable');
    const origin = 'http://127.0.0.1:' + address.port;
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.goto(origin + '/index.html?trace=' + encodeURIComponent(origin + '/trial.zip'));
      const step = page.getByRole('treeitem', { name: /Review questionnaire delivery status/ });
      await step.waitFor({ state: 'visible', timeout: 15000 });
      await step.click();
      if ((await step.getAttribute('aria-expanded')) === 'false') await step.press('ArrowRight');
      const assertion = 'Controlled questionnaire submission check';
      await page.getByRole('treeitem', { name: assertion }).click();
      await page.getByRole('tab', { name: /Errors/ }).click();
      await page
        .getByRole('tabpanel', { name: /Errors/ })
        .getByText(assertion, { exact: true })
        .waitFor({ state: 'visible', timeout: 10000 });
    } finally {
      await browser.close();
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
}

test.runIf(process.env.RI_VERIFY_DIAGNOSTIC === '1')(
  'normal diagnostic retry retains a readable failed step and masks its private field',
  async () => {
    const parent = resolve('.wrangler/diagnostic-trials');
    await mkdir(parent, { recursive: true });
    const trialDirectory = await mkdtemp(join(parent, 'run-'));
    const resultsDirectory = join(trialDirectory, 'test-results');
    // Exercise Playwright's Actions metadata collection even on a local run.
    const event = join(trialDirectory, 'event.json');
    await writeFile(
      event,
      JSON.stringify({
        pull_request: { title: 'Review by fixture@example.invalid', number: 1, base: {} },
      }),
    );
    const trial = spawnSync(
      process.execPath,
      [
        require.resolve('@playwright/test/cli'),
        'test',
        'e2e/private-diagnostic.spec.ts',
        '--output',
        resultsDirectory,
        '--project',
        'chromium-desktop',
        '--retries',
        '1',
        '--workers',
        '1',
      ],
      {
        env: {
          ...process.env,
          CI: 'true',
          GITHUB_ACTIONS: 'true',
          GITHUB_EVENT_PATH: event,
          RI_DIAGNOSTIC_TRIAL: '1',
          PLAYWRIGHT_HTML_OPEN: 'never',
          PLAYWRIGHT_HTML_OUTPUT_DIR: join(trialDirectory, 'playwright-report'),
        },
        encoding: 'utf8',
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    const gate = spawnSync(
      process.execPath,
      [
        '--import',
        pathToFileURL(require.resolve('tsx')).href,
        resolve('scripts/check-privacy.ts'),
        '--artifacts',
        '--require-diagnostic',
      ],
      { stdio: 'pipe', cwd: trialDirectory },
    );
    if (gate.error) throw gate.error;
    expect(gate.status).toBe(0);
    if (trial.error) throw trial.error;
    expect(trial.status).toBe(1);
    const output = trial.stdout + trial.stderr;
    expect(output.match(/Error: Controlled questionnaire submission check/g)?.length).toBe(2);
    const marker = ['private-diagnostic', 'answer-fixture'].join('-');
    expect(output.includes(marker)).toBe(false);
    expect(output.includes(['trace-source', 'example.invalid'].join('@'))).toBe(false);
    const artifacts = await files(resultsDirectory);
    const retry = artifacts.filter((path) => path.includes('retry1'));
    const trace = retry.find((path) => basename(path) === 'trace.zip'),
      screenshot = retry.find((path) => extname(path) === '.png');
    expect(Boolean(trace), 'retry has a readable trace archive').toBe(true);
    expect(Boolean(screenshot), 'retry has a separate masked screenshot').toBe(true);
    for (const file of artifacts) {
      const bytes = await readFile(file);
      const texts = extname(file) === '.zip' ? archiveTexts(bytes) : [bytes.toString('utf8')];
      expect(texts.some((text) => text.includes(marker) || privateText(text))).toBe(false);
    }
    const { data, info } = await sharp(screenshot)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const boundsFile = retry.find((path) => basename(path).includes('diagnostic-mask-bounds'));
    expect(Boolean(boundsFile)).toBe(true);
    const bounds = JSON.parse(await readFile(boundsFile!, 'utf8')) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const [x, y] = [
      Math.floor(bounds.x + bounds.width / 2),
      Math.floor(bounds.y + bounds.height / 2),
    ];
    const offset = (y! * info.width + x!) * info.channels;
    expect([...data.subarray(offset, offset + 3)]).toEqual([255, 0, 255]);
    await inspectTimeline(trace!);
  },
  180000,
);
