import { expect, test } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { createRequire } from 'node:module';
import { prepareRelease } from '../prepare-release';
import { marketingPaths, documentAliases } from '../../e2e/marketing-routes';
import {
  qualifiedArchive,
  qualifyCandidate,
  releaseManifests,
  verifyDeployedDelivery,
} from '../release-artifacts';
import { readDescriptionSnapshot } from '../release-descriptions';
import { checkedExposure } from '../release-exposure';
import { defaultDescriptions } from '../../packages/shared/src/schemas/siteContent';
import { DatabaseSync } from 'node:sqlite';
import { zipSync } from 'fflate';
import { unpackRelease } from '../release-package';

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

async function withRelease(
  run: (fixture: ReturnType<typeof releaseFixture>) => void | Promise<void>,
) {
  const parent = realpathSync(tmpdir());
  const directory = realpathSync(mkdtempSync(join(parent, 'radiant-release-test-')));
  if (dirname(directory) !== parent || !basename(directory).startsWith('radiant-release-test-'))
    throw Error('Unsafe temporary cleanup path');
  try {
    await run(releaseFixture(directory));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function releaseFixture(directory: string) {
  const archive = join(directory, 'archive');
  const evidencePath = join(directory, 'qualification.json');
  const home = 'Explore family portraits made at the Café and in our Connecticut studio.';
  const html = (text: string) =>
    '<!doctype html><head><meta name="description" content="' + text + '"></head>';
  const files = {
    api: ['index.js', 'export default {};'],
    web: ['worker.js', 'export default {};'],
    assets: ['index.html', html(home.replace('é', '&#233;'))],
  } as const;
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const digests: Record<string, string> = {};
  for (const [group, [name, contents]] of Object.entries(files)) {
    mkdirSync(join(archive, group), { recursive: true });
    writeFileSync(join(archive, group, name), contents);
    const prefix = group === 'assets' ? '' : 'entry\t' + name + '\n';
    let manifest = name + '\t' + hash(contents) + '\n';
    if (group === 'assets') {
      const entries = [manifest];
      for (const [key, description] of Object.entries(defaultDescriptions)) {
        if (key === 'home') continue;
        mkdirSync(join(archive, group, key));
        const body = html(description);
        writeFileSync(join(archive, group, key, name), body);
        entries.push(key + '/' + name + '\t' + hash(body) + '\n');
      }
      manifest = entries.sort().join('');
    } else {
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
    api: digests.api!,
    web: digests.web!,
    assets: digests.assets!,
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
  const deliveryDigest = hash('verification-delivery');
  const verification = {
    ...inquiry,
    trial: 'T073',
    runId: 'verification-run',
    deliveryDigest,
    summaryCount: inquiry.started,
    delivery: deliveryDigest,
    cases: inquiry.cases.map((c) => ({
      ...c,
      dispatch: { ...c.dispatch, source: 'code-request' },
    })),
  };
  const evidence = { t074: candidateProof, t071: inquiry, t073: verification };
  const snapshotPath = join(directory, 'descriptions.json');
  const closureRead = {
    releaseId: 'release-one',
    pauseId: 'closure-one',
    webOrigin: 'https://web.release-fixture.dev',
    apiOrigin: 'https://api.release-fixture.dev',
    databaseId: 'fixture-id',
    webBlocked: true,
    apiBlocked: true,
    state: 'paused',
    queued: 0,
    active: 0,
    scheduledRuns: [],
    writes: { state: 'closed', active: 0, outstanding: [] },
    schema: '0004',
    overrides: {},
  };
  writeFileSync(snapshotPath, JSON.stringify(closureRead));
  const qualification = {
    RELEASE_ARCHIVE: archive,
    RELEASE_QUALIFICATION: evidencePath,
    RELEASE_SENDER_PROFILE: sender,
    RELEASE_DESTINATION_PROFILE: destination,
    VERIFICATION_DELIVERY_DIGEST: deliveryDigest,
    RELEASE_DESCRIPTION_SNAPSHOT: snapshotPath,
    RELEASE_ID: closureRead.releaseId,
    RELEASE_PAUSE_ID: closureRead.pauseId,
    WEB_ORIGIN: closureRead.webOrigin,
    API_ORIGIN: closureRead.apiOrigin,
    D1_DATABASE_ID: closureRead.databaseId,
  };
  const checkDescriptions = (change: object, pause = closureRead.pauseId) => {
    const original = JSON.stringify({ ...closureRead, ...change });
    writeFileSync(snapshotPath, original);
    try {
      return qualifiedArchive({ ...qualification, RELEASE_PAUSE_ID: pause });
    } finally {
      expect(readFileSync(snapshotPath, 'utf8')).toBe(original);
    }
  };
  return {
    directory,
    archive,
    home,
    html,
    hash,
    files,
    qualification,
    evidencePath,
    evidence,
    closureRead,
    checkDescriptions,
  };
}

test('the protected archive must match the pinned package and cannot write outside it', () =>
  withRelease(({ directory }) => {
    const files = {
      'api/index.js': Buffer.from('export default {};'),
      'web/worker.js': Buffer.from('export default {};'),
      'assets/index.html': Buffer.from('home'),
    };
    const bytes = zipSync(files);
    const digest = createHash('sha256').update(bytes).digest('hex');
    const output = join(directory, 'packaged');
    const check = (body: Uint8Array, pin: string) => unpackRelease(body, pin, output);
    expect.soft(() => check(bytes, '0'.repeat(64))).toThrow();
    const other = zipSync({ ...files, 'assets/../../other.txt': Buffer.from('unexpected') });
    expect.soft(() => check(other, createHash('sha256').update(other).digest('hex'))).toThrow();
    check(bytes, digest);
    expect(readFileSync(join(output, 'assets/index.html'))).toEqual(files['assets/index.html']);
  }));

test('an enabled pair requires matching T073 delivery and sender even with all approvals checked', () =>
  withRelease(({ archive, qualification, evidencePath, evidence, hash }) => {
    const settings = { ...qualification, SESSION_SHARING_ENABLED: 'true' };
    const verify = (proof: object) => {
      writeFileSync(evidencePath, JSON.stringify(proof));
      return qualifyCandidate(settings);
    };
    for (const change of [
      { deliveryDigest: hash('changed') },
      { deliveryDigest: undefined },
      { senderProfileId: hash('other') },
      { senderProfileId: undefined },
      { summaryCount: 9 },
      { status: 'failed' },
      { cases: evidence.t071.cases },
      { cases: [...evidence.t073.cases.slice(1), evidence.t073.cases[1]] },
    ])
      expect
        .soft(() => verify({ ...evidence, t073: { ...evidence.t073, ...change } }))
        .toThrow(/verification/i);
    expect.soft(() => verify({ ...evidence, t073: undefined })).toThrow(/verification/i);
    expect(verify(evidence)).toMatchObject({ verificationRunId: evidence.t073.runId });
    for (const value of [undefined, hash('different')])
      expect
        .soft(() => qualifyCandidate({ ...settings, VERIFICATION_DELIVERY_DIGEST: value }))
        .toThrow();
    writeFileSync(join(archive, 'web', 'worker.js'), 'export default {updated: true};');
    const web = releaseManifests(archive).web.sha256;
    const changed = { ...evidence, t074: { ...evidence.t074, web } };
    expect(() => verify(changed)).toThrow(/candidate/);
    expect(verify({ ...changed, t071: { ...evidence.t071, web } })).toMatchObject({
      verificationRunId: evidence.t073.runId,
    });
  }));

test('both V1 modes keep ingress closed when deployed delivery differs from the T071 cohort', () =>
  withRelease(({ archive, qualification, evidencePath, evidence, hash }) => {
    writeFileSync(evidencePath, JSON.stringify(evidence));
    const { api, web, assets, senderProfileId, destinationProfileId } = evidence.t071;
    for (const mode of ['off', 'on']) {
      const deployed = {
        api,
        web,
        assets,
        senderProfileId,
        destinationProfileId,
        webVersion: 'public-web',
        apiVersion: 'public-api',
        webOrigin: qualification.WEB_ORIGIN,
        apiOrigin: qualification.API_ORIGIN,
        releaseId: qualification.RELEASE_ID,
        webBlocked: true,
        apiBlocked: true,
        sharingMode: mode,
        ...(mode === 'on' && { deliveryDigest: evidence.t073.deliveryDigest }),
      };
      for (const change of [
        ...['api', 'web', 'assets', 'senderProfileId', 'destinationProfileId'].flatMap((k) => [
          { [k]: undefined },
          { [k]: hash('changed') },
        ]),
        { apiBlocked: false },
        ...(mode === 'on'
          ? [{ deliveryDigest: undefined }, { deliveryDigest: hash('different') }]
          : []),
        { webBlocked: false },
        { releaseId: 'other' },
        { sharingMode: 'unknown' },
        { webVersion: 'unrelated' },
        { apiVersion: undefined },
      ]) {
        let open = false;
        const verify = (snapshot: object) =>
          verifyDeployedDelivery(
            {
              ...qualification,
              SESSION_SHARING_ENABLED: String(mode === 'on'),
              RELEASE_API_VERSION: deployed.apiVersion,
              RELEASE_WEB_VERSION: deployed.webVersion,
            },
            snapshot,
          );
        expect
          .soft(() => {
            verify({ ...deployed, ...change });
            open = true;
          })
          .toThrow();
        expect.soft(open).toBe(false);
        expect(verify(deployed)).toMatchObject({ ...deployed, inquiryRunId: evidence.t071.runId });
      }
      expect(qualifyCandidate(qualification).archive).toBe(archive);
    }
  }));

test('release qualification compares all eight saved and packaged descriptions under the same closure', () =>
  withRelease((fixture) => {
    const { archive, home, evidencePath, evidence, checkDescriptions, qualification } = fixture;
    writeFileSync(evidencePath, JSON.stringify(evidence));
    expect(() =>
      qualifiedArchive({ ...qualification, RELEASE_DESCRIPTION_SNAPSHOT: undefined }),
    ).toThrow(/description/i);
    expect(checkDescriptions({ schema: '0003', overrides: null })).toBe(archive);
    expect(checkDescriptions({ overrides: { family: home.replace('family', 'maternity') } })).toBe(
      archive,
    );
    for (const family of [
      home + ' ',
      home.replace(' at the ', '\tat the\u00a0'),
      home.toUpperCase().normalize('NFD'),
    ])
      expect.soft(() => checkDescriptions({ overrides: { family } })).toThrow(/home.*family/);
    expect
      .soft(() => checkDescriptions({ overrides: { faq: defaultDescriptions.family + ' ' } }))
      .toThrow(/family.*faq/);
    for (const change of [
      { overrides: null },
      { overrides: { contact: 123 } },
      { overrides: { missing: home } },
      { schema: '0003', overrides: { about: home } },
      { schema: 'unknown' },
      { apiBlocked: false },
      { webBlocked: false },
      { databaseId: 'other' },
      { webOrigin: 'https://other.dev' },
      { apiOrigin: 'https://other.dev' },
      { pauseId: 'stale' },
      { releaseId: 'other' },
      { state: 'running' },
      { active: 1 },
      { queued: 1 },
      { scheduledRuns: [{ runId: 'outstanding' }] },
      { writes: { state: 'closed', active: 0, outstanding: [{ operationId: 'owner-edit' }] } },
      { writes: { state: 'closed', active: 0 } },
      { writes: { state: 'closed', active: 1 } },
    ])
      expect.soft(() => checkDescriptions(change)).toThrow(/description/i);
  }));

test('a failed private probe keeps the retained Family edit and both hosts closed during V1 rollback', () =>
  withRelease(async (fixture) => {
    const { archive, home, html, files, evidencePath, evidence, closureRead, checkDescriptions } =
      fixture;
    using db = new DatabaseSync(':memory:');
    let pauseId = closureRead.pauseId;
    let running = false;
    const operator = {
      readClosure: async () => ({ ...closureRead, pauseId, state: running ? 'running' : 'paused' }),
      first: async (sql: string) => db.prepare(sql).get(),
    };
    const inspect = async (target = operator) =>
      checkDescriptions(await readDescriptionSnapshot(target), pauseId);
    const oldSchema = {
      ...operator,
      readClosure: async () => ({ ...(await operator.readClosure()), schema: '0003' }),
    };
    writeFileSync(evidencePath, JSON.stringify(evidence));
    expect(await inspect(oldSchema)).toBe(archive);
    await expect(inspect()).rejects.toThrow(/closure/i);
    db.exec(
      'CREATE TABLE site_content(id INTEGER PRIMARY KEY, description_overrides TEXT NOT NULL)',
    );
    await expect(inspect(oldSchema)).rejects.toThrow(/closure/i);
    await expect(inspect()).rejects.toThrow(/closure/i);
    db.prepare('INSERT INTO site_content VALUES(1, ?)').run('{}');

    // The next release has a different Home default. Resume only internal writes.
    const homePath = join(archive, 'assets/index.html');
    const newHome = home.replace('family', 'newborn');
    writeFileSync(homePath, html(newHome));
    const assets = releaseManifests(archive).assets.sha256;
    writeFileSync(
      evidencePath,
      JSON.stringify({
        t071: { ...evidence.t071, assets },
        t074: { ...evidence.t074, assets },
      }),
    );
    expect(await inspect()).toBe(archive);
    const saveFamily = (value: string) => {
      if (!running) throw Error('Writes closed');
      return db
        .prepare('UPDATE site_content SET description_overrides=? WHERE id=1')
        .run(JSON.stringify({ family: value })).changes;
    };
    const retained = { family: home };
    expect(checkDescriptions({ overrides: retained })).toBe(archive);
    running = true;
    expect(saveFamily(home)).toBe(1);
    await expect(inspect()).rejects.toThrow(/closure/i);

    // Simulate a failed private probe after resume. Restore code only, preserving D1.
    const probe = new Response(null, { status: 503 });
    if (!probe.ok) {
      running = false;
      pauseId = 'rollback-drain';
      writeFileSync(homePath, files.assets[1]);
      writeFileSync(evidencePath, JSON.stringify(evidence));
    }
    await expect(inspect()).rejects.toThrow(/home.*family/);
    expect(await operator.readClosure()).toMatchObject({
      state: 'paused',
      webBlocked: true,
      apiBlocked: true,
    });
    expect(
      db.prepare('SELECT description_overrides FROM site_content').get()?.description_overrides,
    ).toBe(JSON.stringify(retained));
    let reads = 0;
    await expect(
      inspect({
        ...operator,
        readClosure: async () => ({ ...(await operator.readClosure()), apiBlocked: ++reads === 1 }),
      }),
    ).rejects.toThrow(/closure/i);

    // Clear the override through the authorized fixture edit and require a fresh drain.
    const recovery = await readDescriptionSnapshot(operator);
    running = true;
    expect(saveFamily('')).toBe(1);
    running = false;
    pauseId = 'fresh-drain';
    expect(() => checkDescriptions(recovery, pauseId)).toThrow(/description/i);
    expect(await inspect()).toBe(archive);
  }));

test(
  'prepared configs keep credentials in Worker secrets and upload the qualified modules byte for byte',
  { timeout: 20000 },
  () =>
    withRelease(async (fixture) => {
      const { directory, archive, hash, files, qualification, evidencePath, evidence } = fixture;
      const { t071: inquiry, t074: candidateProof } = evidence;
      for (const feature of ['001-radiant-images-website', '002-radiant-images-v1-intent']) {
        const path = 'specs/' + feature;
        mkdirSync(join(directory, path), { recursive: true });
        writeFileSync(
          join(directory, path, 'tasks.md'),
          readFileSync(join(path, 'tasks.md'), 'utf8').replaceAll('- [ ] T', '- [X] T'),
        );
      }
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
      const historyPath = join(directory, 'serving-history.json');
      writeFileSync(historyPath, JSON.stringify(history));
      const prepare = (
        kind: 'api' | 'web' | 'preflight' | 'check-web' | 'check-api',
        flag = 'false',
        options: Record<string, string> = {},
      ) =>
        prepareRelease(
          kind,
          {
            PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
            TURNSTILE_SITE_KEY: 'fixture-approved-site-key',
            WEB_WORKER_NAME: 'fixture-web',
            API_WORKER_NAME: 'fixture-api',
            D1_DATABASE_NAME: 'fixture-db',
            MEDIA_BUCKET: 'fixture-media',
            RECOVERY_BUCKET: 'fixture-recovery',
            OWNER_ALLOWLIST: 'owner@example.test',
            GOOGLE_CLIENT_ID: 'fixture-client-id',
            SESSION_SHARING_ENABLED: flag,
            RELEASE_SERVING_HISTORY: historyPath,
            ...qualification,
            ...options,
          },
          directory,
        );
      expect.soft(() => prepare('api')).toThrow();
      writeFileSync(evidencePath, JSON.stringify(evidence));
      const original = readFileSync('specs/002-radiant-images-v1-intent/acceptance.md', 'utf8');
      writeFileSync(acceptancePath, original);
      for (const mode of ['true', 'false']) expect.soft(() => prepare('api', mode)).toThrow();
      const targetPath = join(directory, 'target.json');
      const predecessorEnv = {
        RELEASE_OPERATION: 'publish-bounded-001',
        RELEASE_TOOLING: hash('tooling'),
        RELEASE_TARGET_SNAPSHOT: targetPath,
      };
      const starting = {
        webOrigin: qualification.WEB_ORIGIN,
        apiOrigin: qualification.API_ORIGIN,
        webVersion: 'deployed-web',
        apiVersion: 'deployed-api',
        schema: '0003',
        sharingMode: 'off',
        installation: 'original',
        api: hash('original'),
      };
      const pair = { api: inquiry.api, web: inquiry.web, assets: inquiry.assets };
      const result = { ...pair, tooling: predecessorEnv.RELEASE_TOOLING, status: 'passed' };
      const predecessor = {
        ...pair,
        starting,
        build: 'bounded-001',
        schema: '0003',
        migrations: [],
        sharingMode: 'off',
        archivedFeed: 'photo-free',
        boundedFeed: '/public/001/bootstrap',
        deadlineVerified: true,
        rehearsals: { T076a: result, T076b: result, T076c: result, T076k: result },
      };
      writeFileSync(evidencePath, JSON.stringify({ predecessor }));
      writeFileSync(targetPath, JSON.stringify(starting));
      expect.soft(() => prepare('api', 'false', predecessorEnv)).not.toThrow();
      const staged = JSON.parse(
        readFileSync(join(directory, '.wrangler/release-api.jsonc'), 'utf8'),
      );
      expect.soft(staged.vars.RELEASE_START_CLOSED).toBe(qualification.RELEASE_ID);
      expect.soft(staged.d1_databases[0]).not.toHaveProperty('migrations_dir');
      expect.soft(() => prepare('web', 'false', predecessorEnv)).not.toThrow();
      const installed = { ...starting, installation: 'qualified', api: pair.api };
      writeFileSync(targetPath, JSON.stringify(installed));
      expect.soft(() => prepare('web', 'false', predecessorEnv)).toThrow();
      writeFileSync(
        evidencePath,
        JSON.stringify({ predecessor: { ...predecessor, starting: installed } }),
      );
      expect.soft(() => prepare('api', 'false', predecessorEnv)).toThrow();
      expect.soft(() => prepare('web', 'false', predecessorEnv)).not.toThrow();
      writeFileSync(evidencePath, JSON.stringify(evidence));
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
      const cleared = '2026-11-11T00:00:00.000Z';
      const resolvedHistory = { ...history, cacheClearedAt: cleared };
      const identified = {
        ...closure,
        soleFrom: cleared,
        lastPossiblePortraitResponseAt: transition,
        lastResponseEvidence: 'legacy feed logs and cache history',
      };
      writeFileSync(historyPath, JSON.stringify(resolvedHistory));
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
      // Approval cannot fill a gap, replace an independent read, or start the soak early.
      for (const mode of ['true', 'false']) expect.soft(() => prepare('api', mode)).toThrow();
      writeFileSync(historyPath, JSON.stringify(history));
      expect
        .soft(() => prepare('preflight', 'false', { RELEASE_DESCRIPTION_SNAPSHOT: '' }))
        .not.toThrow();
      expect
        .soft(() => prepare('check-api', 'false', { RELEASE_DESCRIPTION_SNAPSHOT: '' }))
        .not.toThrow();
      expect
        .soft(() => prepare('check-web', 'false', { RELEASE_DESCRIPTION_SNAPSHOT: '' }))
        .not.toThrow();
      expect.soft(() => prepare('api', 'false', { RELEASE_DESCRIPTION_SNAPSHOT: '' })).toThrow();
      for (const partial of [
        { ...history, gaps: [{ from: null, until: epoch, source: 'missing routing logs' }] },
        { ...history, gaps: [{ from: epoch, until: transition, builds: [] }] },
        {
          ...history,
          intervals: [{ ...history.intervals[0], from: undefined }, history.intervals[1]],
        },
        { ...history, intervals: [{ ...history.intervals[0], builds: [] }, history.intervals[1]] },
        {
          ...history,
          intervals: [{ ...history.intervals[0], builds: [hash('missing')] }, history.intervals[1]],
        },
        { ...history, cacheClearedAt: '2026-11-11T00:00:00.001Z' },
        {
          ...history,
          intervals: [
            history.intervals[0],
            { ...history.intervals[1], until: cleared, builds: [], noPublicTraffic: true },
            { ...history.intervals[1], from: cleared },
          ],
        },
      ]) {
        const markdown = acceptance('unknown', { history: partial, closures: [closure] });
        expect.soft(() => checkedExposure(markdown, history.target)).toThrow();
      }
      const privateStart = {
        ...history,
        intervals: [
          { ...history.intervals[0], builds: [], noPublicTraffic: true },
          history.intervals[1],
        ],
      };
      expect(
        checkedExposure(
          acceptance('no_public_portraits', { history: privateStart, closures: [] }, false),
          history.target,
        ),
      ).toEqual([nextWeb + ' verified_deadline']);
      expect(checkedExposure(acceptance('no_public_portraits', exposure), history.target)).toEqual([
        priorWeb + ' no_public_portraits',
        nextWeb + ' verified_deadline',
      ]);
      const restarted = {
        ...history,
        intervals: [
          history.intervals[0],
          { ...history.intervals[1], until: cleared, builds: [], noPublicTraffic: true },
          { ...history.intervals[1], from: cleared },
        ],
      };
      expect(
        checkedExposure(
          acceptance('unknown', {
            history: restarted,
            closures: [{ ...closure, soleFrom: cleared }],
          }),
          history.target,
        ),
      ).toContain(priorWeb + ' approved exposure exception');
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
      prepare('api', 'true');
      const enabled = JSON.parse(
        readFileSync(join(directory, '.wrangler/release-api.jsonc'), 'utf8'),
      );
      expect(enabled.vars).toMatchObject({
        SESSION_SHARING_ENABLED: 'true',
        VERIFICATION_DELIVERY_DIGEST: evidence.t073.deliveryDigest,
      });
      prepare('web', 'true');
      const enabledWeb = JSON.parse(
        readFileSync(join(directory, '.wrangler/release-web.jsonc'), 'utf8'),
      );
      expect(enabledWeb.vars).not.toHaveProperty('VERIFICATION_DELIVERY_DIGEST');
      expect(enabledWeb.vars).not.toHaveProperty('SESSION_SHARING_ENABLED');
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
      expect.soft(config.vars.RELEASE_TARGET).toBe('fixture-api');
      expect.soft(config.version_metadata).toEqual({ binding: 'RELEASE_VERSION' });
      expect.soft(config.vars).not.toHaveProperty('RELEASE_CREDENTIALS');
      expect.soft(config.triggers.crons).toEqual(['*/5 * * * *', '0 3 * * *']);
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
    }),
);
