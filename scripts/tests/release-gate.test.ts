import { expect, test, vi } from 'vitest';
import { boundedReleaseGate, releaseGate } from '../release-gate';
import { verifyBoundedOpening } from '../release-ingress';
import { readV1Site } from '../release-publication';
import { ReleaseOwner, type ReleaseIntent, type ReleaseStore } from '../release-owner';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { defaultDescriptions } from '../../packages/shared/src/schemas/siteContent';
import { installPredecessor } from '../release-installation';
import { installationProvider } from '../release-install-provider';

test('CI and both protected jobs use the same isolated predecessor qualification', () => {
  const quality = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const action = './.github/actions/qualify-predecessor';
  const job = quality.jobs.verify.steps.find((step: { uses?: string }) => step.uses === action);
  expect(job).toBeDefined();
  expect(job.with.fixture).toBe(true);
  const shared = parse(readFileSync(action + '/action.yml', 'utf8'));
  expect(shared.inputs.fixture.default).toBe('false');
  const [build, verify] = shared.runs.steps;
  expect(build.if).toBe("inputs.fixture == 'true'");
  expect(build.run).toContain('scripts/package-predecessor.ts');
  expect(verify.if).toBeUndefined();
  expect(verify.run).toContain('packaged-001.config.ts');
  expect(verify.run).toContain('playwright test --config playwright.predecessor.config.ts');
  expect(verify.run).not.toContain('|| true');
  expect(verify.run.indexOf('playwright test')).toBeGreaterThan(
    verify.run.indexOf('packaged-001.config.ts'),
  );
  expect(verify.run).not.toMatch(/package-predecessor|--remote|--update/);
  expect(verify.env.RELEASE_PACKAGE_SHA256).toContain('inputs.digest');
  expect(verify.env.RI_PREDECESSOR_ZIP).toContain('inputs.archive');
  expect(JSON.stringify(shared)).not.toMatch(/secrets\.|--remote|continue-on-error/);
  expect(job.if).toBeUndefined();
  expect(job['continue-on-error']).toBeUndefined();
  expect(JSON.stringify(job)).not.toMatch(/secrets\.|--remote/);
});

test('protected predecessor qualification exercises the exact downloaded ZIP before handoff', () => {
  const { steps } = parse(readFileSync('.github/actions/prepare-release/action.yml', 'utf8')).runs;
  const run = steps.find(
    (step: { uses?: string }) => step.uses === './.github/actions/qualify-predecessor',
  );
  expect(run).toBeDefined();
  expect(run.shell).toBeUndefined();
  expect(run.with.archive).toBe('.wrangler/release.zip');
  expect(run.with.digest).toBe('${{ env.RELEASE_PACKAGE_SHA256 }}');
  expect(run.with.fixture).toBeUndefined();
  expect(run.if).toBe("env.RELEASE_OPERATION == 'publish-bounded-001'");
  expect(run['continue-on-error']).toBeUndefined();
  expect(steps.indexOf(run)).toBeGreaterThan(
    steps.findIndex((s: { run?: string }) => s.run?.includes('prepare-release.ts preflight')),
  );
  expect(steps.indexOf(run)).toBeLessThan(
    steps.findIndex((s: { run?: string }) => s.run?.includes('release-install.ts')),
  );
  const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'));
  expect(workflow.on.workflow_dispatch.inputs.install.default).toBe(false);
  const child = parse(readFileSync('.github/workflows/deploy-api.yml', 'utf8'));
  const refused = child.jobs.prepare.steps.find((s: { run?: string }) => s.run?.includes('exit 1'));
  expect(refused?.if).toContain("inputs.operation != 'publish-bounded-001'");
  expect(refused?.if).toContain('inputs.sharing');
  expect(workflow.jobs.api.if).toBeUndefined();
  const install = steps.find((step: { run?: string }) => step.run?.includes('release-install.ts'));
  expect(install.if).toContain("inputs.service == 'api'");
  expect(install.if).toContain("inputs.install == 'true'");
  expect(install.if).toContain("env.RELEASE_OPERATION == 'publish-bounded-001'");
  expect(install.env.RELEASE_OPERATOR).toBe('${{ inputs.operator }}');
  expect(install.env.CLOUDFLARE_API_TOKEN).toBe('${{ inputs.install-token }}');
});

test('only the protected web child can continue a sharing-off predecessor publication', () => {
  const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'));
  expect(workflow.on.workflow_dispatch.inputs.publish.default).toBe(false);
  expect(workflow.jobs.web.with.publish).toBe('${{ inputs.publish }}');
  const web = parse(readFileSync('.github/workflows/deploy-web.yml', 'utf8'));
  const child = web.jobs.prepare.steps.at(-1);
  expect(child.with.publish).toBe('${{ inputs.publish }}');
  expect(child.with['publish-token']).toContain('inputs.publish && secrets.RELEASE_PUBLISH_TOKEN');
  const action = parse(readFileSync('.github/actions/prepare-release/action.yml', 'utf8'));
  const last = action.runs.steps.at(-1);
  expect(last.if).toContain("inputs.service == 'web'");
  expect(last.if).toContain("inputs.publish == 'true'");
  expect(last.if).toContain("env.RELEASE_OPERATION == 'publish-bounded-001'");
  expect(last.if).toContain("env.SESSION_SHARING_ENABLED == 'false'");
  expect(last.run).toContain('scripts/release-publish.ts');
  expect(last.env.CLOUDFLARE_API_TOKEN).toBe('${{ inputs.publish-token }}');
});

function checkedTasks(feature: string) {
  return readFileSync('specs/' + feature + '/tasks.md', 'utf8').replaceAll('- [ ] T', '- [X] T');
}
const predecessor = checkedTasks('001-radiant-images-website');
const candidate = checkedTasks('002-radiant-images-v1-intent');
const settings = {
  WEB_ORIGIN: 'https://photos.release-fixture.dev',
  API_ORIGIN: 'https://api.release-fixture.dev',
  PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
  TURNSTILE_SITE_KEY: 'actual-public-site-key',
};
test('production task checks keep the two feature lists and their lettered parts distinct', () => {
  const check = (oldTasks: string, newTasks: string, flag = 'false') =>
    releaseGate(oldTasks, { ...settings, SESSION_SHARING_ENABLED: flag }, newTasks);
  const offOnly = candidate
    .replace('- [X] T072 ', '- [ ] T072 ')
    .replace('- [X] T073 ', '- [ ] T073 ');
  for (const flag of ['', 'false', 'TRUE', '1', ' true '])
    expect(() => check(predecessor, offOnly, flag)).not.toThrow();
  expect(() => check(predecessor, offOnly, 'true')).toThrow(/002.*T072/);
  expect(() => check(predecessor, candidate, 'true')).not.toThrow();
  for (const id of ['T001', 'T062', 'T063a', 'T065d', 'T074', 'T076l']) {
    expect(() =>
      check(predecessor, candidate.replace('- [X] ' + id + ' ', '- [ ] ' + id + ' ')),
    ).toThrow(new RegExp('002.*' + id));
    expect(() => check(predecessor, candidate.replace('- [X] ' + id + ' ', '- omitted '))).toThrow(
      new RegExp('002.*' + id),
    );
  }
  expect(() => check(predecessor.replace('- [X] T063 ', '- [ ] T063 '), candidate)).toThrow(
    /001.*T063/,
  );
  expect(() => check(predecessor, candidate + '\n- [ ] T081 New release task')).toThrow(
    /002.*T081/,
  );
  expect(() => check(predecessor, '')).toThrow(/002/);
});
const checkSettings = (values: Record<string, string>) =>
  releaseGate(predecessor, values, candidate);
test.each([
  ['https://apps.release-fixture.dev', 'https://apps.release-fixture.dev'],
  ['https://apps.release-fixture.dev:8443', 'https://apps.release-fixture.dev'],
  ['https://apps.release-fixture.dev.', 'https://apps.release-fixture.dev'],
  ['https://radiantimagesct.com', 'https://api.release-fixture.dev'],
  ['https://web.release-fixture.dev', 'https://radiantimagesct.com.'],
])('production refuses conflicting application hostnames %s and %s', (web, api) => {
  expect(() =>
    checkSettings({
      WEB_ORIGIN: web,
      API_ORIGIN: api,
      PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
      TURNSTILE_SITE_KEY: 'fixture-approved-site-key',
    }),
  ).toThrow(/application hostnames|branding site/);
});
test('release refuses unfinished acceptance and synthetic or non-HTTPS deployment values', () => {
  const valid = {
    WEB_ORIGIN: 'https://photos.release-fixture.dev',
    API_ORIGIN: 'https://api.release-fixture.dev',
    PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
    TURNSTILE_SITE_KEY: 'actual-public-site-key',
  };
  expect(() => releaseGate('- [ ] T001 unresolved', valid, candidate)).toThrow();
  expect(() => checkSettings({ ...valid, WEB_ORIGIN: 'http://localhost:5173' })).toThrow();
  expect(() =>
    checkSettings({ ...valid, PUBLIC_CONTACT_EMAIL: 'hello@example.invalid' }),
  ).toThrow();
  expect(() =>
    checkSettings({
      ...valid,
      TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    }),
  ).toThrow();
  expect(() => checkSettings(valid)).not.toThrow();
  for (const host of [
    'photos.example.com',
    'api.example.test',
    'example.org',
    'site.local',
    '[::1]',
    '10.0.0.1',
  ])
    expect(() => checkSettings({ ...valid, WEB_ORIGIN: `https://${host}` })).toThrow();
  for (const email of ['hello@example.com', 'hello@site.test', 'hello@example.org'])
    expect(() => checkSettings({ ...valid, PUBLIC_CONTACT_EMAIL: email })).toThrow();
});

