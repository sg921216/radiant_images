// Local facilitator only. Never deploy, attach a public route, or point at a live-mail target.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import {
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdtempSync,
  unlinkSync,
  rmdirSync,
} from 'node:fs';
import type { Server } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { getPlatformProxy } from 'wrangler';
import { checkInquiries, listen } from './participant-browser';
import { apiOrigin, webOrigin } from './gateway';
import { fixtureAddress } from './rehearsal-state';
import { clientId, newClientLink, observedSend, requireDeployment, sharePath } from './participant';

const archive = resolve('.wrangler/t075-refresh-1215');
const inquiryArchive = resolve('.wrangler/t075-inquiry-1230');
const prefix = 'ri-private-candidate-qa1127';
const web = 'radiant-images-web-rehearsal';
const api = prefix + '-api';
const versions = [
  [web, '24c755cd-bd77-4a16-9d63-4933bb4edc0e'],
  [api, 'be9672d6-2c82-488b-9c7b-d404bbbd2f3a'],
  [prefix + '-mailbox', '19a9bd84-cafb-44c0-b6b5-bb7ab07217a9'],
  [prefix + '-tester', '61ababbe-64c9-4e9b-86a5-cf791df74846'],
] as const;
const hash = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const digest = (path: string) => hash(readFileSync(join(archive, path)));
type Bindings = { DB: D1Database; WEB: Fetcher; API: Fetcher; TESTER: Fetcher };
let stage = 'the local December 15 archive';

function checkArchive() {
  assert(
    digest('web-module/worker.js') ===
      '1291275e05338e32a5fbb0c17ee2eef35e6db4a1b3cabd88ddb66ae5d706e6ee',
  );
  assert(
    digest('api-module/rehearsal-api.js') ===
      'b1bb5746668b94a0a758830b40c809b91d7eaaf922edd8590cb202950cad1c88',
  );
  const base = 'build/apps/web/build/client';
  const paths = readdirSync(join(archive, base), { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) =>
      join(file.parentPath, file.name)
        .slice(join(archive, base).length + 1)
        .split(sep)
        .join('/'),
    )
    .sort();
  assert(
    paths.length === 71 &&
      hash(paths.map((p) => p + '\t' + digest(join(base, p)) + '\n').join('')) ===
        'b79ee0de4750f971ee31cfa755b8de5deb62ec5bdc4789f85433336584840dbf',
  );
  const cfg = JSON.parse(readFileSync(join(archive, 'api-upload.jsonc'), 'utf8'));
  const account: string = cfg.account_id;
  const owner: string = cfg.vars.OWNER_ALLOWLIST;
  const database: string = cfg.d1_databases[0].database_id;
  // Bind all three identifiers together without copying them into source or diagnostics.
  assert(
    hash([account, database, owner].join('/')) ===
      '9a6036ec791861e6da4e85278f1fead10cc72fdf595d2434094332f6b54ef080',
  );
  assert(
    fixtureAddress(owner) &&
      cfg.name === api &&
      cfg.vars.REHEARSAL_TARGET === 'private-candidate' &&
      cfg.vars.REHEARSAL_RUN === 'qa1127' &&
      cfg.vars.SESSION_SHARING_ENABLED === 'true' &&
      cfg.vars.WEB_ORIGIN === webOrigin &&
      cfg.vars.API_ORIGIN === apiOrigin &&
      cfg.services[0].service === prefix + '-mailbox' &&
      cfg.d1_databases[0].database_name === prefix,
  );
  return { account, database, owner };
}

function checkInquiryArchive() {
  stage = 'December 30 private inquiry modules';
  for (const [file, expected] of [
    [
      'api-module/rehearsal-api.js',
      'd94b70098011f084798cb130b83fe2a0dd4df1752d7ce5910f16afdc1e71dfe5',
    ],
    [
      'mailbox-module/mailbox.js',
      'cf68bf8b027c59b711fd1c99b5134ac61a6a6ff673fb8025d99e3b2534734b7a',
    ],
    [
      'tester-module/fixture-runner.js',
      '87a759f4364964b633eef47ce4cce484791994c6c6afed06506d35cd10ed779d',
    ],
  ] as const)
    assert(hash(readFileSync(join(inquiryArchive, file))) === expected);
}

function checkHosted(configPath: string, account: string) {
  for (const [name, version] of versions) {
    stage =
      'Wrangler account access and the private ' +
      (name === web ? 'web' : name.slice(prefix.length + 1)) +
      ' version';
    const output = execFileSync(
      process.execPath,
      [
        resolve('node_modules/wrangler/bin/wrangler.js'),
        'deployments',
        'status',
        '--name',
        name,
        '--config',
        configPath,
        '--json',
      ],
      {
        encoding: 'utf8',
        stdio: 'pipe',
        timeout: 45000,
        env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: 'false' },
      },
    );
    requireDeployment(JSON.parse(output), version);
  }
}

