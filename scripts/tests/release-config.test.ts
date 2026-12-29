import { expect, test } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { createHash, createHmac } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { createRequire } from 'node:module';
import { prepareRelease } from '../prepare-release';
import { withReleaseControl } from '../release-control';
import { marketingPaths, documentAliases } from '../../e2e/marketing-routes';
import {
  qualifiedArchive,
  qualifyCandidate,
  releaseManifests,
  servingDescriptions,
  verifyDeployedDelivery,
} from '../release-artifacts';
import { readDescriptionSnapshot } from '../release-descriptions';
import { checkedExposure } from '../release-exposure';
import { defaultDescriptions } from '../../packages/shared/src/schemas/siteContent';
import { DatabaseSync } from 'node:sqlite';
import { zipSync } from 'fflate';
import { unpackRelease } from '../release-package';
import { trialConfigs } from '../prepare-live-mail-trial';
import { privateCandidateConfigs } from '../private-browser/prepare-rehearsal';
import { openV1, releaseSettings } from '../release-ingress';
import { ReleaseOwner, type ReleaseIntent, type ReleaseStore } from '../release-owner';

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
    schema: '0004',
    apiOrigin: 'https://api.release-fixture.dev',
    webOrigin: 'https://web.release-fixture.dev',
    finalMode: 'off',
    offProbe: {
      apiVersion: candidateInfo.apiVersion,
      webVersion: candidateInfo.webVersion,
      sharingMode: 'off',
      ownerActivity: true,
      owner: 'session_sharing_off',
      clients: Array(4).fill('not_available'),
      issued: 0,
      sent: 0,
    },
    enabledProbe: {
      checkedAt: '2026-11-28T11:55:00.000Z',
      apiVersion: 'private-enabled-version',
      webVersion: candidateInfo.webVersion,
      sharingMode: 'on',
      shared: true,
      view: 'verification_required',
      revoked: 'not_available',
      issued: 0,
      ownerActivity: true,
      sent: 0,
    },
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
  const deliveryDigest = candidateInfo.api;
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
    RECOVERY_BUCKET: 'fixture-recovery',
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

test('private qualification uses the same archived V1 pair without production release approval', () =>
  withRelease(({ archive, qualification, evidence, hash }) => {
    const { api, web } = evidence.t071;
    writeFileSync(
      join(archive, 'assets/portfolio/index.html'),
      '<link rel="canonical" href="' + qualification.WEB_ORIGIN + '/portfolio"/>',
    );
    writeFileSync(
      join(archive, 'assets/security-policy.json'),
      JSON.stringify({
        'Content-Security-Policy':
          "default-src 'self'; connect-src 'self' " +
          qualification.API_ORIGIN +
          ' https://challenges.cloudflare.com data:;',
      }),
    );
    const assets = releaseManifests(archive).assets.sha256;
    const pinned = { archive, digests: { api, web, assets } };
    const inventory = {
      accountId: '0'.repeat(32),
      apiWorker: 'trial-api',
      webWorker: 'trial-web',
      controlWorker: 'trial-control',
      operatorWorker: 'trial-operator',
      webOrigin: qualification.WEB_ORIGIN,
      apiOrigin: qualification.API_ORIGIN,
      databaseName: 'trial-db',
      databaseId: '00000000-0000-0000-0000-000000000001',
      mediaBucket: 'trial-media',
      recoveryBucket: 'trial-recovery',
      probeClient: 'synthetic',
      operatorIds: [],
    };
    const candidate = (mode: 'on' | 'off', pin = pinned, target = 'private-candidate') =>
      privateCandidateConfigs(
        { target, run: 'review' },
        inventory.databaseId,
        inventory.webOrigin,
        inventory.apiOrigin,
        { ...pin, mode },
      );
    const trial = trialConfigs(inventory, pinned);
    for (const change of [
      { apiWorker: 'radiant-images-api' },
      { webWorker: 'radiant-images-web' },
      { mediaBucket: 'radiant-images-media' },
      { recoveryBucket: 'radiant-images-recovery' },
      { databaseName: 'radiant-images' },
      { webWorker: 'radiant-images-web-rehearsal' },
      { apiWorker: 'ri-private-candidate-review-api' },
      { databaseId: '003885df-e1f5-4bc1-acf6-8a21915e7406' },
    ])
      expect.soft(() => trialConfigs({ ...inventory, ...change }, pinned)).toThrow(/isolated/i);
    expect
      .soft(() =>
        privateCandidateConfigs(
          { target: 'private-candidate', run: 'review' },
          '003885df-e1f5-4bc1-acf6-8a21915e7406',
          inventory.webOrigin,
          inventory.apiOrigin,
          { ...pinned, mode: 'off' },
        ),
      )
      .toThrow(/isolated/i);
    expect.soft(trial.api.main).toBe(join(archive, 'api/index.js'));
    expect.soft(trial.web.assets.directory).toBe(join(archive, 'assets'));
    expect.soft(trial.api.vars.TRIAL_LIVE_SENDING).toBe('disabled');
    for (const mode of ['off', 'on'] as const) {
      const pair = candidate(mode);
      expect(Object.keys(pair).sort()).toEqual(['api', 'web']);
      expect(pair.api.vars).toEqual({
        WEB_ORIGIN: inventory.webOrigin,
        API_ORIGIN: inventory.apiOrigin,
        TRIAL_TARGET: 'private-candidate',
        RELEASE_TARGET: pair.api.name,
        SESSION_SHARING_ENABLED: String(mode === 'on'),
      });
      expect(pair.api.d1_databases[0]?.database_name).toBe('ri-private-candidate-review');
      expect(pair.api.r2_buckets.map((row) => row.bucket_name)).toEqual([
        'ri-private-candidate-review-media',
        'ri-private-candidate-review-recovery',
      ]);
      expect(pair.web.name).toBe('radiant-images-web-rehearsal');
      expect(pair.web.services).toEqual([{ binding: 'API', service: pair.api.name }]);
      expect(pair.web.vars).not.toHaveProperty('SESSION_SHARING_ENABLED');
      expect(JSON.stringify(pair)).not.toMatch(/REHEARSAL_|TRIAL_LIVE_SENDING|mailbox|triggers/);
      for (const configs of [pair, trial]) {
        for (const [service, entry] of [
          ['web', 'worker.js'],
          ['api', 'index.js'],
        ] as const) {
          expect(configs[service]).toMatchObject({
            main: join(archive, service, entry),
            base_dir: join(archive, service),
            no_bundle: true,
            find_additional_modules: true,
            routes: [],
            workers_dev: false,
            preview_urls: false,
          });
          expect(configs[service]).not.toHaveProperty('minify');
        }
        expect(configs.web.assets.directory).toBe(join(archive, 'assets'));
        checkWorkerRoutes(configs.web.assets.run_worker_first);
      }
    }
    expect(() => candidate('off', pinned, 'cutover-rehearsal')).toThrow();
    for (const field of ['api', 'web', 'assets']) {
      const changed = { archive, digests: { ...pinned.digests, [field]: hash('substitution') } };
      expect(() => trialConfigs(inventory, changed)).toThrow(/manifest/i);
      expect(() => candidate('off', changed)).toThrow(/manifest/i);
    }
  }));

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