const tooling = 'd'.repeat(40);
const pair = { api: 'a'.repeat(64), web: 'b'.repeat(64), assets: 'c'.repeat(64) };
const rehearsal = { ...pair, tooling, status: 'passed' };
const rehearsals = { T076a: rehearsal, T076b: rehearsal, T076c: rehearsal, T076k: rehearsal };
const bounded = { ...settings, RELEASE_OPERATION: 'publish-bounded-001', RELEASE_TOOLING: tooling };
const old = {
  schema: '0003',
  webOrigin: settings.WEB_ORIGIN,
  apiOrigin: settings.API_ORIGIN,
  webVersion: 'first-web',
  apiVersion: 'first-api',
  api: 'e'.repeat(64),
  installation: 'original',
  sharingMode: 'off',
};
const staged = { ...old, installation: 'qualified', api: pair.api, apiVersion: 'staged-api' };
const proof = {
  ...pair,
  build: 'bounded-001',
  schema: '0003',
  sharingMode: 'off',
  migrations: [],
  archivedFeed: 'photo-free',
  boundedFeed: '/public/001/bootstrap',
  deadlineVerified: true,
  rehearsals,
  starting: old,
};
const predecessorTasks = candidate.replace('- [X] T074 ', '- [ ] T074 ');
test.each([old, staged])(
  'bounded predecessor checks all four rehearsals on $installation API before mutation',
  (target) => {
    const evidence = { ...proof, starting: target };
    const check = (
      change: object = {},
      tasks = candidate,
      state: object = target,
      env: Record<string, string> = bounded,
      legacy = predecessor,
    ) =>
      boundedReleaseGate(legacy, env, tasks, {
        digests: pair,
        observation: state,
        evidence: { ...evidence, ...change },
      });
    expect.soft(() => check({}, predecessorTasks)).not.toThrow();
    expect
      .soft(() => check({}, candidate, target, { ...bounded, SESSION_SHARING_ENABLED: 'true' }))
      .toThrow();
    expect
      .soft(() =>
        check({}, candidate, target, bounded, predecessor.replace('- [X] T063 ', '- [ ] T063 ')),
      )
      .toThrow();
    for (const name of Object.keys(rehearsals)) {
      expect
        .soft(() => check({}, candidate.replace('- [X] ' + name + ' ', '- [ ] ' + name + ' ')))
        .toThrow();
      for (const entry of [
        undefined,
        { ...rehearsal, status: 'open' },
        { ...rehearsal, api: old.api },
        { ...rehearsal, web: old.api },
        { ...rehearsal, assets: old.api },
        { ...rehearsal, tooling: 'a'.repeat(40) },
      ])
        expect.soft(() => check({ rehearsals: { ...rehearsals, [name]: entry } })).toThrow();
    }
    for (const change of [
      { build: 'v1' },
      { schema: '0004' },
      { migrations: ['0004'] },
      { sharingMode: 'on' },
      { deadlineVerified: false },
      { archivedFeed: 'portraits' },
      { boundedFeed: '/public/bootstrap' },
      { web: old.api },
      { api: old.api },
      { assets: old.api },
      { starting: undefined },
    ])
      expect.soft(() => check(change)).toThrow();
    for (const change of [
      { apiVersion: 'other' },
      { webVersion: 'other' },
      { api: pair.web },
      { schema: '0004' },
      { apiOrigin: settings.WEB_ORIGIN },
      { installation: 'unknown' },
      { sharingMode: 'on' },
    ])
      expect.soft(() => check({}, candidate, { ...target, ...change })).toThrow();
    expect(check()).toMatchObject({
      deployApi: target === old,
      firstInstall: target === old,
      deployWeb: true,
    });
  },
);
test('ordinary releases cannot use bounded evidence to bypass open feature tasks', () => {
  expect(() => releaseGate(predecessor, settings, predecessorTasks)).toThrow(/T074/);
  expect(() => releaseGate(predecessor, bounded, candidate)).toThrow();
});

function feedFixture() {
  const id = '0'.repeat(26);
  const base = {
    banner: null,
    pages: [],
    faq: [],
    config: {
      shootLocations: ['Studio'],
      referralSources: ['Web'],
      timezone: 'America/New_York',
      publicContactEmail: 'studio@example.invalid',
    },
    pricing: { revisionId: id, publishedAt: '2026-11-15T00:00:00Z', packages: [] },
    gallery: [],
  };
  const image = {
    id,
    tag: 'general',
    altText: 'Flowers',
    sortOrder: 0,
    width: 600,
    height: 400,
    urls: {
      full: `${settings.API_ORIGIN}/images/${id}/full`,
      card: `${settings.API_ORIGIN}/images/${id}/card`,
      thumb: `${settings.API_ORIGIN}/images/${id}/thumb`,
    },
  };
  return {
    releaseId: 'release-one',
    apiVersion: 'staged-api',
    webVersion: 'bounded-web',
    webOrigin: settings.WEB_ORIGIN,
    apiOrigin: settings.API_ORIGIN,
    ...pair,
    sharingMode: 'off',
    schema: '0003',
    apiPercent: 100,
    webPercent: 100,
    handoff: {
      releaseId: 'release-one',
      apiVersion: 'staged-api',
      capture: 'verified',
      owner: 'coordinator',
    },
    checkedAt: '2026-11-20T00:00:00.000Z',
    webBlocked: true,
    apiBlocked: true,
    cache: { method: 'purged', verifiedAt: '2026-11-19T23:59:00.000Z', allVariants: true },
    bounded: { ...base, gallery: [image] },
    archived: base,
    approved: [id],
  };
}
test.each([old, staged])(
  'predecessor opening checks the actual feeds, handoff, cache and runtime pair on $installation',
  (target) => {
    const snapshot = feedFixture();
    const plan = boundedReleaseGate(predecessor, bounded, candidate, {
      digests: pair,
      evidence: { ...proof, starting: target },
      observation: target,
    });
    const versions = {
      releaseId: snapshot.releaseId,
      webVersion: snapshot.webVersion,
      apiVersion: snapshot.apiVersion,
    };
    const inspect = (change: object = {}) =>
      verifyBoundedOpening(plan, versions, { ...snapshot, ...change });
    const photo = snapshot.bounded.gallery[0]!;
    for (const change of [
      { api: old.api },
      { assets: old.api },
      { webVersion: 'old-version' },
      { webPercent: 99 },
      { apiPercent: 99 },
      { sharingMode: 'on' },
      { schema: '0004' },
      { releaseId: 'stale' },
      { apiBlocked: false },
      { archived: snapshot.bounded },
      { bounded: snapshot.archived },
      { bounded: { ...snapshot.bounded, home: {} } },
      ...[
        { full: photo.urls.full.replace(photo.id, '1'.repeat(26)) },
        { card: photo.urls.thumb },
        { thumb: photo.urls.thumb.replace(settings.API_ORIGIN, settings.WEB_ORIGIN) },
      ].map((change) => ({
        bounded: {
          ...snapshot.bounded,
          gallery: [{ ...photo, urls: { ...photo.urls, ...change } }],
        },
      })),
      { approved: [] },
      { cache: null },
      { cache: { ...snapshot.cache, allVariants: false } },
      { cache: { ...snapshot.cache, verifiedAt: '2026-11-21T00:00:00.000Z' } },
      ...(target === old
        ? [{ handoff: null }, { handoff: { ...snapshot.handoff, capture: 'pending' } }]
        : []),
    ])
      expect.soft(() => inspect(change)).toThrow();
    expect.soft(inspect()).toMatchObject(versions);
    expect(inspect()).not.toHaveProperty('soleFrom');
    expect(() => verifyBoundedOpening(plan, versions, snapshot, 'external')).toThrow();
    expect(
      verifyBoundedOpening(
        plan,
        versions,
        { ...snapshot, webBlocked: false, apiBlocked: false },
        'external',
      ),
    ).toMatchObject({ ...versions, soleFrom: snapshot.checkedAt });
    expect.soft(() => inspect({ bounded: snapshot.archived, approved: [] })).not.toThrow();
  },
);