async function checkFixture({ DB, API, WEB, TESTER }: Bindings) {
  stage = 'schema, synthetic recipients and the private test client';
  const migrations = await DB.prepare('SELECT name FROM d1_migrations ORDER BY id').all<{
    name: string;
  }>();
  assert(migrations.results.length === 4 && migrations.results[3]?.name === '0004_radiant_v1.sql');
  const row = await DB.prepare(
    'SELECT c.email, c.first_name, s.inquiry_recipient, (SELECT count(*) FROM gallery_images) AS portraits FROM clients c JOIN site_config s ON s.id=1 LEFT JOIN client_session_details d ON d.client_id=c.id WHERE c.id=? AND d.recipient_email IS NULL AND NOT EXISTS (SELECT 1 FROM client_session_links WHERE client_id=c.id AND retired_at IS NULL)',
  )
    .bind(clientId)
    .first<{ email: string; first_name: string; inquiry_recipient: string; portraits: number }>();
  assert(
    row &&
      row.first_name === 'Avery' &&
      row.portraits === 38 &&
      fixtureAddress(row.email) &&
      fixtureAddress(row.inquiry_recipient),
  );
  stage = 'the Home page, API, owner guard and synthetic clock';
  assert((await API.fetch(apiOrigin + '/admin/site-content')).status === 401);
  assert((await API.fetch(apiOrigin + '/public/v1/bootstrap')).status === 200);
  assert((await WEB.fetch(webOrigin + '/')).status === 200);
  assert((await TESTER.fetch('https://fixture.invalid/clock')).status === 200);
  // A pre-fix tester cannot release a rejected submission. Check the idempotent
  // control with a fresh, unused ID before posting anything to the private API.
  stage = 'private mailbox release support';
  const release = await TESTER.fetch('https://fixture.invalid/unsubscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: row.inquiry_recipient, subscriptionId: crypto.randomUUID() }),
  });
  assert(release.status === 204);
  return row;
}

// Same single-use synthetic callback as the archived owner smoke. No credentials in the gateway.
async function dashboard(page: Page, db: D1Database, owner: string) {
  const code = randomBytes(32).toString('base64url');
  const key = hash(code);
  try {
    const grant = await db
      .prepare(
        'INSERT INTO exchange_codes (code_hash,owner_email,created_at,expires_at) VALUES (?,?,?,?)',
      )
      .bind(key, owner, new Date().toISOString(), new Date(Date.now() + 60000).toISOString())
      .run();
    assert(grant.meta.changes === 1);
    await page.goto(webOrigin + '/admin/callback#code=' + code);
    await page.getByRole('heading', { name: 'Owner dashboard' }).waitFor();
  } finally {
    await db
      .prepare('DELETE FROM exchange_codes WHERE code_hash=? AND owner_email=?')
      .bind(key, owner)
      .run();
  }
}