test.each(['true', 'false'])(
  'T074 requires the final off probe on the exact pair before promotion with sharing %s',
  (flag) =>
    withRelease(({ qualification, evidencePath, evidence }) => {
      const check = (change: object) => {
        writeFileSync(
          evidencePath,
          JSON.stringify({ ...evidence, t074: { ...evidence.t074, ...change } }),
        );
        return qualifyCandidate({ ...qualification, SESSION_SHARING_ENABLED: flag });
      };
      const off = evidence.t074.offProbe;
      for (const change of [
        { offProbe: undefined },
        { apiOrigin: qualification.WEB_ORIGIN },
        { webOrigin: undefined },
        { schema: '0003' },
        { checkedAt: '2999-01-01T00:00:00.000Z' },
        ...[
          { apiVersion: 'other' },
          { webVersion: 'other' },
          { ownerActivity: false },
          { sharingMode: 'on' },
          { owner: 'unauthorized' },
          { clients: off.clients.slice(1) },
          { issued: 1 },
          { sent: 1 },
        ].map((patch) => ({ offProbe: { ...off, ...patch } })),
        // A later or undated mode change invalidates the final off observation in either mode.
        { checkedAt: evidence.t074.enabledProbe.checkedAt },
        { checkedAt: '2026-11-28T11:54:59.999Z' },
        { enabledProbe: { ...evidence.t074.enabledProbe, checkedAt: undefined } },
        ...(flag === 'true'
          ? [{ enabledProbe: { ...evidence.t074.enabledProbe, issued: 1 } }]
          : []),
      ])
        expect.soft(() => check(change)).toThrow(/candidate/i);
      expect(() => check({})).not.toThrow();
      if (flag === 'false') expect(() => check({ enabledProbe: undefined })).not.toThrow();
    }),
);

test.each(['true', 'false'])('rejects future trial results with sharing %s', (flag) =>
  withRelease(({ qualification, evidencePath, evidence }) => {
    const settings = { ...qualification, SESSION_SHARING_ENABLED: flag };
    for (const trial of ['t071', 't073'] as const) {
      writeFileSync(
        evidencePath,
        JSON.stringify({
          ...evidence,
          [trial]: { ...evidence[trial], finishedAt: '2999-11-28T12:05:00.000Z' },
        }),
      );
      const check = () => qualifyCandidate(settings);
      if (trial === 't073' && flag === 'false') expect(check).not.toThrow();
      else expect.soft(check).toThrow(/trial/i);
    }
  }),
);

