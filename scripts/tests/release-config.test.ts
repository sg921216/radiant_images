import { expect, test } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { marketingPaths, documentAliases } from '../../e2e/marketing-routes';

function checkWorkerRoutes(rules: string[]) {
  const routed = (path: string) =>
    rules.some((rule) => (rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : path === rule));
  for (const path of marketingPaths) {
    for (const address of [path, ...documentAliases(path)])
      expect.soft(routed(address), address).toBe(true);
  }
  for (const path of ['/s/fixture', '/q/fixture', '/admin', '/admin/pricing'])
    expect.soft(routed(path), path).toBe(true);
  for (const path of [
    '/assets/example.js',
    '/photos/preview.webp',
    '/robots.txt',
    '/sitemap.xml',
    '/family/gallery.webp',
  ])
    expect.soft(routed(path), path).toBe(false);
}

test('local Worker-first routes cover all document aliases and private paths while serving media statically', () => {
  const source = readFileSync('apps/web/wrangler.toml', 'utf8');
  const rules = source.match(/run_worker_first\s*=\s*(\[[^\]]*\])/s)?.[1];
  expect(rules).toBeDefined();
  checkWorkerRoutes([...rules!.matchAll(/"([^"]+)"/g)].map((match) => match[1]!));
});

test('prepared deployment config keeps owner allowlist and Google credentials in Worker secrets', () => {
  const parent = realpathSync(tmpdir());
  const directory = realpathSync(mkdtempSync(join(parent, 'radiant-release-test-')));
  if (dirname(directory) !== parent || !basename(directory).startsWith('radiant-release-test-'))
    throw Error('Unsafe temporary cleanup path');
  try {
    mkdirSync(join(directory, 'specs/001-radiant-images-website'), { recursive: true });
    writeFileSync(
      join(directory, 'specs/001-radiant-images-website/tasks.md'),
      '- [X] T001 Synthetic completed fixture\n',
    );
    execFileSync(
      process.execPath,
      [
        '--import',
        pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href,
        resolve('scripts/prepare-release.ts'),
        'api',
      ],
      {
        cwd: directory,
        env: {
          ...process.env,
          WEB_ORIGIN: 'https://web.release-fixture.dev',
          API_ORIGIN: 'https://api.release-fixture.dev',
          PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
          TURNSTILE_SITE_KEY: 'fixture-approved-site-key',
          API_WORKER_NAME: 'fixture-api',
          D1_DATABASE_NAME: 'fixture-db',
          D1_DATABASE_ID: 'fixture-id',
          MEDIA_BUCKET: 'fixture-media',
          RECOVERY_BUCKET: 'fixture-recovery',
          OWNER_ALLOWLIST: 'owner@example.test',
          GOOGLE_CLIENT_ID: 'fixture-client-id',
        },
        stdio: 'pipe',
      },
    );
    const config = JSON.parse(
      readFileSync(join(directory, '.wrangler/release-api.jsonc'), 'utf-8'),
    );
    expect(config.vars).not.toHaveProperty('OWNER_ALLOWLIST');
    expect(config.vars).not.toHaveProperty('GOOGLE_CLIENT_ID');
    expect(config.vars.WEB_ORIGIN).toBe('https://web.release-fixture.dev');
    expect(config.durable_objects.bindings).toContainEqual({
      name: 'SCHEDULED_OPERATIONS',
      class_name: 'ScheduledOperations',
    });
    expect(config.migrations).toContainEqual({
      tag: 'scheduled-operations-v1',
      new_sqlite_classes: ['ScheduledOperations'],
    });
    expect(config.durable_objects.bindings).toContainEqual({
      name: 'BULK_READS',
      class_name: 'BulkReads',
    });
    expect(config.migrations).toContainEqual({
      tag: 'bulk-reads-v1',
      new_sqlite_classes: ['BulkReads'],
    });
    expect(config.main).toBe(resolve(directory, 'apps/api/src/index.ts'));
    expect(JSON.stringify(config)).not.toMatch(/rehearsal-api|REHEARSAL_MAILBOX|REHEARSAL_CLOCK/i);
    execFileSync(
      process.execPath,
      [
        '--import',
        pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href,
        resolve('scripts/prepare-release.ts'),
        'web',
      ],
      {
        cwd: directory,
        stdio: 'pipe',
        env: {
          ...process.env,
          WEB_WORKER_NAME: 'fixture-web',
          WEB_ORIGIN: 'https://web.release-fixture.dev',
          API_ORIGIN: 'https://api.release-fixture.dev',
          PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
          TURNSTILE_SITE_KEY: 'fixture-approved-site-key',
        },
      },
    );
    const web = JSON.parse(readFileSync(join(directory, '.wrangler/release-web.jsonc'), 'utf8'));
    expect(web.vars).toMatchObject({
      API_ORIGIN: 'https://api.release-fixture.dev',
      WEB_ORIGIN: 'https://web.release-fixture.dev',
      PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
    });
    checkWorkerRoutes(web.assets.run_worker_first);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