test('V1 opening checks each portrait URL in both photo feeds and the Home hero ID', async () => {
  const { apiOrigin, webOrigin, archived, bounded, approved } = feedFixture();
  const { tag: _tag, ...photo } = bounded.gallery[0]!;
  const removed = '1'.repeat(26);
  const check = (broken?: '001' | 'v1' | 'hero') => {
    const urls = { ...photo.urls, card: photo.urls.card.replace(photo.id, removed) };
    const current = {
      ...archived,
      gallery: [{ ...photo, categoryId: null, urls: broken === 'v1' ? urls : photo.urls }],
      categories: ['family', 'newborn', 'maternity'].map((serviceKey, sortOrder) => ({
        id: String(sortOrder + 1).padStart(26, '0'),
        name: serviceKey,
        serviceKey,
        sortOrder,
        showInPortfolio: true,
        offerForInquiries: true,
      })),
      home: {
        heroImageId: broken === 'hero' ? removed : photo.id,
        homeIntroMd: 'Welcome',
        serviceArea: 'Connecticut',
      },
      pageDescriptions: defaultDescriptions,
      testimonials: [],
      socialLinks: [],
    };
    return readV1Site(
      async (request) => {
        const path = new URL(request.url).pathname;
        if (path === '/')
          return new Response(
            `<link rel="canonical" href="${webOrigin}/"/><main></main>` +
              `<script id="studio-publication" type="application/json">${JSON.stringify(current)}</script>`,
            { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' } },
          );
        const legacy =
          broken === '001' ? { ...bounded, gallery: [{ ...bounded.gallery[0], urls }] } : bounded;
        const data =
          path === '/public/bootstrap'
            ? archived
            : path === '/public/001/bootstrap'
              ? legacy
              : current;
        return Response.json(data, {
          headers: { 'Cache-Control': 'public, max-age=0, s-maxage=20, must-revalidate' },
        });
      },
      apiOrigin,
      webOrigin,
      approved,
    );
  };
  await expect(check()).resolves.toBeUndefined();
  for (const change of ['001', 'v1', 'hero'] as const)
    await expect.soft(check(change)).rejects.toThrow(/publication/);
});

function releaseStore(): ReleaseStore {
  const history = new Map<string, { version: string; value: string }>();
  return {
    async read(key) {
      return history.get(key) ?? null;
    },
    async write(key, previous, value) {
      if ((history.get(key)?.version ?? null) !== previous) return false;
      history.set(key, { version: crypto.randomUUID(), value });
      return true;
    },
  };
}
const intent: ReleaseIntent = {
  target: 'studio',
  releaseId: 'one',
  operation: 'publish-bounded-001',
  schema: '0003',
  starting: { apiVersion: 'original-api', webVersion: 'legacy-web' },
  intended: { ...pair, apiVersion: 'staged-api', webVersion: 'bounded-web', sharingMode: 'off' },
};
const external = {
  api: true,
  web: true,
  apiVersion: intent.intended.apiVersion,
  webVersion: intent.intended.webVersion,
};
const alternate: ReleaseIntent = {
  ...intent,
  releaseId: 'two',
  operation: 'first-install',
  intended: {
    ...intent.intended,
    api: pair.assets,
    web: pair.api,
    apiVersion: 'second-api',
    webVersion: 'second-web',
  },
};
const change = async () => {};
test('an ordinary promotion cannot enable a fresh or verified off target before ownership changes', async () => {
  const key = 'release/studio/owner';
  const original = releaseStore(),
    permanent = releaseStore();
  const next: ReleaseIntent = {
    ...intent,
    releaseId: 'next',
    signingGeneration: pair.api,
    schema: '0004',
    operation: 'promote',
    starting: { apiVersion: external.apiVersion, webVersion: external.webVersion },
    intended: { ...intent.intended, apiVersion: 'enabled', sharingMode: 'on' },
  };
  const promote = () => new ReleaseOwner(original, permanent, next).claim(false);
  await expect(promote()).rejects.toThrow();
  await original.write(
    key,
    null,
    JSON.stringify({ coordinator: true, target: 'studio', releaseId: 'one' }),
  );
  const verified = {
    signing: { approved: pair.api, retired: [] },
    intent: { ...intent, schema: '0004', operation: 'promote' },
    phase: 'finished',
    pending: null,
    openedAt: '2026-12-01T12:00:00.000Z',
    finished: { at: '2026-12-01T12:01:00.000Z', result: external },
  };
  const seed = async (record: unknown) => {
    const previous = await permanent.read(key);
    await permanent.write(key, previous?.version ?? null, JSON.stringify(record));
    return permanent.read(key);
  };
  const corrupt = await seed({ ...verified, intent: null });
  await expect(promote()).rejects.toThrow();
  expect(await permanent.read(key)).toEqual(corrupt);
  const off = await seed(verified);
  await expect.soft(promote()).rejects.toThrow();
  expect.soft(await permanent.read(key)).toEqual(off);
  await seed(verified);
  const activate = (patch: object) =>
    new ReleaseOwner(original, permanent, {
      ...next,
      operation: 'activate-sharing',
      intended: { ...next.intended, ...patch },
    }).claim(false);
  await expect.soft(activate({ api: pair.web })).rejects.toThrow();
  await seed(verified);
  await activate({});
  await expect(promote()).rejects.toThrow();
  await seed({
    ...verified,
    intent: { ...verified.intent, intended: { ...intent.intended, sharingMode: 'on' } },
  });
  await expect.soft(activate({})).rejects.toThrow();
  await seed({
    ...verified,
    intent: { ...verified.intent, intended: { ...intent.intended, sharingMode: 'on' } },
  });
  await promote();
});
test.each([intent, alternate])(
  'interrupted $operation retains exclusive ownership through handoff and external checks',
  async (start) => {
    const initial = releaseStore(),
      permanent = releaseStore();
    const owner = () => new ReleaseOwner(initial, permanent, start);
    const rival = new ReleaseOwner(initial, permanent, {
      ...(start === intent ? alternate : intent),
      starting: { apiVersion: start.intended.apiVersion, webVersion: start.intended.webVersion },
    });
    await owner().claim(true);
    await owner().perform('block', change);
    await expect(rival.claim(true)).rejects.toThrow();
    const effects: string[] = [];
    for (const action of [
      'triggers',
      'deploy-api',
      'capture',
      'resume',
      'open',
      'block',
      'deploy-web',
    ] as const)
      await expect(
        rival.perform(action, async () => {
          effects.push(action);
        }),
      ).rejects.toThrow();
    expect(effects).toEqual([]);
    await owner().perform('triggers', change);
    await owner().perform('deploy-api', change, { ...legacy, releaseId: start.releaseId });
    await expect(owner().perform('capture', change, { pauseId: 'before' })).rejects.toThrow();
    await owner().handoff();
    await expect(rival.claim(true)).rejects.toThrow();
    await expect(rival.claim(false)).rejects.toThrow();
    await owner().perform('capture', change, { pauseId: 'before' });
    await owner().perform('deploy-web', change);
    await owner().perform('resume', change, { pauseId: 'before' });
    await owner().perform('open', change);
    await expect(rival.claim(false)).rejects.toThrow();
    await expect(owner().finish({ ...external, api: false })).rejects.toThrow();
    await expect(owner().finish({ ...external, webVersion: 'other' })).rejects.toThrow();
    await expect(rival.claim(false)).rejects.toThrow();
    await owner().finish({
      ...external,
      webVersion: start.intended.webVersion,
      apiVersion: start.intended.apiVersion,
    });
    await rival.claim(false);
    await expect(owner().perform('block', change)).rejects.toThrow();
  },
);

test('simultaneous installation and competing API deployment are fenced until reconciliation', async () => {
  const initial = releaseStore(),
    permanent = releaseStore();
  const owner = () => new ReleaseOwner(initial, permanent, intent);
  const rival = new ReleaseOwner(initial, permanent, alternate);
  const claims = await Promise.allSettled([owner().claim(true), rival.claim(true)]);
  expect(claims.map((c) => c.status)).toEqual(['fulfilled', 'rejected']);
  await owner().perform('block', change);
  await owner().perform('triggers', change);
  let deployed = 0;
  await expect(
    owner().perform(
      'deploy-api',
      async () => {
        deployed++;
        throw Error('lost response');
      },
      legacy,
    ),
  ).rejects.toThrow('lost response');
  await expect(
    owner().perform('deploy-api', async () => {
      deployed++;
    }),
  ).rejects.toThrow();
  await expect(owner().handoff()).rejects.toThrow();
  await expect(rival.reconcile('deploy-api', async () => true)).rejects.toThrow();
  const substituted = new ReleaseOwner(initial, permanent, {
    ...alternate,
    releaseId: intent.releaseId,
  });
  await expect(substituted.reconcile('deploy-api', async () => true)).rejects.toThrow();
  await expect(owner().reconcile('deploy-api', async () => false)).rejects.toThrow();
  await owner().reconcile('deploy-api', async () => true);
  for (const op of ['deploy-web', 'capture', 'resume', 'open', 'block'] as const)
    await expect(rival.perform(op, change)).rejects.toThrow();
  await owner().handoff();
  expect(deployed).toBe(1);
});
test('an interrupted installation and a bounded publication cannot replace one another', () => {
  for (const operation of ['first-install', 'publish-bounded-001']) {
    const snapshot = { ...old, owner: { releaseId: 'other', phase: 'blocked', operation } };
    expect
      .soft(() =>
        boundedReleaseGate(predecessor, { ...bounded, RELEASE_ID: 'one' }, candidate, {
          digests: pair,
          evidence: proof,
          observation: snapshot,
        }),
      )
      .toThrow();
  }
});
test('production cannot use independent API and web deployment dispatches', () => {
  for (const service of ['api', 'web']) {
    const yaml = readFileSync('.github/workflows/deploy-' + service + '.yml', 'utf8');
    expect.soft(Object.keys(parse(yaml).on)).toEqual(['workflow_call']);
    expect.soft(yaml).not.toMatch(/migrations apply/);
    expect.soft(yaml).toContain('inputs.manifest');
  }
  const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'));
  expect(workflow.concurrency).toEqual({
    group: 'radiant-production',
    'cancel-in-progress': false,
  });
  expect(workflow.jobs.api.needs).toContain('verify');
  expect(workflow.jobs.web.needs).toContain('api');
  expect(workflow.jobs.api.with).toEqual(workflow.jobs.web.with);
  expect(workflow.jobs.api.with).toHaveProperty('sharing');
  expect(workflow.jobs.api.with).toHaveProperty('manifest');
});
test('both protected jobs verify the deployed host inventory with a read-only token', () => {
  const action = parse(readFileSync('.github/actions/prepare-release/action.yml', 'utf8'));
  const step = action.runs.steps.find((s: { run?: string }) =>
    s.run?.includes('pnpm exec tsx scripts/release-ingress.ts verify'),
  );
  expect(step?.env?.CLOUDFLARE_API_TOKEN).toBe('${{ inputs.routing-token }}');
  for (const service of ['api', 'web']) {
    const child = parse(readFileSync('.github/workflows/deploy-' + service + '.yml', 'utf8'));
    expect(child.jobs.prepare.steps.at(-1).with['routing-token']).toBe(
      '${{ secrets.RELEASE_ROUTING_READ_TOKEN }}',
    );
  }
});

const legacy = {
  releaseId: 'one',
  schema: '0003',
  from: '2026-11-18T00:00:00.000Z',
  through: '2026-11-19T00:00:00.000Z',
  webBlocked: true,
  apiBlocked: true,
  manualWritesBlocked: true,
  cronsDisabled: true,
  inventoryComplete: true,
  admitted: ['owner-edit', 'daily-backup'],
  outcomes: [
    { id: 'owner-edit', result: 'committed', reference: 'audit-event' },
    { id: 'daily-backup', result: 'committed', reference: 'verified-backup' },
  ],
};
test('V1 deployment is explicit and only the last protected job receives promotion authority', () => {
  const read = (file: string) => parse(readFileSync('.github/' + file, 'utf8'));
  const workflow = read('workflows/release.yml');
  expect(workflow.on.workflow_dispatch.inputs.v1).toMatchObject({
    default: 'verify',
    options: ['verify', 'deploy', 'recover', 'repair'],
  });
  for (const service of ['api', 'web']) {
    const child = read('workflows/deploy-' + service + '.yml');
    expect(JSON.stringify(child.jobs.prepare.steps)).toContain("inputs.v1 != 'repair'");
    const args = child.jobs.prepare.steps.at(-1).with;
    expect(workflow.jobs[service].with.v1).toBe('${{ inputs.v1 }}');
    expect(args.v1).toBe('${{ inputs.v1 }}');
    if (service === 'api') {
      expect(JSON.stringify(child)).not.toMatch(/RELEASE_V1_TOKEN|RELEASE_PROBE_SESSION/);
    } else {
      for (const key of ['v1-token', 'probe-session', 'probe-client']) {
        expect(args[key]).toContain("inputs.v1 != 'verify'");
      }
    }
  }
  const steps = read('actions/prepare-release/action.yml').runs.steps;
  const run = steps.find((item: { run?: string }) => item.run?.includes('release-promote.ts'));
  expect(run.if).toContain("inputs.service == 'web'");
  expect(run.if).toContain("inputs.v1 != 'verify'");
  expect(run.if).toContain("inputs.rotation == 'none'");
  expect(run.env.CLOUDFLARE_API_TOKEN).toBe('${{ inputs.v1-token }}');
  expect(steps.indexOf(run)).toBeGreaterThan(
    steps.findIndex((item: { run?: string }) => item.run?.includes('release-ingress.ts verify')),
  );
});

test('protected V1 verification runs both downloaded Worker archives offline before rotation', () => {
  const { steps } = parse(readFileSync('.github/actions/prepare-release/action.yml', 'utf8')).runs;
  const step = steps.find((item: { run?: string }) =>
    item.run?.includes('scripts/tests/package-application.test.ts'),
  );
  expect(step).toBeDefined();
  expect(step.if).toBe("env.RELEASE_OPERATION != 'publish-bounded-001'");
  expect(step.run).toContain('.wrangler/release.zip');
  expect(step.run).toContain('.wrangler/previous.zip');
  expect(step.run).toContain('RELEASE_PACKAGE_SHA256');
  expect(step.run).toContain('rotation.previousPackage');
  expect(step.run).not.toMatch(/--remote|\|\| true/);
  expect(steps.indexOf(step)).toBeLessThan(
    steps.findIndex((s: { run?: string }) => s.run?.includes('release-rotation.ts')),
  );
});

test('only an explicit protected promotion can deploy a signing rotation or its recovery', () => {
  const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'));
  expect(workflow.on.workflow_dispatch.inputs.rotation).toMatchObject({
    default: 'none',
    options: ['none', 'deploy', 'recover'],
  });
  const web = parse(readFileSync('.github/workflows/deploy-web.yml', 'utf8'));
  const api = parse(readFileSync('.github/workflows/deploy-api.yml', 'utf8'));
  for (const [service, child] of Object.entries({ api, web })) {
    expect(workflow.jobs[service].with.rotation).toBe('${{ inputs.rotation }}');
    expect(child.jobs.prepare.steps.at(-1).with.rotation, service).toBe('${{ inputs.rotation }}');
  }
  expect(JSON.stringify(api)).not.toMatch(/RELEASE_ROTATION_TOKEN|RELEASE_SIGNING_KEY/);
  const config = web.jobs.prepare.steps.at(-1).with;
  expect(config['rotation-token']).toContain(
    "inputs.rotation != 'none' && secrets.RELEASE_ROTATION_TOKEN",
  );
  expect(config['signing-key']).toContain(
    "inputs.rotation != 'none' && secrets.RELEASE_SIGNING_KEY",
  );
  const { steps } = parse(readFileSync('.github/actions/prepare-release/action.yml', 'utf8')).runs;
  const step = steps.find((s: { run?: string }) => s.run?.includes('release-rotation.ts'));
  expect(step.if).toContain("inputs.service == 'web'");
  expect(step.if).toContain("env.RELEASE_OPERATION == 'promote'");
  expect(step.if).toContain("inputs.rotation != 'none'");
  expect(step.env.RELEASE_SIGNING_KEY).toBe('${{ inputs.signing-key }}');
  expect(step.env.CLOUDFLARE_API_TOKEN).toBe('${{ inputs.rotation-token }}');
  expect(steps.indexOf(step)).toBeGreaterThan(
    steps.findIndex((s: { run?: string }) => s.run?.includes('release-ingress.ts verify')),
  );
});

test('promotion checks both rollback versions and compares the current D1 bookmark', async () => {
  const pair = { apiVersion: crypto.randomUUID(), webVersion: crypto.randomUUID() };
  let changed = false;
  const provider = installationProvider(
    {
      CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      D1_DATABASE_ID: crypto.randomUUID(),
      CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
      API_WORKER_NAME: 'api',
      WEB_WORKER_NAME: 'web',
    },
    async (input) => {
      const path = new URL(String(input)).pathname;
      const result = path.endsWith('/time_travel/bookmark')
        ? { bookmark: 'current' }
        : {
            id: path.includes('/api/versions/')
              ? pair.apiVersion
              : changed
                ? crypto.randomUUID()
                : pair.webVersion,
          };
      return Response.json({ success: true, result });
    },
  );
  await provider.verifyAvailable(pair);
  expect(await provider.bookmark()).toBe('current');
  changed = true;
  await expect(provider.verifyAvailable(pair)).rejects.toThrow();
});

test('installation provider rejects split traffic, changed migrations and ambiguous uploads', async () => {
  const account = 'a'.repeat(32),
    database = crypto.randomUUID();
  const versions = { api: crypto.randomUUID(), web: crypto.randomUUID() };
  const tag = crypto.randomUUID().replaceAll('-', '');
  let split = false,
    duplicate = false;
  const names = ['0001_initial.sql', '0002_lifecycle.sql', '0003_restore_state.sql'];
  const calls: unknown[] = [];
  const token = crypto.randomUUID();
  const provider = installationProvider(
    {
      CLOUDFLARE_ACCOUNT_ID: account,
      CLOUDFLARE_API_TOKEN: token,
      D1_DATABASE_ID: database,
      API_WORKER_NAME: 'studio',
      WEB_WORKER_NAME: 'site',
    },
    async (input, init) => {
      const request = new Request(input, init);
      expect(request.redirect).toBe('manual');
      expect(request.headers.get('authorization')).toBe('Bearer ' + token);
      const url = new URL(request.url);
      const path = url.pathname.split('/accounts/' + account + '/')[1];
      const ok = (result: unknown) => Response.json({ success: true, result });
      if (path === 'd1/database/' + database + '/query') {
        expect(await request.json()).toEqual({ sql: 'SELECT name FROM d1_migrations ORDER BY id' });
        return ok([{ success: true, results: names.map((name) => ({ name })) }]);
      }
      if (request.method !== 'GET') {
        calls.push([path, request.method, await request.json()]);
        return ok({});
      }
      if (path === 'workers/scripts/studio/schedules')
        return ok({ schedules: [{ cron: '0 3 * * *' }] });
      if (path === 'workers/scripts/studio/versions') {
        const row = { id: versions.api, annotations: { 'workers/tag': tag } };
        return ok({ items: duplicate ? [row, row] : [row] });
      }
      const version_id =
        path === 'workers/scripts/studio/deployments' ? versions.api : versions.web;
      return ok({
        deployments: [
          {
            created_on: new Date().toISOString(),
            versions: [{ version_id, percentage: split ? 75 : 100 }],
          },
        ],
      });
    },
  );
  expect(await provider.inspect()).toEqual({
    apiVersion: versions.api,
    webVersion: versions.web,
    schema: '0003',
    crons: ['0 3 * * *'],
  });
  split = true;
  await expect(provider.inspect()).rejects.toThrow();
  split = false;
  names.push('0004_radiant_v1.sql');
  await expect(provider.inspect()).rejects.toThrow();
  await expect(provider.inspect('0004')).resolves.toMatchObject({ schema: '0004' });
  names.push('0005_unexpected.sql');
  await expect(provider.inspect('0004')).rejects.toThrow();
  expect(await provider.lookup('api', tag)).toBe(versions.api);
  duplicate = true;
  await expect(provider.lookup('api', tag)).rejects.toThrow();
  expect(calls).toEqual([]);
  await provider.schedules([]);
  await provider.deploy(versions.api);
  await provider.deployWeb(versions.web);
  expect(calls).toEqual([
    ['workers/scripts/studio/schedules', 'PUT', []],
    [
      'workers/scripts/studio/deployments',
      'POST',
      { strategy: 'percentage', versions: [{ version_id: versions.api, percentage: 100 }] },
    ],
    [
      'workers/scripts/site/deployments',
      'POST',
      { strategy: 'percentage', versions: [{ version_id: versions.web, percentage: 100 }] },
    ],
  ]);
});

test('protected installation fences each provider call and recovers the staged version before capture', async () => {
  const store = releaseStore(),
    permanent = releaseStore();
  const effects: string[] = [];
  let closed = false,
    ready = false,
    restored = false;
  const crons = ['*/5 * * * *', '0 3 * * *'];
  const live = { ...intent.starting, schema: '0003', crons };
  const versions = { apiVersion: crypto.randomUUID(), webVersion: crypto.randomUUID() };
  const request = {
    releaseId: 'one',
    target: 'studio',
    starting: intent.starting,
    pair,
    package: 'a'.repeat(64),
    tooling,
    bindings: 'b'.repeat(64),
    boundary: legacy.from,
  };
  const closure = { releaseId: 'one', pauseId: 'pause' };
  const ports = {
    inspect: async () => ({ ...live }),
    verifyBlock: async () => {
      if (!closed) throw Error('open');
    },
    block: async () => {
      closed = true;
      effects.push('block');
      throw Error('lost block');
    },
    schedules: async (next: string[]) => {
      expect(closed).toBe(true);
      live.crons = next;
      effects.push(next.length ? 'restore' : 'disable');
      restored = next.length > 0;
    },
    legacy: async () => (ready ? { ...legacy, through: new Date().toISOString() } : null),
    upload: async (service: 'api' | 'web', tag: string) => {
      expect((await store.read('release/studio/owner'))?.value).toContain('one');
      expect(tag.length).toBeGreaterThan(16);
      effects.push('upload-' + service);
      return service === 'api' ? versions.apiVersion : versions.webVersion;
    },
    lookup: async () => {
      throw Error('unexpected upload replay');
    },
    deploy: async (version: string) => {
      expect(closed && ready && live.crons.length === 0).toBe(true);
      effects.push('deploy');
      live.apiVersion = version;
      throw Error('lost reply');
    },
    handoff: async (plan: ReleaseIntent) => {
      expect(plan.intended).toEqual({ ...intent.intended, ...versions });
      expect(live.apiVersion).toBe(versions.apiVersion);
      effects.push('transfer');
      await new ReleaseOwner(store, permanent, plan).handoff();
      return closure;
    },
    capture: async (plan: ReleaseIntent, pauseId: string) => {
      expect(restored && closed).toBe(true);
      expect(pauseId).toBe(closure.pauseId);
      expect(plan.intended.webVersion).toBe(versions.webVersion);
      effects.push('capture');
    },
  };
  const start = (change = {}) => installPredecessor({ ...request, ...change }, store, ports);
  await expect(start()).rejects.toThrow(/lost block/);
  const originalClaim = JSON.parse((await store.read('release/studio/owner'))!.value);
  expect.soft(originalClaim).toMatchObject({
    intent: { schema: '0003', intended: versions },
    schedules: crons,
    pending: { action: 'block' },
  });
  const before = [...effects];
  for (const mismatch of [
    { releaseId: 'two' },
    { tooling: 'c'.repeat(40) },
    { bindings: 'd'.repeat(64) },
  ])
    await expect(start(mismatch)).rejects.toThrow();
  expect(effects).toEqual(before);
  await expect(start()).rejects.toThrow(/legacy/i);
  expect(live.crons).toEqual([]);
  ready = true;
  await expect(start()).rejects.toThrow(/lost reply/);
  expect(live.apiVersion).toBe(versions.apiVersion);
  live.schema = '0004';
  await expect(start()).rejects.toThrow();
  expect(effects).not.toContain('transfer');
  live.schema = '0003';
  await start();
  expect(effects).toEqual([
    'upload-api',
    'upload-web',
    'block',
    'disable',
    'deploy',
    'transfer',
    'restore',
    'capture',
  ]);
  await expect(start({ releaseId: 'two' })).rejects.toThrow();
  await start();
  expect(effects.slice(-2)).toEqual(['transfer', 'capture']);
  expect(effects.filter((e) => e === 'deploy')).toHaveLength(1);
  expect(JSON.parse((await permanent.read('release/studio/owner'))!.value)).toMatchObject({
    schedules: crons,
    disabledAt: expect.any(String),
  });
  // A substituted upload receipt cannot redirect the transferred release.
  const receipt = 'release/studio/installations/one';
  const { installedPair } = await import('../release-installation');
  expect(await installedPair(request, store)).toEqual(
    expect.objectContaining({ intended: expect.objectContaining(versions) }),
  );
  for (const change of [
    { releaseId: 'different' },
    { bindings: '1'.repeat(64) },
    { tooling: '2'.repeat(40) },
    { package: '9'.repeat(64) },
  ])
    await expect(installedPair({ ...request, ...change }, store)).rejects.toThrow();
  const prior = (await store.read(receipt))!;
  const changed = JSON.parse(prior.value);
  changed.plan.intended.api = 'e'.repeat(64);
  await store.write(receipt, prior.version, JSON.stringify(changed));
  const finished = [...effects];
  await expect(start()).rejects.toThrow(/installation receipt/i);
  expect(effects).toEqual(finished);
});

test('qualified publication uploads only a reserved web version and recovers its provider tag', async () => {
  const { allocateWeb } = await import('../release-publish');
  const webVersion = crypto.randomUUID(),
    apiVersion = crypto.randomUUID(),
    tag = crypto.randomUUID().replaceAll('-', '');
  const request = {
    releaseId: 'web-only',
    target: 'studio',
    pair,
    bindings: pair.assets,
    tooling,
    package: pair.api,
    starting: { apiVersion, webVersion: crypto.randomUUID() },
  };
  let upload = true,
    lookups = 0,
    uploads = 0,
    bound = false;
  const ports = {
    control: async (route: string, body?: object) => {
      expect(route).toBe('release/predecessor');
      expect(body).toHaveProperty('observedWebVersion', request.starting.webVersion);
      expect(body).toMatchObject({
        releaseId: request.releaseId,
        plan: {
          starting: request.starting,
          intended: { ...request.starting, ...pair, sharingMode: 'off' },
        },
      });
      if (body && 'action' in body && body.action === 'bind') {
        expect(body).toMatchObject({ tag, webVersion });
        bound = true;
      }
      const reply = Response.json({
        releaseId: request.releaseId,
        tag,
        upload,
        ...(bound && { webVersion }),
      });
      upload = false;
      return reply;
    },
    upload: async (t: string) => {
      expect(t).toBe(tag);
      uploads++;
      throw Error('interrupted');
    },
    lookup: async (t: string) => {
      expect(t).toBe(tag);
      lookups++;
      return webVersion;
    },
    inspect: async () => ({
      ...request.starting,
      schema: '0003',
      crons: ['*/5 * * * *', '0 3 * * *'],
    }),
  };
  await expect(allocateWeb(request, ports)).rejects.toThrow('interrupted');
  expect(await allocateWeb(request, ports)).toMatchObject({
    intended: { ...pair, apiVersion, webVersion },
  });
  expect(await allocateWeb(request, ports)).toMatchObject({ intended: { webVersion } });
  expect({ uploads, lookups }).toEqual({ uploads: 1, lookups: 1 });
  await expect(
    allocateWeb(request, {
      ...ports,
      control: async () => Response.json({ releaseId: 'other', tag, upload: true }),
    }),
  ).rejects.toThrow();
  expect(uploads).toBe(1);
});

test('an admitted 001 owner save and daily backup must both settle before staging or capture', async () => {
  const owner = new ReleaseOwner(releaseStore(), releaseStore(), intent);
  await owner.claim(true);
  await owner.perform('block', change);
  await owner.perform('triggers', change);
  const effects: string[] = [];
  for (const edit of [
    { outcomes: [] },
    { outcomes: legacy.outcomes.slice(1) },
    { outcomes: legacy.outcomes.slice(0, 1) },
    { inventoryComplete: false },
    { cronsDisabled: false },
    { manualWritesBlocked: false },
    { apiBlocked: false },
    { from: null },
    { releaseId: 'two' },
    { outcomes: [legacy.outcomes[0], legacy.outcomes[0]] },
  ]) {
    await expect
      .soft(
        owner.perform(
          'deploy-api',
          async () => {
            effects.push('staged');
          },
          { ...legacy, ...edit },
        ),
      )
      .rejects.toThrow();
    await expect
      .soft(
        owner.perform('capture', async () => {
          effects.push('backup', 'bookmark');
        }),
      )
      .rejects.toThrow();
  }
  expect(effects).toEqual([]);
  await owner.perform('deploy-api', change, legacy);
  await owner.handoff();
  await owner.perform('capture', change, { pauseId: 'before' });
});

test('lost resume acknowledgement retains the original closure and forces fresh capture on rollback', async () => {
  const initial = releaseStore(),
    permanent = releaseStore();
  const owner = () => new ReleaseOwner(initial, permanent, intent);
  await owner().claim(true);
  await owner().perform('block', change);
  await owner().perform('triggers', change);
  await owner().perform('deploy-api', change, legacy);
  await owner().handoff();
  await owner().perform('capture', change, { pauseId: 'before' });
  await owner().perform('deploy-web', change);
  await expect(
    owner().perform(
      'resume',
      async () => {
        throw Error('lost');
      },
      { pauseId: 'before' },
    ),
  ).rejects.toThrow('lost');
  const durable = JSON.parse((await permanent.read('release/studio/owner'))!.value);
  expect.soft(durable.writeResume).toEqual({ releaseId: intent.releaseId, pauseId: 'before' });
  await owner().reconcile('resume', async () => true);
  await owner().perform('block', change);
  await expect(owner().perform('rollback', change)).rejects.toThrow();
});

test('restarted recovery retains ownership if the opening lacks current cache evidence', async () => {
  const initial = releaseStore();
  const permanent = releaseStore();
  const key = 'release/studio/owner';
  const owner = () => new ReleaseOwner(initial, permanent, intent);
  const next = new ReleaseOwner(initial, permanent, {
    ...alternate,
    starting: { apiVersion: external.apiVersion, webVersion: external.webVersion },
  });
  const pause = { releaseId: intent.releaseId, pauseId: 'restore' };
  const keys = ['full', 'card', 'thumb'];
  const legacyProof = { ...pause, method: 'purged', keys };
  const proof = { ...legacyProof, allVariants: true, verifiedAt: '2026-12-01T11:59:59.000Z' };
  await initial.write(
    key,
    null,
    JSON.stringify({ coordinator: true, target: 'studio', releaseId: 'one' }),
  );
  const opening = {
    intent,
    phase: 'open',
    pending: null,
    recovery: { pair: intent.intended, excludedKeys: keys },
    writeResume: pause,
    blockedAt: '2026-12-01T11:59:00.000Z',
    openedAt: '2026-12-01T12:00:00.000Z',
  };
  for (const clearance of [
    undefined,
    legacyProof,
    { ...proof, pauseId: 'older' },
    { ...proof, keys: keys.slice(1) },
    { ...proof, verifiedAt: '2026-12-01T12:00:00.001Z' },
    {
      ...proof,
      method: 'expired',
      lastPossibleFillAt: proof.verifiedAt,
      maximumLifetimeMs: 20_000,
    },
  ]) {
    const previous = await permanent.read(key);
    await permanent.write(
      key,
      previous?.version ?? null,
      JSON.stringify({ ...opening, clearance }),
    );
    const before = await permanent.read(key);
    await expect(owner().finish(external)).rejects.toThrow(/clearance/);
    await expect(next.claim(false)).rejects.toThrow();
    expect(await permanent.read(key)).toEqual(before);
  }
  // The original owner can still re-block and repeat recovery under a fresh pause.
  await owner().perform('block', change);
  await owner().perform('capture', change, { pauseId: 'fresh' });
  await owner().perform('rollback', change, opening.recovery);
  await owner().perform('resume', change, { pauseId: 'fresh' });
  await owner().perform('open', change, {
    ...proof,
    pauseId: 'fresh',
    verifiedAt: new Date().toISOString(),
  });
  await owner().finish(external);
  await next.claim(false);
});

test.each(['purged', 'expired'])(
  'restored target keeps both hosts blocked until every excluded derivative is %s',
  async (method) => {
    const original = releaseStore(),
      permanent = releaseStore();
    const owner = () => new ReleaseOwner(original, permanent, intent);
    const rollback = { ...intent.intended, apiVersion: 'restored-api', webVersion: 'restored-web' };
    await owner().claim(true);
    await owner().perform('block', change);
    await owner().perform('triggers', change);
    await owner().perform('deploy-api', change, legacy);
    await owner().handoff();
    await owner().perform('capture', change, { pauseId: 'first' });
    await owner().perform('deploy-web', change);
    await owner().perform('resume', change, { pauseId: 'first' });
    await owner().perform('open', change);
    await expect(owner().finish({ ...external, api: false })).rejects.toThrow();
    await owner().perform('block', change);
    await owner().perform('capture', change, { pauseId: 'new' });
    await expect(
      owner().perform('rollback', change, {
        pair: { ...rollback, api: old.api },
        excludedKeys: [],
      }),
    ).rejects.toThrow();
    await owner().perform('rollback', change, {
      pair: rollback,
      excludedKeys: ['full', 'card', 'thumb'],
    });
    await owner().perform('resume', change, { pauseId: 'new' });
    const effects: string[] = [];
    const keys = ['full', 'card', 'thumb'];
    const open = (proof: object) =>
      owner().perform(
        'open',
        async () => {
          effects.push('open');
        },
        { releaseId: 'one', pauseId: 'new', method, keys, ...proof },
      );
    const lastPossibleFillAt = new Date().toISOString();
    const lifetime = 25_000; // Includes a five-second stale-serving window.
    const verifiedAt = new Date(Date.parse(lastPossibleFillAt) + lifetime).toISOString();
    const proof = {
      allVariants: true,
      verifiedAt,
      ...(method === 'expired' && { lastPossibleFillAt, maximumLifetimeMs: lifetime }),
    };
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(verifiedAt) });
    try {
      for (const invalid of [
        {},
        { ...proof, method: 'unknown' },
        { ...proof, keys: keys.slice(1) },
        { ...proof, allVariants: false },
        { ...proof, pauseId: 'first' },
        { ...proof, verifiedAt: '2000-01-01T00:00:00.000Z' },
        { ...proof, verifiedAt: new Date(Date.now() + 1).toISOString() },
        ...(method === 'expired'
          ? [
              { ...proof, maximumLifetimeMs: undefined },
              { ...proof, lastPossibleFillAt: undefined },
              { ...proof, verifiedAt: new Date(Date.now() - 1).toISOString() },
            ]
          : []),
      ]) {
        await expect(open(invalid)).rejects.toThrow();
        expect(effects).toEqual([]);
      }
      await open(proof);
      expect(effects).toEqual(['open']);
      const stored = JSON.parse((await permanent.read('release/studio/owner'))!.value);
      expect(stored.clearance).toEqual({
        releaseId: 'one',
        pauseId: 'new',
        method,
        keys,
        ...proof,
      });
    } finally {
      vi.useRealTimers();
    }
    await expect(owner().finish(external)).rejects.toThrow();
    await owner().finish({
      ...external,
      apiVersion: rollback.apiVersion,
      webVersion: rollback.webVersion,
    });
  },
);

