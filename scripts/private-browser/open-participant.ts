// Local facilitator only. Never deploy, attach a public route, or point at a live-mail target.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  readFileSync,
  readdirSync,
  writeFileSync,
  mkdtempSync,
  unlinkSync,
  rmdirSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { getPlatformProxy } from 'wrangler';
import { apiOrigin, webOrigin } from './gateway';
import { fixtureAddress } from './rehearsal-state';
import {
  clientId,
  newClientLink,
  participantRequest,
  requireDeployment,
  sharePath,
  subscribe,
  type Exercise,
} from './participant';

const archive = resolve('.wrangler/t075-refresh-1215');
const prefix = 'ri-private-candidate-qa1127';
const web = 'radiant-images-web-rehearsal';
const api = prefix + '-api';
const versions = [
  [web, '24c755cd-bd77-4a16-9d63-4933bb4edc0e'],
  [api, '1a831f1e-14d1-4184-b8ce-25f9aaa363ca'],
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

function checkHosted(configPath: string, account: string) {
  for (const [name, version] of versions) {
    stage =
      'Wrangler account access and the private ' + (name === web ? 'web' : 'API') + ' version';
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
  return row;
}

// Only the tester service binding can read a synthetic message. No tester HTTP endpoint.
async function listen(
  origin: string,
  exercise: Exercise,
  service: Fetcher,
  onSend: (request: Request) => Promise<Response>,
) {
  const server = createServer(async (req, res) => {
    try {
      assert(req.url?.startsWith('/') && req.headers.host === new URL(origin).host);
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      for (const key of [
        'accept',
        'origin',
        'authorization',
        'content-type',
        'if-match',
        'access-control-request-method',
        'access-control-request-headers',
        'user-agent',
        'sec-fetch-site',
        'sec-fetch-mode',
        'sec-fetch-dest',
      ]) {
        const value = req.headers[key];
        if (typeof value === 'string') headers.set(key, value);
      }
      const request = new Request(origin + req.url, {
        method: req.method ?? 'GET',
        headers,
        redirect: 'manual',
        ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
      });
      const reply = await participantRequest(request, origin, exercise, async (forwarded) => {
        if (
          origin === apiOrigin &&
          forwarded.method === 'POST' &&
          ['/client-session/request-code', '/inquiries'].includes(new URL(forwarded.url).pathname)
        )
          return onSend(forwarded);
        return service.fetch(forwarded);
      });
      const outgoing = Object.fromEntries(reply.headers);
      for (const name of ['transfer-encoding', 'connection', 'content-length', 'content-encoding'])
        delete outgoing[name];
      const data = Buffer.from(await reply.arrayBuffer());
      res.writeHead(reply.status, outgoing).end(data);
    } catch {
      res.writeHead(502, { 'Cache-Control': 'no-store' }).end();
    }
  });
  server.listen(Number(new URL(origin).port), '127.0.0.1');
  await once(server, 'listening');
  return server;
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
  assert(mode === 'owner' || mode === 'desktop' || mode === 'check' || mode === 'archive');
  const { account, database, owner } = checkArchive();
  console.log('Local Checkpoint B modules, 71 assets and isolated fixture identity match.');
  if (mode === 'archive') return;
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
    if (mode === 'check') {
      console.log('Hosted pair and fixture checks passed. No human session started.');
      return;
    }
    stage = 'private loopback ports';
    let client: Page | undefined;
    async function send(request: Request) {
      const observer = await subscribe(
        (r) => TESTER.fetch(r),
        mode === 'owner' ? fixture.email : fixture.inquiry_recipient,
      );
      try {
        const response = await API.fetch(request);
        if (!response.ok) return response;
        const body = await observer.read();
        if (mode === 'owner') {
          const code = /verification code is ([A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4})/.exec(body)?.[1];
          assert(code && client && client.url().startsWith(webOrigin + '/s/'));
          await client.getByLabel('Verification code').fill(code);
        }
        return response;
      } finally {
        await observer.close();
      }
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
