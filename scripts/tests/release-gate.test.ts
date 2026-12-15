import { expect, test } from 'vitest';
import { boundedReleaseGate, releaseGate } from '../release-gate';
import { verifyBoundedOpening } from '../release-ingress';
import { ReleaseOwner, type ReleaseIntent, type ReleaseStore } from '../release-owner';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { defaultDescriptions } from '../../packages/shared/src/schemas/siteContent';

test('quality checks run recovery on the packaged predecessor before release', () => {
  const quality = parse(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const job = quality.jobs.verify.steps.find((step: { run?: string }) =>
    step.run?.includes('scripts/cloudflare-recovery-rehearsal/packaged-001.config.ts'),
  );
  expect(job).toBeDefined();
  expect(job.run).toContain('scripts/package-predecessor.ts');
  expect(job.run).toContain('RELEASE_PACKAGE_SHA256');
  expect(job.run).toContain('RI_PREDECESSOR_ZIP');
  expect(job.if).toBeUndefined();
  expect(job['continue-on-error']).toBeUndefined();
  expect(JSON.stringify(job)).not.toMatch(/secrets\.|--remote/);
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
      full: 'https://studio.invalid/full',
      card: 'https://studio.invalid/card',
      thumb: 'https://studio.invalid/thumb',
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
    const open = (keys: string[], outcome: string) =>
      owner().perform(
        'open',
        async () => {
          effects.push('open');
        },
        { releaseId: 'one', pauseId: 'new', method: outcome, keys },
      );
    await expect.soft(open(['full', 'card', 'thumb'], 'unknown')).rejects.toThrow();
    await expect.soft(open(['full', 'card'], method)).rejects.toThrow();
    expect(effects).toEqual([]);
    await open(['full', 'card', 'thumb'], method);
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
      ...(sharingMode === 'on' && { verificationRunId: 'verification', deliveryDigest: pair.web }),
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