const v1: ReleaseIntent = {
  ...intent,
  signingGeneration: pair.api,
  releaseId: 'v1',
  operation: 'promote',
  schema: '0004',
  intended: { ...intent.intended, apiVersion: 'v1-api', webVersion: 'v1-web' },
};
async function releaseAtCapture(plan = v1) {
  const initial = releaseStore(),
    permanent = releaseStore();
  const key = 'release/studio/owner';
  await initial.write(
    key,
    null,
    JSON.stringify({ coordinator: true, target: plan.target, releaseId: plan.releaseId }),
  );
  await permanent.write(
    key,
    null,
    JSON.stringify({
      intent: plan,
      signing: { approved: pair.api, retired: [] },
      phase: 'capture',
      pending: null,
      capture: { pauseId: 'drained' },
    }),
  );
  const owner = () =>
    new ReleaseOwner(initial, permanent, plan, async () => ({
      defaults: defaultDescriptions,
      overrides: {},
    }));
  const state = async () => JSON.parse((await permanent.read(key))!.value);
  return { owner, state, permanent, key, initial };
}
test('the first migration needs the same drained pause, verified R2 copy and native bookmark', async () => {
  const { owner, state, permanent, key } = await releaseAtCapture();
  const runId = '01K00000000000000000000001';
  const closure = { releaseId: 'v1', pauseId: 'drained' };
  const point = {
    ...closure,
    runId,
    backup: 'backups/' + runId + '.json',
    generation: 2,
    checksum: pair.api,
    bookmark: 'bookmark',
  };
  const seed = {
    ...(await state()),
    initialCutover: true,
    legacyInquiry: { pauseId: 'drained', expiresAt: null },
    capture: point,
  };
  const write = async (fields: object) => {
    const row = (await permanent.read(key))!;
    await permanent.write(key, row.version, JSON.stringify({ ...seed, ...fields }));
  };
  await write({});
  const effects: string[] = [];
  const deploy = async () => {
    effects.push('deploy');
  };
  await expect.soft(owner().perform('deploy-api', deploy)).rejects.toThrow(/migration/i);
  expect.soft(effects).toEqual([]);
  await write({});
  const status = {
    pauseId: 'drained',
    state: 'paused',
    queued: 0,
    active: 0,
    scheduledRuns: [],
    writes: { state: 'closed', active: 0, outstanding: [] },
    captureState: 'finished',
  };
  let live = { ...status },
    mark = 'bookmark',
    schema = '0003',
    verified = true,
    blocked = true;
  const run = () =>
    owner().migrate({
      control: async (route: string, body?: object) => {
        if (route === 'schedules/status') return Response.json(live);
        expect(route).toBe('release/captured');
        expect(body).toEqual({ ...closure, plan: v1 });
        return verified ? Response.json(closure) : new Response(null, { status: 503 });
      },
      inspect: async () => ({
        ...v1.starting,
        ...closure,
        target: v1.target,
        schema,
        bookmark: mark,
        webBlocked: blocked,
        apiBlocked: true,
      }),
      apply: async () => {
        effects.push('0004');
        schema = '0004';
        throw Error('lost reply');
      },
    });
  for (const capture of [
    { ...point, checksum: undefined },
    { ...point, runId: '01K00000000000000000000002' },
    { ...point, pauseId: 'another' },
  ]) {
    await write({ capture });
    await expect(run()).rejects.toThrow();
  }
  await write({});
  live = { ...status, queued: 1 };
  await expect(run()).rejects.toThrow();
  live = status;
  mark = 'new';
  await expect(run()).rejects.toThrow();
  mark = 'bookmark';
  blocked = false;
  await expect(run()).rejects.toThrow();
  blocked = true;
  verified = false;
  await expect(run()).rejects.toThrow();
  verified = true;
  expect(effects).toEqual([]);
  await expect(run()).rejects.toThrow(/lost reply/);
  await expect(owner().perform('deploy-api', deploy)).rejects.toThrow();
  await run();
  await owner().perform('deploy-api', deploy);
  expect(effects).toEqual(['0004', 'deploy']);
});