test('T073 requires both trial runtime versions only when serving with sharing enabled', () =>
  withRelease(({ qualification, evidencePath, evidence }) => {
    const check = (versions: object, enabled: boolean) => {
      writeFileSync(
        evidencePath,
        JSON.stringify({ ...evidence, t073: { ...evidence.t073, ...versions } }),
      );
      return qualifyCandidate({ ...qualification, SESSION_SHARING_ENABLED: String(enabled) });
    };
    for (const field of ['apiVersion', 'webVersion']) {
      for (const value of [undefined, '', 'invalid version', 1]) {
        const versions = { [field]: value };
        expect.soft(() => check(versions, true)).toThrow(/verification/i);
        expect(() => check(versions, false)).not.toThrow();
      }
    }
    // The live trial uses its own deployments, independent of the private candidate.
    expect(check({ apiVersion: 'trial-api', webVersion: 'trial-web' }, true)).toMatchObject({
      verificationRunId: evidence.t073.runId,
    });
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

test('T073 cannot follow a changed API through promotion, activation or recovered opening', () =>
  withRelease(({ archive, qualification, evidencePath, evidence }) => {
    writeFileSync(join(archive, 'api/modules/chunk.mjs'), 'export const value = 2;');
    const api = releaseManifests(archive).api.sha256;
    const settings = { ...qualification, SESSION_SHARING_ENABLED: 'true' };
    const refreshed = {
      ...evidence,
      t071: { ...evidence.t071, api },
      t074: { ...evidence.t074, api },
    };
    const check = (t073: object, delivery: string) => {
      writeFileSync(evidencePath, JSON.stringify({ ...refreshed, t073 }));
      return qualifyCandidate({ ...settings, VERIFICATION_DELIVERY_DIGEST: delivery });
    };
    const old = evidence.t073;
    expect.soft(() => check(old, old.delivery)).toThrow(/verification/i);
    expect.soft(() => check({ ...old, api }, old.delivery)).toThrow(/verification/i);
    expect
      .soft(() => check({ ...old, deliveryDigest: api, delivery: api }, api))
      .toThrow(/verification/i);
    expect(check({ ...old, api, deliveryDigest: api, delivery: api }, api)).toMatchObject({
      verificationRunId: old.runId,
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
      const runner = () =>
        JSON.parse(readFileSync(join(directory, '.wrangler/release-control.jsonc'), 'utf8'));
      expect(runner()).toEqual({
        name: 'radiant-release-control',
        compatibility_date: staged.compatibility_date,
        workers_dev: false,
        preview_urls: false,
        observability: { enabled: false },
        services: [
          {
            binding: 'CONTROL',
            service: staged.name,
            entrypoint: 'ReleaseOperations',
            remote: true,
          },
        ],
      });
      expect.soft(() => prepare('web', 'false', predecessorEnv)).not.toThrow();
      const predecessorWeb = JSON.parse(
        readFileSync(join(directory, '.wrangler/release-web.jsonc'), 'utf8'),
      );
      // The 001 Worker has only private fallback routes. Marketing documents
      // must be served directly from its prerendered assets.
      expect.soft(predecessorWeb.assets.run_worker_first).toEqual(['/admin', '/admin/*', '/q/*']);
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
      const running = {
        apiOrigin: qualification.API_ORIGIN,
        webOrigin: qualification.WEB_ORIGIN,
        api: inquiry.api,
        web: inquiry.web,
        assets: inquiry.assets,
        apiVersion: 'production-api',
        webVersion: 'production-web',
        schema: '0004',
        sharingMode: 'off',
        signingGeneration: hash('active-generation'),
      };
      const production = (pair = running) => ({
        target: 'fixture-api',
        releaseId: qualification.RELEASE_ID,
        owner: null,
        deployed: pair,
        verified: { ...pair, external: 'passed', target: 'production', rollbackAvailable: true },
      });
      const enabledStart = { ...running, sharingMode: 'on' };
      const checkStart = (start: unknown, operation = 'promote', flag = 'true') => {
        writeFileSync(targetPath, JSON.stringify(start));
        return prepare('preflight', flag, {
          RELEASE_OPERATION: operation,
          RELEASE_TARGET_SNAPSHOT: targetPath,
        });
      };
      const activate = (start: unknown) => checkStart(start, 'activate-sharing');
      const suspend = (start: unknown) => checkStart(start, 'promote', 'false');
      // A known exposure requires at least one portrait in the permission review.
      // An unknown build may have had no published portraits during its interval.
      const emptyReview = { ...closure, reviewed: 0, withdrawn: 0, verifiedAbsent: 0 };
      // An archived tab can still read the legacy feed after a web-only replacement.
      // A portrait response before this build first served is not evidence against it.
      for (const [last, possible] of [
        ['2026-10-31T23:59:59.999Z', false],
        [epoch, true],
        ['2026-11-10T12:00:00.000Z', true],
      ] as const) {
        const observed = { ...resolvedHistory, feedLastReturnedPortraitAt: last };
        writeFileSync(historyPath, JSON.stringify(observed));
        const complete = { ...closure, soleFrom: cleared, reviewThrough: cleared };
        for (const [classification, closures] of [
          ['no_public_portraits', []],
          ['unknown', [{ ...complete, reviewed: 0, withdrawn: 0, verifiedAbsent: 0 }]],
          ['unknown', [complete]],
        ] as const) {
          writeFileSync(
            acceptancePath,
            acceptance(classification, { history: observed, closures }),
          );
          for (const start of [running, enabledStart]) {
            const preflight = () =>
              checkStart(production(start), 'promote', String(start.sharingMode === 'on'));
            if (possible && !closures[0]?.reviewed) expect.soft(preflight).toThrow(/portrait/i);
            else expect.soft(preflight).not.toThrow();
          }
        }
      }
      writeFileSync(historyPath, JSON.stringify(history));
      for (const [classification, review, allowed] of [
        ['exposed_without_deadline', emptyReview, false],
        ['exposed_without_deadline', closure, true],
        ['unknown', emptyReview, true],
      ] as const) {
        writeFileSync(acceptancePath, acceptance(classification, { history, closures: [review] }));
        for (const start of [running, enabledStart]) {
          const preflight = () =>
            checkStart(production(start), 'promote', String(start.sharingMode === 'on'));
          if (allowed)
            expect.soft(preflight()).toContain(priorWeb + ' approved exposure exception');
          else expect.soft(preflight).toThrow(/permission or withdrawal review/);
        }
      }
      writeFileSync(acceptancePath, acceptance('no_public_portraits', exposure));
      // A non-boolean declaration must never override the list of serving builds.
      const contradictory = {
        ...history,
        intervals: [{ ...history.intervals[0], noPublicTraffic: 'true' }, history.intervals[1]],
      };
      expect
        .soft(() =>
          checkedExposure(
            acceptance('no_public_portraits', { history: contradictory, closures: [] }),
            history.target,
            contradictory,
          ),
        )
        .toThrow(/interval/);
      for (const bad of [
        null,
        { ...production(enabledStart), owner: 'different' },
        production({ ...enabledStart, web: hash('changed') }),
        production({ ...enabledStart, api: hash('changed') }),
        production({ ...enabledStart, assets: hash('changed') }),
      ])
        expect.soft(() => suspend(bad)).toThrow();
      expect.soft(() => suspend(production())).not.toThrow();
      const oldPair = { ...running, schema: '0003', signingGeneration: undefined };
      const oldTarget = {
        ...production(),
        deployed: oldPair,
        verified: { ...production().verified, ...oldPair },
      };
      expect.soft(() => suspend(oldTarget)).not.toThrow();
      expect.soft(() => checkStart(oldTarget)).toThrow();
      expect.soft(() => suspend(production(enabledStart))).not.toThrow();
      const suspension = { RELEASE_OPERATION: 'promote', RELEASE_TARGET_SNAPSHOT: targetPath };
      expect.soft(() => prepare('check-api', 'false', suspension)).not.toThrow();
      expect.soft(() => prepare('check-web', 'false', suspension)).toThrow(/only the API/);
      for (const invalid of [
        null,
        {},
        production(),
        { ...production(enabledStart), owner: 'competitor' },
        { ...production(enabledStart), deployed: { ...enabledStart, apiVersion: 'wrong' } },
        { ...production(enabledStart), deployed: { ...enabledStart, sharingMode: 'off' } },
        {
          ...production(enabledStart),
          verified: { ...production(enabledStart).verified, external: 'failed' },
        },
      ])
        expect.soft(() => checkStart(invalid)).toThrow();
      expect.soft(() => checkStart(production(enabledStart))).not.toThrow();
      const key = crypto.randomUUID();
      const rotation = {
        previousPackage: hash('previous zip'),
        generation: createHmac('sha256', key).update('session-sharing:generation').digest('hex'),
      };
      const options = {
        RELEASE_ROTATION: 'deploy',
        RELEASE_OPERATION: 'promote',
        RELEASE_TARGET_SNAPSHOT: targetPath,
        RELEASE_SIGNING_KEY: key,
        RELEASE_RECOVERY_ARCHIVE: archive,
      };
      expect.soft(() => prepare('preflight', 'true', options)).toThrow(/rotation/i);
      writeFileSync(evidencePath, JSON.stringify({ ...evidence, rotation }));
      expect(() => prepare('preflight', 'true', options)).not.toThrow();
      for (const patch of [
        { RELEASE_SIGNING_KEY: crypto.randomUUID() },
        { RELEASE_SIGNING_KEY: '' },
      ])
        expect
          .soft(() => prepare('preflight', 'true', { ...options, ...patch }))
          .toThrow(/rotation/i);
      writeFileSync(
        targetPath,
        JSON.stringify(production({ ...enabledStart, api: hash('wrong recovery archive') })),
      );
      expect.soft(() => prepare('preflight', 'true', options)).toThrow(/rotation/i);
      writeFileSync(
        targetPath,
        JSON.stringify(production({ ...enabledStart, signingGeneration: rotation.generation })),
      );
      expect.soft(() => prepare('preflight', 'true', options)).toThrow(/rotation/i);
      writeFileSync(targetPath, JSON.stringify(production(enabledStart)));
      writeFileSync(evidencePath, JSON.stringify(evidence));
      for (const enabledProbe of [
        undefined,
        { ...candidateProof.enabledProbe, sent: 1 },
        { ...candidateProof.enabledProbe, apiVersion: candidateProof.apiVersion },
        { ...candidateProof.enabledProbe, webVersion: 'unrelated' },
      ]) {
        writeFileSync(
          evidencePath,
          JSON.stringify({ ...evidence, t074: { ...candidateProof, enabledProbe } }),
        );
        expect.soft(() => checkStart(production(enabledStart))).toThrow();
      }
      writeFileSync(evidencePath, JSON.stringify(evidence));
      expect.soft(() => activate(production())).not.toThrow();
      for (const invalid of [
        production(enabledStart),
        { ...production(), owner: 'other' },
        null,
        production({ ...running, api: hash('unqualified') }),
        production({ ...running, web: hash('unqualified') }),
        { ...production(), verified: { ...production().verified, rollbackAvailable: false } },
      ])
        expect.soft(() => activate(invalid)).toThrow();
      expect.soft(() => checkStart(production(), 'activate-sharing', 'false')).toThrow();
      for (const item of ['T072', 'T073']) {
        const tasks = join(directory, 'specs/002-radiant-images-v1-intent/tasks.md');
        const original = readFileSync(tasks, 'utf8');
        writeFileSync(tasks, original.replace('- [X] ' + item + ' ', '- [ ] ' + item + ' '));
        expect.soft(() => activate(production())).toThrow(new RegExp(item));
        writeFileSync(tasks, original);
      }
      writeFileSync(evidencePath, JSON.stringify({ ...evidence, t073: null }));
      expect.soft(() => activate(production())).toThrow();
      writeFileSync(evidencePath, JSON.stringify(evidence));
      writeFileSync(targetPath, JSON.stringify(production(enabledStart)));
      prepare('api', 'true', { RELEASE_TARGET_SNAPSHOT: targetPath });
      const enabled = JSON.parse(
        readFileSync(join(directory, '.wrangler/release-api.jsonc'), 'utf8'),
      );
      expect(enabled.vars).toMatchObject({
        SESSION_SHARING_ENABLED: 'true',
        VERIFICATION_DELIVERY_DIGEST: evidence.t073.deliveryDigest,
      });
      prepare('web', 'true', { RELEASE_TARGET_SNAPSHOT: targetPath });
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
      expect(runner().services[0].service).toBe(config.name);
      const scope = {
        service: config.name,
        releaseId: qualification.RELEASE_ID,
        credential: crypto.randomUUID(),
        configPath: join(directory, '.wrangler/release-control.jsonc'),
      };
      const observed: string[] = [];
      let disposed = 0;
      const connect = async (path: string) => {
        expect(path).toBe(scope.configPath);
        return {
          env: {
            CONTROL: {
              fetch: async (request: Request) => {
                expect(request.headers.get('Authorization')).toBe('Bearer ' + scope.credential);
                expect(request.redirect).toBe('manual');
                observed.push(request.method + ' ' + request.url);
                if (request.method === 'POST')
                  expect(await request.json()).toEqual({ releaseId: scope.releaseId });
                return Response.json({ state: 'paused' });
              },
            },
          },
          dispose: async () => {
            disposed++;
          },
        };
      };
      await expect(
        withReleaseControl({ ...scope, service: 'another-api' }, async () => {}, connect),
      ).rejects.toThrow(/scope/);
      await expect(
        withReleaseControl({ ...scope, credential: '' }, async () => {}, connect),
      ).rejects.toThrow(/scope/);
      await expect(
        withReleaseControl(
          scope,
          async (control) => {
            await expect(control('schedules/pause', { releaseId: 'other' })).rejects.toThrow();
            await expect(control('schedules/status?target=other')).rejects.toThrow();
            await control('schedules/status');
            await control('schedules/pause', { releaseId: scope.releaseId });
            throw Error('runner interrupted');
          },
          connect,
        ),
      ).rejects.toThrow('runner interrupted');
      expect(disposed).toBe(1);
      expect(observed).toEqual([
        'GET https://control.invalid/v1/schedules/status',
        'POST https://control.invalid/v1/schedules/pause',
      ]);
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
      const registryPath = join(directory, 'operator.secret');
      writeFileSync(
        registryPath,
        JSON.stringify({
          RELEASE_CREDENTIALS: JSON.stringify({ [hash(crypto.randomUUID())]: 'release-operator' }),
        }),
      );
      for (const [kind, name, staged] of [
        ['api', 'index.js', false],
        ['web', 'worker.js', false],
        ['api', 'index.js', true],
        ['web', 'worker.js', true],
      ] as const) {
        const payload = join(directory, kind + (staged ? '-upload' : '') + '.multipart');
        execFileSync(
          process.execPath,
          [
            cli,
            ...(staged
              ? [
                  'versions',
                  'upload',
                  '--no-bundle',
                  '--tag',
                  crypto.randomUUID().replaceAll('-', ''),
                  ...(kind === 'api' ? ['--secrets-file', registryPath] : []),
                ]
              : ['deploy']),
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

function privateRecovery() {
  const rows = new Map<string, { version: string; value: string }>();
  let readable = true;
  const store: ReleaseStore & { bucket: string } = {
    bucket: 'fixture-recovery',
    read: async (key) => (readable ? (rows.get(key) ?? null) : null),
    write: async (key, version, value) => {
      if ((rows.get(key)?.version ?? null) !== version) return false;
      rows.set(key, { version: crypto.randomUUID(), value });
      return true;
    },
  };
  return {
    store,
    rows,
    readable: (value: boolean) => {
      readable = value;
    },
  };
}

test.each(['off', 'on'] as const)(
  'final %s delivery read follows Settings drain and survives a lost edge reply',
  (sharingMode) =>
    withRelease(async ({ qualification, evidencePath, evidence, hash, closureRead }) => {
      writeFileSync(evidencePath, JSON.stringify(evidence));
      const { api, web, assets, senderProfileId, destinationProfileId } = evidence.t071;
      const releaseId = qualification.RELEASE_ID;
      const plan: ReleaseIntent = {
        releaseId,
        target: 'production',
        operation: 'promote',
        schema: '0004',
        signingGeneration: api,
        starting: { apiVersion: 'prior', webVersion: 'earlier' },
        intended: { api, web, assets, apiVersion: 'api', webVersion: 'web', sharingMode },
      };
      const settings = {
        ...qualification,
        RELEASE_API_VERSION: 'api',
        RELEASE_WEB_VERSION: 'web',
        SESSION_SHARING_ENABLED: String(sharingMode === 'on'),
      };
      const read = () => JSON.parse(row.value);
      let row = {
        version: 'first',
        value: JSON.stringify({
          intent: plan,
          signing: { approved: api, retired: [] },
          phase: 'capture',
          capture: { pauseId: 'pause' },
          pending: null,
        }),
      };
      const permanent: ReleaseStore = {
        read: async () => row,
        write: async (_, v, value) => {
          if (row.version !== v) return false;
          row = { version: crypto.randomUUID(), value };
          return true;
        },
      };
      const owner = () =>
        new ReleaseOwner(
          {
            read: async () => ({
              version: '1',
              value: JSON.stringify({ coordinator: true, target: plan.target, releaseId }),
            }),
            write: async () => false,
          },
          permanent,
          plan,
          servingDescriptions(
            { ...qualification, API_WORKER_NAME: plan.target },
            {
              readClosure: async () => ({ ...closureRead, pauseId: 'pause' }),
              first: async () => ({ description_overrides: '{}' }),
            },
          ),
        );
      const noop = async () => {};
      await owner().perform('deploy-api', noop);
      await owner().perform('deploy-web', noop);
      await owner().perform('resume', noop, { pauseId: 'pause' });
      const common = { releaseId, ...plan.intended, webBlocked: true, apiBlocked: true };
      const probe = {
        ...common,
        target: plan.target,
        signingGeneration: api,
        pauseId: 'pause',
        checkedAt: new Date().toISOString(),
        ownerActivity: true,
        issued: 0,
        sent: 0,
        ...(sharingMode === 'on'
          ? { shared: true, view: 'verification_required', revoked: 'not_available' }
          : { owner: 'session_sharing_off', clients: Array(4).fill('not_available') }),
      };
      let draining = true,
        opens = 0,
        observations = 0;
      const control = async (route: string, attempt: object) => {
        const state = read();
        expect(attempt).toEqual({ releaseId, openingId: state.opening.openingId });
        if (route.endsWith('/release')) {
          expect(state.opening.state).toBe('confirmed');
          state.opening.state = 'released';
        } else {
          if (draining) return Response.json(attempt, { status: 202 });
          state.opening.state = 'held';
        }
        await permanent.write('', row.version, JSON.stringify(state));
        return Response.json(attempt);
      };
      const current = {
        ...common,
        apiOrigin: settings.API_ORIGIN,
        webOrigin: settings.WEB_ORIGIN,
        senderProfileId,
        destinationProfileId,
        deliveryDigest: evidence.t073.deliveryDigest,
      };
      verifyDeployedDelivery(settings, current);
      current.destinationProfileId = hash('saved after first read');
      const recovery = privateRecovery();
      let mapped = false;
      const run = () =>
        openV1(owner(), settings, probe, {
          recovery: recovery.store,
          control,
          verifyBlock: async () => {
            if (!mapped) throw Error('Tester still serves the application hosts');
          },
          observe: async () => {
            observations++;
            expect(read().opening.state).toBe('held');
            return current;
          },
          open: async () => {
            opens++;
            throw Error('lost edge reply');
          },
        });
      await expect(run()).rejects.toThrow(/draining/);
      expect(observations).toBe(0);
      draining = false;
      await expect(run()).rejects.toThrow(/delivery settings/);
      expect(opens).toBe(0);
      const attempt = await owner().beginOpening();
      settings.RELEASE_DESTINATION_PROFILE = current.destinationProfileId;
      evidence.t071.destinationProfileId = current.destinationProfileId;
      evidence.t071.runId = 'new-recipient';
      writeFileSync(evidencePath, JSON.stringify(evidence));
      await expect(run()).rejects.toThrow(/tester still/i);
      expect(opens).toBe(0);
      expect(read().pending).toBeNull();
      expect(recovery.rows.size).toBe(0);
      mapped = true;
      if (sharingMode === 'on') {
        current.deliveryDigest = hash('other-api');
        await expect(run()).rejects.toThrow(/delivery settings/);
        current.deliveryDigest = evidence.t073.deliveryDigest;
        expect(recovery.rows.size).toBe(0);
        recovery.store.bucket = 'other-recovery';
        await expect(run()).rejects.toThrow(/recovery bucket/);
        expect(recovery.rows.size).toBe(0);
        recovery.store.bucket = 'fixture-recovery';
        recovery.readable(false);
        await expect(run()).rejects.toThrow(/verification.*read/i);
        expect(opens).toBe(0);
        expect(read().opening.state).toBe('held');
        recovery.readable(true);
      }
      await expect(run()).rejects.toThrow('lost edge reply');
      if (sharingMode === 'on') {
        const t = evidence.t073;
        const key = 'verification-delivery/' + t.deliveryDigest + '/' + t.senderProfileId + '.json';
        expect(recovery.rows.size).toBe(1);
        expect(JSON.parse(recovery.rows.get(key)!.value)).toEqual({
          status: 'passed',
          runId: t.runId,
          deliveryDigest: t.deliveryDigest,
          senderProfileId: t.senderProfileId,
          started: t.started,
          summaryCount: t.summaryCount,
          receivedWithinFiveMinutes: t.receivedWithinFiveMinutes,
        });
      } else expect(recovery.rows.size).toBe(0);
      expect(read()).toMatchObject({
        delivery: {
          inquiryRunId: 'new-recipient',
          destinationProfileId: current.destinationProfileId,
          ...(sharingMode === 'on' && { verificationRunId: 'verification-run' }),
        },
        pending: { action: 'open' },
        opening: { state: 'held' },
      });
      const external = { api: true, web: true, apiVersion: 'api', webVersion: 'web' };
      await expect(releaseSettings(owner(), attempt, control, external)).rejects.toThrow();
      await expect(run()).rejects.toThrow();
      expect(opens).toBe(1);
      await owner().reconcile('open', async () => true);
      await expect(
        releaseSettings(owner(), attempt, control, { ...external, web: false }),
      ).rejects.toThrow();
      await expect(owner().finish(external)).rejects.toThrow();
      await releaseSettings(owner(), attempt, control, external);
      await owner().finish(external);
      expect(read().phase).toBe('finished');
    }),
);

test.each([
  'activation',
  'late recipient',
  'enabled update',
  'late sender',
  'failed probe',
] as const)('V1 production transition and recovery with %s', (scenario) =>
  withRelease(async (f) => {
    const { qualification, evidence, evidencePath, hash, archive } = f;
    const { api, web, assets } = evidence.t071;
    const releaseId = qualification.RELEASE_ID,
      target = 'api-worker';
    const activation = scenario === 'activation' || scenario === 'late recipient';
    const candidate = {
      api,
      web,
      assets,
      sharingMode: 'on' as const,
      apiVersion: 'promoted-api',
      webVersion: 'public-web',
    };
    const priorBytes = 'export default {previous:true};';
    const entry = join(archive, 'api/index.js');
    writeFileSync(entry, priorBytes);
    const previousDigest = releaseManifests(archive).api.sha256;
    writeFileSync(entry, f.files.api[1]);
    const previous = {
      ...candidate,
      api: activation ? api : previousDigest,
      apiVersion: 'prior-api',
      sharingMode: activation ? ('off' as const) : ('on' as const),
    };
    const signingGeneration = hash('approved key');
    const plan: ReleaseIntent = {
      target,
      releaseId,
      schema: '0004',
      signingGeneration,
      operation: activation ? 'activate-sharing' : 'promote',
      intended: candidate,
      starting: { apiVersion: previous.apiVersion, webVersion: previous.webVersion },
    };
    const at = '2026-12-10T00:00:00.000Z';
    let record = {
      version: 'start',
      value: JSON.stringify({
        intent: { ...plan, operation: 'promote', releaseId: 'prior', intended: previous },
        phase: 'finished',
        pending: null,
        openedAt: at,
        signing: { approved: signingGeneration, retired: [] },
        finished: { at, result: { api: true, web: true, ...plan.starting } },
      }),
    };
    const store: ReleaseStore = {
      read: async () => record,
      write: async (_, version, value) => {
        if (version !== record.version) return false;
        record = { value, version: crypto.randomUUID() };
        return true;
      },
    };
    let savedFamily = '';
    let activePause = 'initial';
    const descriptions = {
      readClosure: async () => ({
        ...f.closureRead,
        pauseId: activePause,
        webBlocked: blocked,
        apiBlocked: blocked,
      }),
      first: async () => ({ description_overrides: JSON.stringify({ family: savedFamily }) }),
    };
    const owner = () =>
      new ReleaseOwner(
        {
          read: async () => ({
            version: 'v',
            value: JSON.stringify({ coordinator: true, target, releaseId: 'prior' }),
          }),
          write: async () => false,
        },
        store,
        plan,
        servingDescriptions({ ...qualification, API_WORKER_NAME: target }, descriptions),
      );
    const control = async (path: string, attempt: object) => {
      const state = JSON.parse(record.value);
      expect(attempt).toEqual({ releaseId, openingId: state.opening.openingId });
      if (path.endsWith('hold')) {
        expect(state.phase).toBe('resume');
        state.opening.state = 'held';
      } else {
        expect(state.opening.state).toBe('confirmed');
        state.opening.state = 'released';
      }
      await store.write('', record.version, JSON.stringify(state));
      return Response.json(attempt);
    };
    let blocked = false;
    const noop = async () => {};
    const settings = {
      ...qualification,
      SESSION_SHARING_ENABLED: 'true',
      RELEASE_API_VERSION: candidate.apiVersion,
      RELEASE_WEB_VERSION: candidate.webVersion,
    };
    const saveProof = () => writeFileSync(evidencePath, JSON.stringify(evidence));
    saveProof();
    qualifyCandidate(settings);
    await owner().claim(false);
    const capture = async (pauseId: string) => {
      await owner().perform('block', async () => {
        blocked = true;
      });
      await owner().perform('capture', noop, { pauseId });
    };
    await capture('initial');
    await owner().perform('deploy-api', noop);
    if (!activation) await owner().perform('deploy-web', noop);
    async function resumeUnderClosure(pauseId: string) {
      const resume = () => owner().perform('resume', noop, { pauseId });
      activePause = pauseId;
      const before = record.value;
      savedFamily = f.home.normalize('NFD').toUpperCase();
      await expect(resume()).rejects.toThrow(/home.*family/);
      expect(record.value).toBe(before);
      expect(blocked).toBe(true);
      savedFamily = '';
      activePause = 'another-closure';
      await expect(resume()).rejects.toThrow(/description/i);
      expect(record.value).toBe(before);
      activePause = pauseId;
      const asset = join(archive, 'assets/index.html');
      const original = readFileSync(asset);
      writeFileSync(asset, f.html(f.home + ' Different build.'));
      await expect(resume()).rejects.toThrow(/archive/i);
      expect(record.value).toBe(before);
      writeFileSync(asset, original);
      await resume();
    }
    await resumeUnderClosure('initial');
    let pair: ReleaseIntent['intended'] = candidate;
    let pauseId = 'initial';
    let senderProfileId = evidence.t071.senderProfileId,
      destinationProfileId = evidence.t071.destinationProfileId;
    const observe = async () => ({
      ...pair,
      releaseId,
      apiOrigin: settings.API_ORIGIN,
      webOrigin: settings.WEB_ORIGIN,
      senderProfileId,
      destinationProfileId,
      deliveryDigest: settings.VERIFICATION_DELIVERY_DIGEST,
      apiBlocked: blocked,
      webBlocked: blocked,
    });
    verifyDeployedDelivery(settings, await observe());
    const recovery = privateRecovery();
    const open = async (clearance?: unknown) => {
      const probe = {
        ...pair,
        releaseId,
        target,
        pauseId,
        signingGeneration,
        ownerActivity: true,
        issued: 0,
        sent: 0,
        checkedAt: new Date().toISOString(),
        webBlocked: blocked,
        apiBlocked: blocked,
        ...(pair.sharingMode === 'on'
          ? {
              shared: true,
              view: 'verification_required',
              revoked:
                scenario === 'failed probe' && pair === candidate ? 'unknown' : 'not_available',
            }
          : { owner: 'session_sharing_off', clients: Array(4).fill('not_available') }),
      };
      return openV1(
        owner(),
        settings,
        probe,
        {
          recovery: recovery.store,
          control,
          observe,
          verifyBlock: async () => {
            expect(blocked).toBe(true);
          },
          open: async () => {
            blocked = false;
          },
        },
        clearance,
      );
    };
    const withdrawn = scenario === 'failed probe' ? ['full', 'card', 'thumb'] : [];
    if (scenario === 'late recipient') destinationProfileId = hash('acknowledged recipient');
    if (scenario === 'late sender') senderProfileId = hash('acknowledged sender');
    if (
      scenario === 'late sender' ||
      scenario === 'late recipient' ||
      scenario === 'failed probe'
    ) {
      await expect(open()).rejects.toThrow();
      expect(blocked).toBe(true);
      const attempt = await owner().beginOpening();
      await owner().perform('block', noop);
      await releaseSettings(owner(), attempt, control, {
        target,
        apiBlocked: blocked,
        webBlocked: blocked,
      });
      pauseId = 'new';
      await owner().perform('capture', noop, { pauseId });
      await owner().perform('rollback', noop, {
        pair: previous,
        signingGeneration,
        excludedKeys: withdrawn,
        strategy: 'code',
        sourcePauseId: pauseId,
      });
      pair = previous;
      if (!activation) writeFileSync(entry, priorBytes);
      await resumeUnderClosure(pauseId);
      settings.SESSION_SHARING_ENABLED = String(pair.sharingMode === 'on');
      settings.RELEASE_API_VERSION = pair.apiVersion;
      await expect(open()).rejects.toThrow();
      expect(blocked).toBe(true);
      settings.RELEASE_SENDER_PROFILE = senderProfileId;
      settings.RELEASE_DESTINATION_PROFILE = destinationProfileId;
      Object.assign(evidence.t071, {
        api: pair.api,
        runId: 'recovered-inquiry',
        senderProfileId,
        destinationProfileId,
      });
      evidence.t074.api = pair.api;
      if (!activation) {
        settings.VERIFICATION_DELIVERY_DIGEST = pair.api;
        Object.assign(evidence.t073, { senderProfileId });
        saveProof();
        await expect(open()).rejects.toThrow(/verification/);
        expect(blocked).toBe(true);
        Object.assign(evidence.t073, {
          runId: 'recovered-code',
          api: pair.api,
          deliveryDigest: settings.VERIFICATION_DELIVERY_DIGEST,
          delivery: settings.VERIFICATION_DELIVERY_DIGEST,
        });
      }
      saveProof();
    }
    const clearance = {
      releaseId,
      pauseId,
      method: 'purged',
      keys: withdrawn,
      allVariants: true,
      verifiedAt: new Date().toISOString(),
    };
    if (withdrawn.length) {
      await expect(open()).rejects.toThrow();
      await expect(open({ ...clearance, pauseId: 'initial' })).rejects.toThrow(/clearance/);
      expect(blocked).toBe(true);
    }
    const successful = await open(withdrawn.length ? clearance : undefined);
    expect(blocked).toBe(false);
    const result = {
      web: true,
      api: true,
      apiVersion: pair.apiVersion,
      webVersion: pair.webVersion,
    };
    await releaseSettings(owner(), successful, control, result);
    await owner().finish(result);
    const final = JSON.parse(record.value);
    if (withdrawn.length) expect(final.clearance).toEqual(clearance);
    expect(final.probe).toMatchObject({ ...pair, sent: 0, issued: 0 });
    expect(final.delivery).toMatchObject({
      inquiryRunId: evidence.t071.runId,
      senderProfileId,
      destinationProfileId,
    });
    expect(final.delivery.verificationRunId).toBe(
      pair.sharingMode === 'on' ? evidence.t073.runId : undefined,
    );
  }),
);
