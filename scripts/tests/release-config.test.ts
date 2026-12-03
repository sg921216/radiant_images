import { expect, test } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { marketingPaths, documentAliases } from '../../e2e/marketing-routes';
import { qualifiedArchive } from '../release-artifacts';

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

test(
  'prepared configs keep credentials in Worker secrets and upload the qualified modules byte for byte',
  { timeout: 20000 },
  async () => {
    const parent = realpathSync(tmpdir());
    const directory = realpathSync(mkdtempSync(join(parent, 'radiant-release-test-')));
    if (dirname(directory) !== parent || !basename(directory).startsWith('radiant-release-test-'))
      throw Error('Unsafe temporary cleanup path');
    try {
      for (const feature of ['001-radiant-images-website', '002-radiant-images-v1-intent']) {
        const path = 'specs/' + feature;
        mkdirSync(join(directory, path), { recursive: true });
        writeFileSync(
          join(directory, path, 'tasks.md'),
          readFileSync(join(path, 'tasks.md'), 'utf8').replaceAll('- [ ] T', '- [X] T'),
        );
      }
      const archive = join(directory, 'archive');
      const evidencePath = join(directory, 'qualification.json');
      const files = {
        api: ['index.js', 'export default {};'],
        web: ['worker.js', 'export default {};'],
        assets: ['index.html', '<main>Studio</main>'],
      } as const;
      const hash = (value: string) => createHash('sha256').update(value).digest('hex');
      const digests: Record<string, string> = {};
      for (const [group, [name, contents]] of Object.entries(files)) {
        mkdirSync(join(archive, group), { recursive: true });
        writeFileSync(join(archive, group, name), contents);
        const prefix = group === 'assets' ? '' : 'entry\t' + name + '\n';
        let manifest = name + '\t' + hash(contents) + '\n';
        if (group !== 'assets') {
          const chunk = 'export const value = 1;\n';
          mkdirSync(join(archive, group, 'modules'));
          writeFileSync(join(archive, group, 'modules/chunk.mjs'), chunk);
          manifest = [manifest, 'modules/chunk.mjs\t' + hash(chunk) + '\n'].sort().join('');
        }
        digests[group] = hash(prefix + manifest);
      }
      const sender = hash('sender'),
        destination = hash('destination');
      const candidateInfo = {
        candidateId: 'fixture-build',
        ...digests,
        apiVersion: 'private-api-version',
        webVersion: 'private-web-version',
      };
      const candidateProof = {
        ...candidateInfo,
        target: 'private-candidate',
        status: 'passed',
        finalMode: 'off',
        checkedAt: '2026-11-28T12:00:00.000Z',
      };
      const inquiry = {
        ...candidateInfo,
        target: 'live-mail-trial',
        trial: 'T071',
        status: 'passed',
        runId: 'inquiry-run',
        started: 10,
        receivedWithinFiveMinutes: 10,
        startMode: 'off',
        endMode: 'off',
        senderProfileId: sender,
        destinationProfileId: destination,
        startedAt: '2026-11-28T12:00:00.000Z',
        finishedAt: '2026-11-28T12:05:00.000Z',
        cases: Array.from({ length: 10 }, (_, index) => {
          const id = 'case-' + index;
          const startedAt = '2026-11-28T12:01:00.000Z';
          return {
            id,
            admittedAt: startedAt,
            dispatch: {
              caseId: id,
              requestId: 'req-' + index,
              startedAt,
              candidateId: candidateInfo.candidateId,
              source: 'contact-form',
            },
            receipt: {
              caseId: id,
              receivedAt: '2026-11-28T12:02:00.000Z',
              senderMatches: true,
              mailboxMatches: true,
              fieldsMatch: true,
            },
          };
        }),
      };
      const evidence = { t074: candidateProof, t071: inquiry };
      const acceptancePath = join(directory, 'specs/002-radiant-images-v1-intent/acceptance.md');
      const priorWeb = hash('legacy'),
        nextWeb = hash('bounded');
      const epoch = '2026-11-01T00:00:00.000Z',
        transition = '2026-11-10T00:00:00.000Z',
        reviewed = '2026-11-18T00:00:00.000Z';
      const history = {
        target: 'https://web.release-fixture.dev',
        start: epoch,
        through: reviewed,
        source: 'route and deployment ledger',
        feedSeparatedAt: transition,
        cacheClearedAt: transition,
        feedLastReturnedPortraitAt: null,
        intervals: [
          { from: epoch, until: transition, builds: [priorWeb], source: 'first deployment' },
          { from: transition, until: reviewed, builds: [nextWeb], source: 'second deployment' },
        ],
      };
      const closure = {
        affectedBuild: priorWeb,
        from: epoch,
        until: transition,
        successor: nextWeb,
        soleFrom: transition,
        soakEnd: reviewed,
        reviewedAt: reviewed,
        reviewed: 5,
        withdrawn: 2,
        verifiedAbsent: 2,
        guardianPermissionsReviewed: true,
        permissionEvidence: 'all five publication permissions reviewed',
        reviewThrough: transition,
        risk: 'Open offline tabs may still show photos',
        rationale: 'Permissions were reconfirmed after retirement',
        approvedBy: 'Rebekah',
        approvedAt: reviewed,
        expiresOnRenewedService: true,
        expiresOnPortraitFeed: true,
      };
      const acceptance = (classification: string, proof: object, includePrior = true) => {
        const row = (id: string, type: string) =>
          '| `' +
          id +
          '` | archived input | verified dates | reviewed | evidence | `' +
          type +
          '` |';
        return [
          '### Build exposure inventory',
          '',
          '| Build ID | Archived input | Observed service and dates | Public client portraits | Display deadline | Classification |',
          '| --- | --- | --- | --- | --- | --- |',
          ...(includePrior ? [row(priorWeb, classification)] : []),
          row(nextWeb, 'verified_deadline'),
          '',
          '```json',
          JSON.stringify(proof),
          '```',
        ].join('\n');
      };
      const exposure = { history, closures: [] };
      const qualification = {
        RELEASE_ARCHIVE: archive,
        RELEASE_QUALIFICATION: evidencePath,
        RELEASE_SENDER_PROFILE: sender,
        RELEASE_DESTINATION_PROFILE: destination,
      };
      const prepare = (kind: 'api' | 'web', flag = 'false') =>
        execFileSync(
          process.execPath,
          [
            '--import',
            pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href,
            resolve('scripts/prepare-release.ts'),
            kind,
          ],
          {
            cwd: directory,
            stdio: 'pipe',
            env: {
              ...process.env,
              WEB_ORIGIN: 'https://web.release-fixture.dev',
              API_ORIGIN: 'https://api.release-fixture.dev',
              PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
              TURNSTILE_SITE_KEY: 'fixture-approved-site-key',
              WEB_WORKER_NAME: 'fixture-web',
              API_WORKER_NAME: 'fixture-api',
              D1_DATABASE_NAME: 'fixture-db',
              D1_DATABASE_ID: 'fixture-id',
              MEDIA_BUCKET: 'fixture-media',
              RECOVERY_BUCKET: 'fixture-recovery',
              OWNER_ALLOWLIST: 'owner@example.test',
              GOOGLE_CLIENT_ID: 'fixture-client-id',
              SESSION_SHARING_ENABLED: flag,
              ...qualification,
            },
          },
        );
      expect.soft(() => prepare('api')).toThrow();
      writeFileSync(evidencePath, JSON.stringify(evidence));
      const original = readFileSync('specs/002-radiant-images-v1-intent/acceptance.md', 'utf8');
      writeFileSync(acceptancePath, original);
      for (const mode of ['true', 'false']) expect.soft(() => prepare('api', mode)).toThrow();
      for (const markdown of [
        acceptance('unknown', exposure),
        acceptance('exposed_without_deadline', exposure),
        acceptance('no_public_portraits', exposure, false),
        acceptance('unknown', {
          history: { ...history, intervals: history.intervals.slice(1) },
          closures: [closure],
        }),
        ...[
          { approvedBy: '' },
          { reviewed: undefined },
          { guardianPermissionsReviewed: false },
          { affectedBuild: nextWeb },
          { verifiedAbsent: 1 },
          { soakEnd: '2026-11-16T00:00:00.000Z' },
        ].map((change) =>
          acceptance('unknown', { history, closures: [{ ...closure, ...change }] }),
        ),
        acceptance('unknown', {
          history: { ...history, feedLastReturnedPortraitAt: reviewed },
          closures: [closure],
        }),
        acceptance('unknown', {
          history: {
            ...history,
            intervals: [
              history.intervals[0],
              { ...history.intervals[1], builds: [priorWeb, nextWeb] },
            ],
          },
          closures: [closure],
        }),
      ]) {
        writeFileSync(acceptancePath, markdown);
        expect.soft(() => prepare('web')).toThrow();
      }
      writeFileSync(
        acceptancePath,
        acceptance('exposed_without_deadline', { history, closures: [closure] }),
      );
      expect.soft(prepare('web').toString()).toContain('approved exposure exception');
      const resolvedHistory = { ...history, cacheClearedAt: reviewed };
      const identified = {
        ...closure,
        lastPossiblePortraitResponseAt: transition,
        lastResponseEvidence: 'legacy feed logs and cache history',
      };
      writeFileSync(
        acceptancePath,
        acceptance('exposed_without_deadline', {
          history: resolvedHistory,
          closures: [identified],
        }),
      );
      expect.soft(prepare('web').toString()).toContain('approved exposure exception');
      writeFileSync(
        acceptancePath,
        acceptance('unknown', { history: resolvedHistory, closures: [identified] }),
      );
      expect.soft(() => prepare('web')).toThrow();
      writeFileSync(acceptancePath, acceptance('no_public_portraits', exposure));
      for (const [group, [name, contents]] of Object.entries(files)) {
        const file = join(archive, group, name);
        writeFileSync(
          file,
          group === 'api' ? '/* REHEARSAL_MAILBOX */' + contents : contents + ' changed',
        );
        expect.soft(() => prepare('web')).toThrow();
        writeFileSync(file, contents);
      }
      for (const key of [
        'api',
        'web',
        'assets',
        'senderProfileId',
        'destinationProfileId',
      ] as const) {
        for (const replacement of [undefined, hash('other')]) {
          writeFileSync(
            evidencePath,
            JSON.stringify({ ...evidence, t071: { ...inquiry, [key]: replacement } }),
          );
          expect.soft(() => qualifiedArchive(qualification)).toThrow();
        }
      }
      for (const cases of [
        [],
        inquiry.cases.slice(1),
        Array(10).fill(inquiry.cases[0]),
        inquiry.cases.map((c) => ({ ...c, receipt: { ...c.receipt, fieldsMatch: false } })),
        inquiry.cases.map((c) => ({
          ...c,
          receipt: { ...c.receipt, receivedAt: '2026-11-28T12:07:00.000Z' },
        })),
      ]) {
        writeFileSync(evidencePath, JSON.stringify({ ...evidence, t071: { ...inquiry, cases } }));
        expect.soft(() => qualifiedArchive(qualification)).toThrow();
      }
      writeFileSync(
        evidencePath,
        JSON.stringify({ ...evidence, t074: { ...candidateProof, finalMode: 'on' } }),
      );
      expect.soft(() => prepare('api')).toThrow();
      writeFileSync(evidencePath, JSON.stringify(evidence));
      prepare('api');
      const config = JSON.parse(
        readFileSync(join(directory, '.wrangler/release-api.jsonc'), 'utf-8'),
      );
      expect(config.vars).not.toHaveProperty('OWNER_ALLOWLIST');
      expect(config.vars).not.toHaveProperty('GOOGLE_CLIENT_ID');
      expect(config.vars.WEB_ORIGIN).toBe('https://web.release-fixture.dev');
      expect.soft(config.workers_dev).toBe(false);
      expect.soft(config.preview_urls).toBe(false);
      expect.soft(config.vars.SESSION_SHARING_ENABLED).toBe('false');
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
      expect(config.no_bundle).toBe(true);
      expect(config.main).toBe(join(archive, 'api', 'index.js'));
      expect(JSON.stringify(config)).not.toMatch(
        /rehearsal-api|REHEARSAL_MAILBOX|REHEARSAL_CLOCK/i,
      );
      prepare('web');
      const web = JSON.parse(readFileSync(join(directory, '.wrangler/release-web.jsonc'), 'utf8'));
      expect.soft(web.workers_dev).toBe(false);
      expect.soft(web.preview_urls).toBe(false);
      expect(web.vars).not.toHaveProperty('SESSION_SHARING_ENABLED');
      expect(web.main).toBe(join(archive, 'web', 'worker.js'));
      expect(web.assets.directory).toBe(join(archive, 'assets'));
      expect(web.no_bundle).toBe(true);
      expect(web.services).toEqual([{ binding: 'API', service: 'fixture-api' }]);
      expect(web.vars).toMatchObject({
        API_ORIGIN: 'https://api.release-fixture.dev',
        WEB_ORIGIN: 'https://web.release-fixture.dev',
        PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
      });
      checkWorkerRoutes(web.assets.run_worker_first);
      const cli = join(
        dirname(createRequire(import.meta.url).resolve('wrangler/package.json')),
        'bin/wrangler.js',
      );
      for (const [kind, name] of [
        ['api', 'index.js'],
        ['web', 'worker.js'],
      ] as const) {
        const payload = join(directory, kind + '.multipart');
        execFileSync(
          process.execPath,
          [
            cli,
            'deploy',
            '--dry-run',
            '--config',
            '.wrangler/release-' + kind + '.jsonc',
            '--outfile',
            payload,
          ],
          {
            cwd: directory,
            stdio: 'pipe',
            env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
          },
        );
        const bytes = readFileSync(payload);
        const boundary = bytes.toString('utf8', 2, bytes.indexOf('\r\n'));
        const form = await new Response(new Uint8Array(bytes), {
          headers: { 'content-type': 'multipart/form-data; boundary=' + boundary },
        }).formData();
        for (const module of [name, 'modules/chunk.mjs']) {
          const part = form.get(module);
          if (!(part instanceof Blob)) throw Error('Upload omitted module ' + module);
          expect(Buffer.from(await part.arrayBuffer())).toEqual(
            readFileSync(join(archive, kind, module)),
          );
        }
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