test('V1 never records write admission without a verified publication', async () => {
  const { owner, initial, permanent, state } = await releaseAtCapture();
  await owner().perform('deploy-api', change);
  await owner().perform('deploy-web', change);
  const before = await state();
  for (const reader of [
    undefined,
    async () => ({ defaults: { home: defaultDescriptions.home }, overrides: {} }),
  ]) {
    await expect(
      new ReleaseOwner(initial, permanent, v1, reader).perform('resume', change, {
        pauseId: 'drained',
      }),
    ).rejects.toThrow(/description/i);
    expect(await state()).toEqual(before);
  }
});
const productionProbe = (plan = v1) => ({
  signingGeneration: plan.signingGeneration,
  releaseId: plan.releaseId,
  target: plan.target,
  pauseId: 'drained',
  ...plan.intended,
  checkedAt: new Date().toISOString(),
  ownerActivity: true,
  webBlocked: true,
  apiBlocked: true,
  issued: 0,
  sent: 0,
  ...(plan.intended.sharingMode === 'off'
    ? {
        owner: 'session_sharing_off',
        clients: ['not_available', 'not_available', 'not_available', 'not_available'],
      }
    : { shared: true, view: 'verification_required', revoked: 'not_available' }),
});
test.each(['off', 'on'] as const)(
  'V1 %s opening needs a fresh private probe on this resumed pair',
  async (sharingMode) => {
    const plan = { ...v1, intended: { ...v1.intended, sharingMode } };
    const { owner, permanent, key } = await releaseAtCapture(plan);
    await owner().perform('deploy-api', change);
    await owner().perform('deploy-web', change);
    await owner().perform('resume', change, { pauseId: 'drained' });
    let opened = 0;
    const { openingId } = await owner().beginOpening();
    const row = (await permanent.read(key))!;
    const claim = JSON.parse(row.value);
    claim.opening.state = 'held';
    await permanent.write(key, row.version, JSON.stringify(claim));
    const delivery = {
      ...plan.intended,
      releaseId: plan.releaseId,
      webBlocked: true,
      apiBlocked: true,
      senderProfileId: pair.api,
      destinationProfileId: pair.assets,
      inquiryRunId: 'inquiry',
      ...(sharingMode === 'on' && {
        verificationRunId: 'verification',
        deliveryDigest: plan.intended.api,
      }),
    };
    const open = (probe?: unknown) =>
      owner().perform(
        'open',
        async () => {
          opened++;
        },
        { probe, openingId, delivery },
      );
    const good = productionProbe(plan);
    if (sharingMode === 'on') {
      await expect(
        owner().perform('open', change, {
          probe: good,
          openingId,
          delivery: { ...delivery, deliveryDigest: pair.web },
        }),
      ).rejects.toThrow(/delivery/);
    }
    for (const patch of [
      { target: 'private-candidate' },
      { releaseId: 'stale' },
      { pauseId: 'prior' },
      { apiVersion: 'other' },
      { webVersion: 'old' },
      { assets: pair.api },
      { checkedAt: '2026-01-01T00:00:00.000Z' },
      { checkedAt: '2099-01-01T00:00:00.000Z' },
      { ownerActivity: false },
      { apiBlocked: false },
      { webBlocked: false },
      { sent: 1 },
      { issued: 1 },
      ...(sharingMode === 'off'
        ? [{ owner: 'unauthorized' }, { clients: ['not_available'] }]
        : [{ shared: false }, { view: 'verified' }, { revoked: 'available' }]),
    ])
      await expect(open({ ...good, ...patch })).rejects.toThrow();
    await expect(open()).rejects.toThrow();
    expect(opened).toBe(0);
    await open(good);
    expect(opened).toBe(1);
  },
);