async function run() {
  const mode = process.argv[2];
  assert(
    mode === 'owner' ||
      mode === 'desktop' ||
      mode === 'check' ||
      mode === 'archive' ||
      mode === 'local-desktop' ||
      mode === 'local-check',
  );
  const { account, database, owner } = checkArchive();
  console.log('Local Checkpoint B modules, 71 assets and isolated fixture identity match.');
  if (mode === 'archive') return;
  if (mode === 'local-check' || mode === 'local-desktop') {
    stage = 'disposable local Workers';
    const { localInquiryCheck } = await import('./participant-local');
    await localInquiryCheck(
      archive,
      (step) => {
        stage = step;
      },
      mode === 'local-desktop',
    );
    if (mode === 'local-desktop') {
      console.log('Local desktop practice closed. No hosted session started.');
      return;
    }
    console.log(
      'Local first submission and immediate retry passed. Two synthetic receipts. No hosted session started.',
    );
    return;
  }
  checkInquiryArchive();
  const dir = mkdtempSync(resolve('.wrangler/participant-'));
  const configPath = join(dir, 'gateway.jsonc');
  const servers: Server[] = [];
  let browser: Browser | undefined;
  let dispose: (() => Promise<void>) | undefined;
  let ownerPage: Page | undefined;
  try {
    writeFileSync(
      configPath,
      JSON.stringify({
        name: 't075-local-only',
        account_id: account,
        compatibility_date: '2026-11-13',
        workers_dev: false,
        preview_urls: false,
        routes: [],
        observability: { enabled: false },
        send_metrics: false,
        services: [
          { binding: 'WEB', service: web, remote: true },
          { binding: 'API', service: api, remote: true },
          { binding: 'TESTER', service: prefix + '-tester', remote: true },
        ],
        d1_databases: [
          { binding: 'DB', database_name: prefix, database_id: database, remote: true },
        ],
      }),
      { mode: 0o600 },
    );
    checkHosted(configPath, account);
    stage = 'private Cloudflare service bindings';
    const proxy = await getPlatformProxy<Bindings>({
      configPath,
      remoteBindings: true,
      persist: false,
      envFiles: [],
    });
    dispose = () => proxy.dispose();
    const { DB, API, WEB, TESTER } = proxy.env;
    const fixture = await checkFixture(proxy.env);
    stage = 'inquiry preflight';
    await checkInquiries(
      { API, WEB, TESTER },
      fixture.inquiry_recipient,
      mode === 'check',
      (step) => {
        stage = step;
      },
    );
    checkHosted(configPath, account);
    if (mode === 'check') {
      console.log(
        'Hosted pair, fixture, first submission and immediate retry passed. No human session started.',
      );
      return;
    }
    if (mode === 'desktop') {
      stage = 'inquiry capacity for a visitor. Wait for the next ten-minute window';
      const peak = await DB.prepare(
        "SELECT COALESCE(MAX(request_count),0) AS n FROM rate_limit_windows WHERE group_name='inquiry' AND expires_at>unixepoch()",
      ).first<number>('n');
      assert(peak !== null && peak <= 3);
    }
    stage = 'private loopback ports';
    let client: Page | undefined;
    async function send(request: Request) {
      return observedSend(
        (r) => TESTER.fetch(r),
        mode === 'owner' ? fixture.email : fixture.inquiry_recipient,
        () => API.fetch(request),
        async (body) => {
          if (mode === 'owner') {
            const code = /verification code is ([A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4})/.exec(
              body,
            )?.[1];
            assert(code && client && client.url().startsWith(webOrigin + '/s/'));
            await client.getByLabel('Verification code').fill(code);
          }
        },
      );
    }
    servers.push(await listen(apiOrigin, mode, API, send));
    servers.push(await listen(webOrigin, mode, WEB, send));
    stage = 'installed Chrome and signed-out Home';
    browser = await chromium.launch({ channel: 'chrome', headless: false, handleSIGINT: false });
    const visitor = await browser.newPage({ viewport: null });
    assert((await visitor.goto(webOrigin + '/'))?.status() === 200);
    await visitor.getByRole('main').waitFor();
    if (mode === 'owner') {
      stage = 'the isolated owner dashboard';
      ownerPage = await browser.newPage({ viewport: null });
      await dashboard(ownerPage, DB, owner);
      const session = browser;
      ownerPage.on('response', async (reply) => {
        if (
          reply.url() !== apiOrigin + sharePath ||
          reply.request().method() !== 'PUT' ||
          !reply.ok()
        )
          return;
        try {
          const { shareUrl } = await reply.json();
          if (!shareUrl) return;
          const current = client && !client.isClosed() ? client.url() : undefined;
          if (shareUrl === current) return;
          assert(newClientLink(shareUrl, current));
          client = await session.newPage({ viewport: null });
          await client.goto(shareUrl);
        } catch {
          console.error('Pause. The synthetic client window did not open.');
        }
      });
    }
    console.log(
      'Ready for one ' +
        mode +
        ' session. Keep Home visible. Press Enter here after restoration or to stop.',
    );
    await new Promise<void>((done) => {
      process.stdin.once('data', () => done());
      process.once('SIGINT', () => done());
      browser!.once('disconnected', () => done());
    });
    process.stdin.pause();
    checkHosted(configPath, account);
    console.log('Serving versions still match. Record only observed outcomes.');
  } finally {
    if (ownerPage && !ownerPage.isClosed()) {
      const signOut = ownerPage.getByRole('button', { name: 'Sign out' });
      if (await signOut.isVisible().catch(() => false)) {
        const logout = ownerPage.waitForResponse(
          (r) => r.url() === apiOrigin + '/auth/logout' && r.status() === 204,
          { timeout: 5000 },
        );
        await Promise.all([logout, signOut.click({ timeout: 5000 })]).catch(() =>
          console.error('Check synthetic owner sign-out.'),
        );
      }
    }
    await browser?.close().catch(() => {});
    for (const server of servers) {
      server.close();
      server.closeAllConnections();
    }
    await dispose?.();
    unlinkSync(configPath);
    rmdirSync(dir);
  }
}
run().catch(() => {
  console.error('Stopped while checking ' + stage + '. Hold T075. No result recorded.');
  process.exitCode = 1;
});