test('a late Settings save invalidates the earlier inquiry match before V1 opening', async () => {
  const { owner } = await releaseAtCapture();
  await owner().perform('deploy-api', change);
  await owner().perform('deploy-web', change);
  await owner().perform('resume', change, { pauseId: 'drained' });
  const earlier = {
    ...v1.intended,
    releaseId: v1.releaseId,
    destinationProfileId: pair.api,
    senderProfileId: pair.web,
    inquiryRunId: 'previous',
  };
  const current = { ...earlier, destinationProfileId: pair.assets };
  let open = false;
  await expect(
    owner().perform(
      'open',
      async () => {
        open = true;
      },
      {
        probe: productionProbe(),
        delivery: earlier,
        current,
      },
    ),
  ).rejects.toThrow();
  expect(open).toBe(false);
});

test('an enabled rollback cannot resume a pending rotation or reopen without both signing controls', async () => {
  const previous = { ...v1.intended, sharingMode: 'on' as const };
  const plan: ReleaseIntent = {
    ...v1,
    intended: { ...previous, api: pair.web, apiVersion: 'update' },
  };
  const { owner, permanent, key, state } = await releaseAtCapture(plan);
  await owner().perform('deploy-api', change);
  await owner().perform('deploy-web', change);
  const held = await state();
  const update = async (value: object) =>
    permanent.write(key, (await permanent.read(key))!.version, JSON.stringify(value));
  const recovered = { ...previous, apiVersion: 'rebound' };
  const rotation = { approved: pair.api, retired: [pair.assets], pending: pair.assets };
  const withRotation = { ...held, signing: rotation, previous, previousGeneration: pair.assets };
  await update(withRotation);
  await expect(owner().perform('resume', change, { pauseId: 'drained' })).rejects.toThrow();
  await update({ ...withRotation, signing: { ...rotation, pending: undefined } });
  for (const patch of [
    { signingGeneration: pair.assets },
    { signingGeneration: undefined },
    { pair: previous },
    { pair: { ...recovered, api: pair.assets } },
  ]) {
    await expect(
      owner().perform('rollback', change, {
        pair: recovered,
        excludedKeys: [],
        signingGeneration: pair.api,
        ...patch,
      }),
    ).rejects.toThrow();
  }
  await owner().perform('rollback', change, {
    pair: recovered,
    excludedKeys: [],
    signingGeneration: pair.api,
  });
  await owner().perform('resume', change, { pauseId: 'drained' });
  const { openingId } = await owner().beginOpening();
  const snapshot = await state();
  snapshot.opening.state = 'held';
  await update(snapshot);
  const probe = {
    ...productionProbe({ ...plan, intended: recovered }),
    signingGeneration: pair.api,
    retired: { link: 'not_available', code: 'not_available', grant: 'not_available' },
  };
  const delivery = {
    ...recovered,
    releaseId: v1.releaseId,
    apiBlocked: true,
    webBlocked: true,
    inquiryRunId: 'inquiry',
    senderProfileId: pair.api,
    destinationProfileId: pair.assets,
    verificationRunId: 'tested',
    deliveryDigest: pair.api,
  };
  const open = (patch: object) =>
    owner().perform('open', change, { openingId, probe: { ...probe, ...patch }, delivery });
  for (const change of [
    { signingGeneration: undefined },
    { signingGeneration: pair.assets },
    { apiVersion: previous.apiVersion },
    { retired: undefined },
    { retired: { ...probe.retired, grant: 'verified' } },
    { shared: false },
    { revoked: 'available' },
    { sent: 1 },
  ])
    await expect(open(change)).rejects.toThrow();
  await open({});
  expect((await state()).probe).toMatchObject({
    signingGeneration: pair.api,
    apiVersion: recovered.apiVersion,
    retired: probe.retired,
  });
});

test('a recovered V1 pair without a known signing generation cannot be deployed', async () => {
  const { owner } = await releaseAtCapture();
  await expect(
    owner().perform('rollback', change, { pair: v1.intended, excludedKeys: [] }),
  ).rejects.toThrow();
});

test('rotation preserves prior retirements across claim and retry and rejects reuse before any effect', async () => {
  const original = releaseStore(),
    permanent = releaseStore(),
    key = 'release/studio/owner';
  await original.write(
    key,
    null,
    JSON.stringify({ coordinator: true, releaseId: 'one', target: 'studio' }),
  );
  const oldPlan = { ...v1, signingGeneration: pair.web };
  const { apiVersion, webVersion } = oldPlan.intended;
  const at = '2026-12-01T00:00:00.000Z';
  await permanent.write(
    key,
    null,
    JSON.stringify({
      intent: oldPlan,
      phase: 'finished',
      pending: null,
      openedAt: at,
      finished: { at, result: { apiVersion, webVersion, web: true, api: true } },
      signing: { approved: pair.web, retired: [pair.assets] },
    }),
  );
  const next = {
    ...v1,
    releaseId: 'rotate',
    starting: { apiVersion, webVersion },
    intended: { ...v1.intended, apiVersion: 'rebound' },
  };
  const owner = (signingGeneration = pair.api) =>
    new ReleaseOwner(original, permanent, { ...next, signingGeneration });
  await expect(owner(pair.assets).claim(false)).rejects.toThrow();
  await owner().claim(false);
  await owner().perform('block', change);
  await owner().perform('capture', change, { pauseId: 'cutover' });
  await expect(
    owner().retireSigningKey(async () => {
      throw Error('lost reply');
    }),
  ).rejects.toThrow('lost reply');
  await owner().claim(false);
  await expect(owner().perform('deploy-api', change)).rejects.toThrow();
  const row = (await permanent.read(key))!;
  const record = JSON.parse(row.value);
  expect(record.signing).toEqual({
    approved: pair.api,
    retired: [pair.assets, pair.web],
    pending: pair.web,
  });
  const success = async () =>
    Response.json({ releaseId: 'rotate', pauseId: 'cutover', remaining: 0 });
  await expect(owner().retireSigningKey(success)).rejects.toThrow();
  await owner().retireSigningKey(async (path, body) => {
    expect(path).toBe('release/retire');
    expect(body).toEqual({ releaseId: 'rotate', pauseId: 'cutover' });
    delete record.signing.pending;
    await permanent.write(key, row.version, JSON.stringify(record));
    return success();
  });
  await owner().perform('deploy-api', change);
});

test('ordinary suspension must preserve code, signing generation and web version and deploy only the API', async () => {
  const previous = { ...v1.intended, sharingMode: 'on' as const };
  const starting = { apiVersion: previous.apiVersion, webVersion: previous.webVersion };
  const initial = releaseStore(),
    permanent = releaseStore(),
    key = 'release/studio/owner';
  const at = '2026-12-01T00:00:00.000Z';
  await initial.write(
    key,
    null,
    JSON.stringify({ coordinator: true, target: 'studio', releaseId: 'enabled' }),
  );
  await permanent.write(
    key,
    null,
    JSON.stringify({
      intent: { ...v1, releaseId: 'enabled', intended: previous },
      signing: { approved: pair.api, retired: [] },
      phase: 'finished',
      openedAt: at,
      finished: { at, result: { ...starting, api: true, web: true } },
      pending: null,
    }),
  );
  const intended = { ...v1.intended, apiVersion: 'disabled' };
  const owner = (change: Partial<typeof intended> = {}, generation = pair.api) =>
    new ReleaseOwner(
      initial,
      permanent,
      { ...v1, starting, signingGeneration: generation, intended: { ...intended, ...change } },
      async () => ({ defaults: defaultDescriptions, overrides: {} }),
    );
  const before = await permanent.read(key);
  for (const other of [
    owner({ api: pair.assets }),
    owner({ web: pair.api }),
    owner({ assets: pair.web }),
    owner({ webVersion: 'another' }),
    owner({ apiVersion: previous.apiVersion }),
    owner({}, pair.web),
  ]) {
    await expect(other.claim(false)).rejects.toThrow();
    expect(await permanent.read(key)).toEqual(before);
  }
  await owner().claim(false);
  await owner().perform('block', change);
  await owner().perform('capture', change, { pauseId: 'suspend' });
  await owner().perform('deploy-api', change);
  await expect(owner().perform('deploy-web', change)).rejects.toThrow();
  await owner().perform('resume', change, { pauseId: 'suspend' });
});

test('the protected suspension reads the target before selecting the API-only change', () => {
  const steps = parse(readFileSync('.github/actions/prepare-release/action.yml', 'utf8')).runs
    .steps;
  const read = steps.find((s: { run?: string }) => s.run?.includes('target.json')).run;
  expect(read).not.toMatch(/if .*SESSION_SHARING_ENABLED.*then[\s\S]*target\.json/);
  const check = steps.find((s: { run?: string }) =>
    s.run?.includes('prepare-release.ts preflight'),
  ).run;
  expect(check).toMatch(/preflight[\s\S]+api_only[\s\S]+exit 0[\s\S]+check-\$SERVICE/);
});

test('protected activation only deploys the API flag and recovers the exact off version on failure', async () => {
  const start = v1.intended;
  const plan: ReleaseIntent = {
    ...v1,
    operation: 'activate-sharing',
    intended: { ...start, apiVersion: 'active', sharingMode: 'on' },
  };
  const { owner, permanent, key } = await releaseAtCapture(plan);
  const row = (await permanent.read(key))!;
  await permanent.write(
    key,
    row.version,
    JSON.stringify({ ...JSON.parse(row.value), previous: start, previousGeneration: pair.api }),
  );
  await owner().perform('deploy-api', change);
  await expect(owner().perform('deploy-web', change)).rejects.toThrow();
  await owner().perform('resume', change, { pauseId: 'drained' });
  await expect(
    owner().perform('open', change, { probe: { ...productionProbe(plan), revoked: 'available' } }),
  ).rejects.toThrow();
  await owner().perform('block', change);
  await owner().perform('capture', change, { pauseId: 'after' });
  const rollback = (pair: ReleaseIntent['intended']) =>
    owner().perform('rollback', change, {
      pair,
      sourcePauseId: 'after',
      strategy: 'code',
      signingGeneration: plan.signingGeneration,
      excludedKeys: [],
    });
  await expect(rollback({ ...start, apiVersion: 'unknown' })).rejects.toThrow();
  await rollback(start);
  await owner().perform('resume', change, { pauseId: 'after' });
  expect(
    parse(readFileSync('.github/workflows/release.yml', 'utf8')).on.workflow_dispatch.inputs
      .operation.options,
  ).toContain('activate-sharing');
});
