import { env } from 'cloudflare:workers';
import * as application from '../src/index';
import { createExecutionContext, runInDurableObject, evictDurableObject } from 'cloudflare:test';
import { controlFixture } from './helpers/release';
import { clientSessionFixture } from './helpers/client-session';
import { sessionGeneration } from '../src/services/sessionShare';
import { createApp } from './helpers/app';
import { withWriteAdmission } from '../src/services/writeAdmission';
import { probeSharing } from '../../../scripts/release-probe';
import { installedPair, installPredecessor } from '../../../scripts/release-installation';
import { rotateDeployment } from '../../../scripts/release-rotation-runner';
import { publishPredecessor } from '../../../scripts/release-publication';
import { recoveryImages } from '../../../scripts/cloudflare-recovery-rehearsal/recovery-images';
import {
  ReleaseOwner,
  type ReleaseStore,
  type ReleaseIntent,
} from '../../../scripts/release-owner';
import { trialStore } from '../../../scripts/live-mail-trial-store';
import { beforeEach, expect, test, vi } from 'vitest';
import {
  healthSignal,
  maintain,
  scheduled,
  runScheduled,
  type StepJournal,
} from '../src/scheduled';
import { seedLocalDatabase } from '../src/db/seedData';
import { createBackup } from '../src/services/backup';
import { auditedMutation } from '../src/services/mutation';
import { captureDeployment, captureInstallation } from '../../../scripts/release-capture';
import { deleteImage } from '../src/services/images';
import { recoverySnapshot } from './helpers/recovery-copy';
import {
  bytes,
  variants,
  seedPublication,
  capturedPhoto,
  insertFixtureRow,
} from './helpers/recovery-publication';
import publication from '../../../e2e/fixtures/recovered-publication.json';

beforeEach(async () => {
  const legacy = (
    await env.DB.prepare('PRAGMA table_info(clients)').all<{ name: string }>()
  ).results.some((row) => row.name === 'shoot_type');
  await seedLocalDatabase(env.DB, true, legacy ? '001' : 'V1');
});

const event = (cron: string) => ({ cron, scheduledTime: Date.now(), noRetry() {} });
test('the production API honors the private pause before an ordinary request can reach authentication', async () => {
  const ops = await controlFixture();
  await ops.writeOwner('owner');
  await ops.call('schedules/pause', { releaseId: 'owner' });
  const result = await application.default.fetch(
    new Request('https://api.example.invalid/admin/config'),
    { ...env, RELEASE_TARGET: 'studio' },
    createExecutionContext(),
  );
  expect.soft(result.status).toBe(503);
  expect.soft(await result.json()).toMatchObject({ error: { code: 'maintenance' } });
  expect.soft(application).toHaveProperty('ReleaseOperations');
});

test.each(
  (['backup', 'bookmark'] as const).flatMap((strategy) =>
    ['current', 'empty', 'missing'].map((permissions) => ({ strategy, permissions })),
  ),
)(
  'private pause capture and rollback use only this release point ($strategy, $permissions permissions)',
  async ({ strategy, permissions }) => {
    const legacy = await seedPublication(await recoverySnapshot(1));
    const { approved, withdrawn } = publication.photos;
    const { stub, call, status, writeOwner, reader } = await controlFixture({
      version: 'before',
      enabled: 'false',
    });
    const releaseId = 'first',
      key = 'release/studio/owner';
    await writeOwner(releaseId);
    await call('schedules/pause', { releaseId });
    const { pauseId } = await status();
    const closure = { releaseId, pauseId };
    const pair = { apiVersion: 'before', sharingMode: 'off' };
    const read = async () => JSON.parse((await stub().readRelease(key))!.value);
    const change = async (fields: object) => {
      const current = (await stub().readRelease(key))!;
      expect(
        await stub().writeRelease(
          key,
          current.version,
          JSON.stringify({ ...JSON.parse(current.value), ...fields }),
        ),
      ).toBe(true);
    };
    await change({
      intent: { target: 'studio', releaseId, schema: '0003', starting: pair, intended: pair },
      capture: { pauseId },
      pending: { action: 'resume', token: 'early' },
      writeResume: closure,
    });
    expect((await call('schedules/resume', closure)).status).toBe(409);
    await change({
      pending: { action: 'capture', token: 'first' },
      writeResume: undefined,
    });
    const copy = 'recovery/capture/copy',
      seal = 'recovery/capture/verify',
      rollback = 'recovery/rollback';
    expect((await call(copy, closure, reader)).status).toBe(403);
    expect((await call(copy, closure)).status).toBe(409);
    expect((await call('recovery/capture/begin', closure)).status).toBe(200);
    expect((await call('recovery/capture/finish', closure)).status).toBe(409);
    expect((await call(copy, { ...closure, releaseId: 'previous' })).status).toBe(409);
    const wrong = await controlFixture({ version: 'other', enabled: 'false' });
    expect((await wrong.call(copy, closure)).status).toBe(409);
    expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(0);
    const original = await call(copy, closure);
    expect(original.status).toBe(200);
    const receipt = await original.json<{ backup: string; generation: number }>();
    expect(receipt).toMatchObject({
      ...closure,
      backup: expect.stringMatching(/^backups\//),
      generation: 0,
    });
    await evictDurableObject(stub());
    expect(await (await call(copy, closure)).json()).toEqual(receipt);
    expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(1);
    expect((await call('recovery/capture/finish', closure)).status).toBe(409);
    const bookmark = 'controlled-provider-bookmark';
    expect((await call(seal, { ...closure, backup: 'different', bookmark })).ok).toBe(false);
    const proof = { ...closure, backup: receipt.backup, bookmark };
    const account = 'a'.repeat(32),
      database = crypto.randomUUID();
    let changed = true,
      reads = 0,
      bookmarkRequests = 0;
    const resume = () =>
      captureDeployment(
        closure,
        call,
        {
          CLOUDFLARE_ACCOUNT_ID: account,
          D1_DATABASE_ID: database,
          CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
        },
        async (input, init) => {
          bookmarkRequests++;
          const request = new Request(input, init);
          expect(request.url).toBe(
            'https://api.cloudflare.com/client/v4/accounts/' +
              account +
              '/d1/database/' +
              database +
              '/time_travel/bookmark',
          );
          expect(request.method).toBe('GET');
          return Response.json({
            success: true,
            result: { bookmark: changed && ++reads === 2 ? 'changed' : bookmark },
          });
        },
      );
    await expect(resume()).rejects.toThrow(/unverified/);
    expect((await read()).capture.bookmark).toBeUndefined();
    changed = false;
    expect(await resume()).toEqual(proof);
    // The runner can die after the hold finishes and before receiving the
    // reply. A replacement can verify the existing point but cannot take another.
    const totalReads = bookmarkRequests;
    const version = (await env.RECOVERY.head(receipt.backup))!.version;
    await evictDurableObject(stub());
    expect((await call(copy, closure, reader)).status).toBe(403);
    await expect(resume()).resolves.toEqual(proof);
    expect(bookmarkRequests).toBe(totalReads);
    expect((await env.RECOVERY.head(receipt.backup))!.version).toBe(version);
    expect((await call(seal, { ...proof, bookmark: 'other' })).status).toBe(409);
    expect((await read()).capture).toMatchObject({ ...proof, generation: 0 });
    const action = strategy === 'backup' ? 'restore-copy' : 'prepare-bookmark';
    const command = { ...closure, action };
    expect((await call(rollback, command)).status).toBe(409);
    await change({
      phase: 'capture',
      pending: { action: 'rollback', token: 'again' },
      recovery: { pair, strategy, sourcePauseId: pauseId },
      writeResume: closure,
    });
    await expect(resume()).rejects.toThrow();
    expect((await call(rollback, command)).status).toBe(409);
    await change({ writeResume: undefined });
    expect((await call(rollback, { ...command, key: 'different' })).status).toBe(400);
    expect((await call(rollback, command, reader)).status).toBe(403);
    expect((await call(rollback, { ...command, pauseId: 'previous' })).status).toBe(409);
    const category = legacy
      ? { tag: publication.service }
      : {
          category_id: (await env.DB.prepare('SELECT category_id FROM gallery_images WHERE id=?')
            .bind(approved.id)
            .first<string>('category_id'))!,
        };
    const apiOrigin = 'https://api.example.invalid';
    const get = (path: string) =>
      application.default.fetch(
        new Request(apiOrigin + path),
        { ...env, RELEASE_TARGET: 'studio' },
        createExecutionContext(),
      );
    // Exercise the same six URLs against the actual Worker and local cache.
    // No external traffic opens during this storage-level rehearsal.
    const visible = permissions === 'current';
    const warmed = new Set<string>();
    const images = recoveryImages(
      { target: 'studio', releaseId, runId: 'local', apiOrigin, restore: strategy },
      trialStore(env.RECOVERY),
      async (request) => {
        const cached = await caches.default.match(request);
        if (cached) {
          const hit = new Response(cached.body, cached);
          hit.headers.set('CF-Cache-Status', 'HIT');
          return hit;
        }
        const response = await get(new URL(request.url).pathname);
        if (response.ok) {
          await caches.default.put(request, response.clone());
          warmed.add(request.url);
        }
        return response;
      },
    );
    if (visible) {
      await images.warm();
      expect(warmed.size).toBe(6);
    }
    const removals = permissions === 'empty' ? [withdrawn, approved] : [withdrawn];
    for (const photo of removals)
      await deleteImage(
        env,
        { now: () => new Date(), fetch },
        photo.id,
        'owner@example.invalid',
        'withdrawal-fixture',
      );
    const old = await env.DB.prepare('SELECT timezone FROM site_config').first('timezone');
    if (strategy === 'backup') await env.DB.prepare("UPDATE site_config SET timezone='UTC'").run();
    expect((await call(rollback, command)).status).toBe(200);
    await evictDurableObject(stub());
    if (strategy === 'bookmark') {
      // Model the provider rewind. R2 retains the independent withdrawal proof.
      for (const photo of removals)
        await insertFixtureRow('gallery_images', capturedPhoto(photo, category)).run();
      expect((await call(rollback, { ...closure, action: 'reconcile-bookmark' })).status).toBe(200);
    }
    if (permissions === 'missing') {
      // Lose only the pinned approval after restoring the rows and before
      // reopening. The original backup and all media remain available.
      const sources = await env.RECOVERY.list({ prefix: 'restore-sources/' });
      const proofs = sources.objects.filter(({ key }) => key.endsWith('/permissions'));
      expect(proofs).toHaveLength(1);
      expect(await env.DB.prepare('SELECT id FROM gallery_images').first('id')).toBe(approved.id);
      await env.RECOVERY.delete(proofs[0]!.key);
      if (strategy === 'bookmark') await evictDurableObject(stub());
    }
    const done = { ...closure, action: 'finish' };
    expect((await call(rollback, done)).status).toBe(200);
    expect((await call(rollback, done)).status).toBe(200);
    expect((await call(rollback, command)).status).toBe(409);
    expect(await env.DB.prepare('SELECT timezone FROM site_config').first('timezone')).toBe(old);
    const feeds = ['/public/bootstrap', '/public/001/bootstrap'];
    if (!legacy) feeds.push('/public/v1/bootstrap');
    for (const path of feeds) {
      const reply = await get(path);
      expect(reply.status, path).toBe(200);
      const data = await reply.json<{ gallery: { id: string }[] }>();
      expect(
        data.gallery.map((item) => item.id),
        path,
      ).toEqual(visible && path !== '/public/bootstrap' ? [approved.id] : []);
    }
    for (const variant of variants) {
      expect((await get('/images/' + withdrawn.id + '/' + variant)).status).toBe(404);
      const image = await get('/images/' + approved.id + '/' + variant);
      expect(image.status).toBe(visible ? 200 : 404);
      if (visible)
        expect(new Uint8Array(await image.arrayBuffer())).toEqual(bytes(approved.webp[variant]));
    }
    if (visible) {
      for (const url of warmed) expect(await caches.default.delete(url)).toBe(true);
      await images.verifyRestoredImages({
        ...closure,
        target: 'studio',
        apiOrigin,
        apiVersion: pair.apiVersion,
        webVersion: 'local-web',
      });
      const record = await trialStore(env.RECOVERY).read(images.key);
      expect(JSON.parse(record!.value)).toMatchObject({ status: 'passed', restore: strategy });
    }
    expect(await status()).toMatchObject({ pauseId, state: 'paused', writes: { state: 'closed' } });
    expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(1);
  },
);
const invoke = async (name: string, cron: string) => {
  await env.SCHEDULED_OPERATIONS.getByName(name).run(cron);
};

test('cron awaits the private coordinator without running storage work in the front Worker', async () => {
  const run = vi.fn(async () => undefined);
  const target = {
    ...env,
    SCHEDULED_OPERATIONS: new Proxy(env.SCHEDULED_OPERATIONS, {
      get(target, key) {
        return key === 'getByName' ? getByName : Reflect.get(target, key);
      },
    }),
  };
  const getByName = vi.fn(() => ({ run }));
  await scheduled(event('0 3 * * *'), target as typeof env);
  expect(target.SCHEDULED_OPERATIONS.getByName).toHaveBeenCalledWith('recovery');
  expect(run).toHaveBeenCalledWith('0 3 * * *', expect.any(Number));
  expect((await env.RECOVERY.list()).objects).toHaveLength(0);
});

test('a coordinator failure fails the cron invocation instead of reporting success', async () => {
  const target = {
    ...env,
    SCHEDULED_OPERATIONS: new Proxy(env.SCHEDULED_OPERATIONS, {
      get(target, key) {
        if (key === 'getByName')
          return () => ({
            run: async () => {
              throw new Error('coordinator_unavailable');
            },
          });
        return Reflect.get(target, key);
      },
    }),
  };
  await expect(scheduled(event('*/5 * * * *'), target as typeof env)).rejects.toThrow(
    'coordinator_unavailable',
  );
});

test('overlapping daily and five-minute jobs serialize, and a failed job releases the queue', async () => {
  const stub = env.SCHEDULED_OPERATIONS.getByName('overlap-test');
  await runInDurableObject(stub, async (instance) => {
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const order: string[] = [];
    Reflect.set(instance, 'execute', async (cron: string) => {
      order.push(cron);
      if (cron === '0 3 * * *') {
        await barrier;
        throw new Error('synthetic_failure');
      }
    });
    const first = instance.run('0 3 * * *');
    const failed = expect(first).rejects.toThrow('synthetic_failure');
    const second = instance.run('*/5 * * * *');
    // Let the first asynchronous operation begin, while it remains held at the barrier.
    await Promise.resolve();
    const whileHeld = [...order];
    release();
    await failed;
    await second;
    expect(whileHeld).toEqual(['0 3 * * *']);
    expect(order).toEqual(['0 3 * * *', '*/5 * * * *']);
  });
});

test('unknown cron expressions are refused before any recovery write', async () => {
  await expect(invoke('invalid-cron', '* * * * *')).rejects.toThrow('unsupported_schedule');
  expect((await env.RECOVERY.list()).objects).toHaveLength(0);
});

test('the real coordinator publishes recovery signals and recovers after a failed cleanup', async () => {
  const stub = env.SCHEDULED_OPERATIONS.getByName('real-operations');
  await env.RECOVERY.put('backups/invalid.json', 'synthetic');
  await expect(invoke('real-operations', '*/5 * * * *')).rejects.toThrow('maintenance_failed');
  expect(await (await env.RECOVERY.get('operations/maintenance.json'))!.json()).toMatchObject({
    status: 'error',
  });
  await env.RECOVERY.delete('backups/invalid.json');
  await stub.run('0 3 * * *');
  expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(1);
  for (const name of ['maintenance', 'backup'])
    expect(await (await env.RECOVERY.get(`operations/${name}.json`))!.json()).toMatchObject({
      status: 'ok',
    });
});

test('maintenance expires verification codes and browser grants at equality on the proof clock', async () => {
  const proofAt = Date.parse('2027-01-02T09:00:00Z');
  const insert = env.DB.prepare(
    "INSERT INTO clients(id,first_name,last_name,email,session_type_id) VALUES (?,'Studio','Fixture','fixture@example.invalid','01K00000000000000000000003')",
  );
  for (const [index, offset] of [-1, 0, 1].entries()) {
    const id = crypto.randomUUID(),
      link = crypto.randomUUID(),
      digest = String(index + 1).repeat(64);
    const deadline = new Date(proofAt + offset).toISOString();
    await env.DB.batch([
      insert.bind(id),
      env.DB.prepare(
        "INSERT INTO client_session_links(id,client_id,generation_id,token_hash,recipient_hash) VALUES (?,?,'fixture',?,?)",
      ).bind(link, id, digest, digest),
      env.DB.prepare(
        'INSERT INTO client_session_codes(link_id,issuance_id,code_hash,requested_at,expires_at) VALUES (?,?,?,?,?)',
      ).bind(
        link,
        crypto.randomUUID(),
        digest,
        new Date(proofAt + offset - 15 * 60_000).toISOString(),
        deadline,
      ),
      env.DB.prepare(
        'INSERT INTO client_session_grants(link_id,grant_hash,created_at,expires_at) VALUES (?,?,?,?)',
      ).bind(link, digest, new Date(proofAt + offset - 30 * 86400_000).toISOString(), deadline),
    ]);
  }
  await maintain(env, {
    now: () => new Date('2026-11-13T12:00:00Z'),
    proofTime: async () => new Date(proofAt),
    fetch: async () => {
      throw new Error('Unexpected provider request');
    },
  });
  for (const table of ['client_session_codes', 'client_session_grants']) {
    const retained = (
      await env.DB.prepare('SELECT expires_at FROM ' + table).all<{ expires_at: string }>()
    ).results;
    expect
      .soft(retained.map((row) => row.expires_at))
      .toEqual([new Date(proofAt + 1).toISOString()]);
  }
});

test('health publishes aggregate sharing, verification and delivery failures without client data', async () => {
  const now = new Date('2026-11-13T12:00:00Z');
  const groups = ['sharing', 'verification', 'delivery'];
  const insert = env.DB.prepare(
    "INSERT INTO audit_events(id,actor,action,outcome,request_id,entity_id,detail,at) VALUES (?,'actor@example.invalid',?,?,'fixture-correlation','private-fixture','{}',?)",
  );
  for (const [index, group] of groups.entries()) {
    for (let i = 0; i <= index; i++)
      await insert.bind(crypto.randomUUID(), group + '.failed', 'error', now.toISOString()).run();
    await insert.bind(crypto.randomUUID(), group + '.saved', 'ok', now.toISOString()).run();
    await insert
      .bind(
        crypto.randomUUID(),
        group + '.failed',
        'error',
        new Date(now.getTime() - 86400_001).toISOString(),
      )
      .run();
  }
  const signal = await healthSignal(env, {
    now: () => now,
    fetch: async (url) =>
      Response.json(
        String(url).includes('oauth2')
          ? { access_token: 'synthetic' }
          : { sendAs: [{ sendAsEmail: 'owner@example.invalid', isPrimary: true }] },
      ),
  });
  const stored = await (await env.RECOVERY.get('health/latest.json'))!.text();
  expect(stored === JSON.stringify(signal)).toBe(true);
  for (const marker of ['@', 'private-fixture', 'fixture-correlation', '/s/'])
    expect(stored.includes(marker)).toBe(false);
  expect(signal.failures).toMatchObject({ sharing: 1, verification: 2, delivery: 3 });
});

async function installedPredecessor() {
  const releaseId = 'first-install',
    pauseId = crypto.randomUUID();
  const versions = { api: crypto.randomUUID(), web: crypto.randomUUID() };
  const ops = await controlFixture({
    version: versions.api,
    enabled: 'false',
    startClosed: releaseId,
  });
  const request = {
    releaseId,
    target: 'studio',
    starting: { apiVersion: 'old', webVersion: 'legacy' },
    pair: { api: 'a'.repeat(64), web: 'b'.repeat(64), assets: 'c'.repeat(64) },
    package: 'd'.repeat(64),
    tooling: 'e'.repeat(40),
    bindings: 'f'.repeat(64),
    boundary: '2026-11-18T00:00:00.000Z',
  };
  const snapshot = { ...request.starting, schema: '0003', crons: ['*/5 * * * *', '0 3 * * *'] };
  const uploads = new Map<string, string>();
  const store = trialStore(env.RECOVERY);
  let blocked = false,
    transfers = 0,
    bookmarks = 0;
  const run = () =>
    installPredecessor(request, store, {
      inspect: async () => ({ ...snapshot }),
      verifyBlock: async () => {
        expect(blocked).toBe(true);
      },
      block: async () => {
        blocked = true;
      },
      async upload(service, tag) {
        expect(uploads.has(service)).toBe(false);
        uploads.set(service, tag);
        if (service === 'api') throw Error('lost upload');
        return versions[service];
      },
      async lookup(service, tag) {
        expect(uploads.get(service)).toBe(tag);
        return versions[service];
      },
      schedules: async (crons) => {
        snapshot.crons = crons;
      },
      legacy: async () => ({
        releaseId,
        schema: '0003',
        from: request.boundary,
        through: new Date().toISOString(),
        webBlocked: true,
        apiBlocked: true,
        manualWritesBlocked: true,
        cronsDisabled: true,
        inventoryComplete: true,
        admitted: ['owner'],
        outcomes: [{ id: 'owner', result: 'committed', reference: 'receipt' }],
      }),
      async deploy(version) {
        expect(snapshot.apiVersion).toBe('old');
        snapshot.apiVersion = version;
        await runInDurableObject(ops.stub(), async (_instance, state) => {
          state.storage.kv.put('admission', { releaseId, pauseId, captureState: 'idle' });
        });
      },
      async handoff(plan) {
        const response = await ops.call('release/handoff', { releaseId, plan });
        expect(response.status).toBe(200);
        if (++transfers === 1) throw Error('lost transfer');
        return response.json();
      },
      async capture(plan, pause) {
        await captureInstallation(
          plan,
          pause,
          ops.call,
          {
            CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
            CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
            D1_DATABASE_ID: crypto.randomUUID(),
          },
          async () => {
            bookmarks++;
            return Response.json({ success: true, result: { bookmark: 'native' } });
          },
        );
      },
    });
  await expect(run()).rejects.toThrow('lost upload');
  expect(blocked).toBe(false);
  await expect(run()).rejects.toThrow('lost transfer');
  expect(snapshot.crons).toEqual([]);
  await evictDurableObject(ops.stub());
  expect(await run()).toMatchObject({
    releaseId,
    pauseId,
    apiVersion: versions.api,
    webVersion: 'legacy',
  });
  await evictDurableObject(ops.stub());
  await run();
  expect(bookmarks).toBe(2);
  expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(1);
  expect(await ops.status()).toMatchObject({
    state: 'paused',
    captureState: 'finished',
    pauseId,
    writes: { state: 'closed' },
  });
  expect(JSON.parse((await ops.stub().readRelease('release/studio/owner'))!.value)).toMatchObject({
    phase: 'capture',
    pending: null,
    capture: { releaseId, pauseId, bookmark: 'native' },
  });

  const plan = await installedPair(request, store);
  return { ops, plan, request, snapshot, versions, releaseId, pauseId };
}

async function qualifiedWebUpdate() {
  const { ops, plan, request, snapshot, versions, releaseId, pauseId } =
    await installedPredecessor();
  const endpoint = 'release/predecessor';
  const scope = { releaseId, plan };
  const command = (action: string, fields: object = {}) =>
    ops.call(endpoint, { ...scope, action, ...fields });
  expect((await ops.call(endpoint, { ...scope, action: 'status' }, ops.reader)).status).toBe(403);
  expect.soft((await command('status')).status).toBe(200);
  expect.soft((await command('status', { releaseId: 'other' })).status).toBe(409);
  expect.soft((await command('begin', { effect: 'open' })).status).toBe(409);
  const start = await command('begin', { effect: 'deploy-web' });
  expect(start.status).toBe(200);
  const progress = await start.json<{ pending: { token: string } }>();
  expect(progress).toMatchObject({ phase: 'capture', pauseId, pending: { action: 'deploy-web' } });
  await evictDurableObject(ops.stub());
  expect(await (await command('status')).json()).toEqual(progress);
  expect((await command('complete', { effect: 'deploy-web', token: 'wrong' })).status).toBe(409);
  expect(
    (await command('complete', { effect: 'deploy-web', token: progress.pending.token })).status,
  ).toBe(200);
  expect((await command('begin', { effect: 'resume', pauseId: 'old' })).status).toBe(409);
  const resume = await command('begin', { effect: 'resume', pauseId });
  expect(resume.status).toBe(200);
  const { pending } = await resume.json<{ pending: { token: string } }>();
  expect((await command('complete', { effect: 'resume', token: pending.token })).status).toBe(409);
  expect((await ops.call('schedules/resume', { releaseId, pauseId })).status).toBe(200);
  expect((await command('complete', { effect: 'resume', token: pending.token })).status).toBe(200);
  expect((await command('begin', { effect: 'open' })).status).toBe(409);
  const clearedAt = new Date().toISOString();
  const opening = await command('begin', { effect: 'open', clearedAt });
  expect(opening.status).toBe(200);
  const intent = await opening.json<{ pending: { token: string } }>();
  expect((await command('complete', { effect: 'open', token: intent.pending.token })).status).toBe(
    200,
  );
  const result = { api: true, web: true, apiVersion: versions.api, webVersion: versions.web };
  expect((await command('finish', { result: { ...result, webVersion: 'other' } })).status).toBe(
    409,
  );
  await runInDurableObject(ops.stub(), async (_instance, state) => {
    state.storage.kv.put('admission', {
      releaseId,
      pauseId: crypto.randomUUID(),
      captureState: 'idle',
    });
  });
  expect((await command('finish', { result })).status).toBe(409);
  await runInDurableObject(ops.stub(), async (_instance, state) => {
    state.storage.kv.put('admission', null);
  });
  const next = {
    ...plan,
    releaseId: 'web-next',
    starting: { apiVersion: versions.api, webVersion: versions.web },
  };
  const reserve = {
    action: 'reserve',
    releaseId: next.releaseId,
    plan: next,
    observedWebVersion: versions.web,
    scope: request.bindings,
  };
  expect((await ops.call(endpoint, reserve)).status).toBe(409);
  const done = await command('finish', { result });
  expect(done.status).toBe(200);
  expect(await done.json()).toMatchObject({
    phase: 'finished',
    soleFrom: expect.any(String),
    clearedAt,
  });
  await evictDurableObject(ops.stub());
  const finished = await ops.stub().readRelease('release/studio/owner');
  expect(
    (await ops.call(endpoint, { ...reserve, observedWebVersion: crypto.randomUUID() })).status,
  ).toBe(409);
  expect(await ops.stub().readRelease('release/studio/owner')).toEqual(finished);
  const allocation = await ops.call(endpoint, reserve);
  expect(allocation.status).toBe(200);
  const ticket = await allocation.json<{ tag: string }>();
  expect(ticket).toMatchObject({ upload: true, tag: expect.any(String) });
  expect((await ops.call(endpoint, { ...reserve, scope: '0'.repeat(64) })).status).toBe(409);
  expect((await command('status')).status).toBe(409);
  expect(await (await ops.call(endpoint, reserve)).json()).toMatchObject({
    upload: false,
    tag: ticket.tag,
  });
  const webVersion = crypto.randomUUID();
  const bind = { ...reserve, action: 'bind', tag: ticket.tag, webVersion };
  expect((await ops.call(endpoint, { ...bind, tag: '0'.repeat(32) })).status).toBe(409);
  expect((await ops.call(endpoint, bind)).status).toBe(200);
  expect(await (await ops.call(endpoint, reserve)).json()).toMatchObject({
    upload: false,
    webVersion,
  });
  expect((await ops.call(endpoint, { ...bind, webVersion: crypto.randomUUID() })).status).toBe(409);
  expect(
    (await ops.call(endpoint, { releaseId: next.releaseId, plan: next, action: 'status' })).status,
  ).toBe(409);
  expect(
    (
      await ops.call(endpoint, {
        releaseId: next.releaseId,
        plan: { ...next, intended: { ...next.intended, webVersion } },
        action: 'status',
      })
    ).status,
  ).toBe(200);
  snapshot.webVersion = versions.web;
  return {
    ops,
    plan: { ...next, intended: { ...next.intended, webVersion } },
    request,
    snapshot,
    versions,
  };
}

test.each(['original', 'qualified'] as const)(
  'the installation runner recovers a lost web deployment and opening across private pause and reclosure (%s)',
  async (installation) => {
    const firstInstall = installation === 'original';
    const {
      ops,
      plan: site,
      request,
      snapshot,
      versions,
    } = firstInstall ? await installedPredecessor() : await qualifiedWebUpdate();
    const { webVersion } = site.intended;
    const home = '<html>Archived Home</html>';
    const gate = {
      firstInstall,
      deployApi: firstInstall,
      deployWeb: true,
      pair: request.pair,
      target: {
        ...site.starting,
        api: request.pair.api,
        apiOrigin: 'https://api.example.invalid',
        webOrigin: 'https://app.example.invalid',
        installation,
        schema: '0003' as const,
        sharingMode: 'off' as const,
      },
    };
    const content = {
      banner: null,
      pages: [],
      faq: [],
      gallery: [],
      config: {
        shootLocations: ['Studio'],
        referralSources: ['Web'],
        timezone: 'America/New_York',
        publicContactEmail: 'hello@example.invalid',
      },
      pricing: { revisionId: '0'.repeat(26), publishedAt: request.boundary, packages: [] },
    };
    let blocked = firstInstall;
    const effects: string[] = [];
    let unsafe = true,
      wrongHome = true,
      staleDerivative = true,
      interruptBeforeOpen = true,
      uncertainBlock = false;
    const read = (stage: string) => async (req: Request) => {
      const url = new URL(req.url);
      expect(req.redirect).toBe('manual');
      expect(req.headers.has('Authorization')).toBe(false);
      expect(blocked).toBe(stage === 'private');
      if (url.origin === gate.target.webOrigin)
        return new Response(stage === 'external' && wrongHome ? 'old' : home, {
          headers: { 'Content-Type': 'text/html' },
        });
      expect(url.origin).toBe(gate.target.apiOrigin);
      expect(['/public/bootstrap', '/public/001/bootstrap']).toContain(url.pathname);
      return Response.json(
        unsafe && url.pathname === '/public/bootstrap' ? { ...content, gallery: [{}] } : content,
        { headers: { 'Cache-Control': 'public, max-age=0, s-maxage=20, must-revalidate' } },
      );
    };
    const runWeb = () =>
      publishPredecessor(gate, site, new TextEncoder().encode(home), {
        control: ops.call,
        inspect: async () => snapshot,
        capture: async (plan: ReleaseIntent, pause: string) =>
          captureInstallation(
            plan,
            pause,
            ops.call,
            {
              CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
              CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
              D1_DATABASE_ID: crypto.randomUUID(),
            },
            async () => Response.json({ success: true, result: { bookmark: 'current' } }),
          ),
        block: async () => {
          blocked = true;
          effects.push('block');
        },
        verifyBlock: async () => {
          if (uncertainBlock) throw Error('second denial unconfirmed');
          if (!blocked) throw Error('hosts open');
        },
        verifyOpen: async () => {
          if (blocked) throw Error('hosts blocked');
        },
        open: async () => {
          if (interruptBeforeOpen) {
            interruptBeforeOpen = false;
            throw Error('opening never reached provider');
          }
          blocked = false;
          effects.push('open');
          if (effects.filter((x) => x === 'open').length === 1) throw Error('lost open');
        },
        deployWeb: async (version: string) => {
          snapshot.webVersion = version;
          effects.push('web');
          throw Error('lost web');
        },
        purgeBootstrap: async () => {
          expect(blocked).toBe(true);
          effects.push('purge');
        },
        approved: async () => [],
        privateRead: read('private'),
        externalRead: read('external'),
        verifyRestoredImages: async (opening) => {
          expect(opening).toMatchObject({
            apiOrigin: gate.target.apiOrigin,
            target: site.target,
            releaseId: site.releaseId,
            apiVersion: versions.api,
            webVersion,
          });
          expect(blocked).toBe(false);
          expect(await progress()).toMatchObject({ phase: 'open', pending: null });
          effects.push('images');
          if (staleDerivative) throw Error('stale derivative');
        },
      });
    await expect(runWeb()).rejects.toThrow('lost web');
    expect(effects).toEqual(firstInstall ? ['web'] : ['block', 'web']);
    await evictDurableObject(ops.stub());
    await expect(runWeb()).rejects.toThrow();
    expect(blocked).toBe(true);
    expect(effects).not.toContain('open');
    unsafe = false;
    // The intent survived, but neither host opened. A restart needs both
    // denials and the original token before it can pause and capture again.
    await expect(runWeb()).rejects.toThrow('opening never reached provider');
    await evictDurableObject(ops.stub());
    const command = (action: string, fields: object = {}) =>
      ops.call('release/predecessor', { releaseId: site.releaseId, plan: site, action, ...fields });
    const progress = async () =>
      (await command('status')).json<{ pauseId: string; pending: { token: string } }>();
    const pending = await progress();
    expect(pending).toMatchObject({ phase: 'resume', pending: { action: 'open' } });
    const proof = { token: pending.pending.token, apiBlocked: true, webBlocked: true };
    expect((await command('reclosed', { ...proof, webBlocked: false })).status).toBe(400);
    expect
      .soft((await command('reclosed', { ...proof, token: crypto.randomUUID() })).status)
      .toBe(409);
    uncertainBlock = true;
    await expect.soft(runWeb()).rejects.toThrow('second denial unconfirmed');
    expect(await progress()).toEqual(pending);
    expect((await ops.status()).state).toBe('running');
    uncertainBlock = false;
    await expect(runWeb()).rejects.toThrow('hosts blocked');
    expect(await progress()).toMatchObject({ phase: 'block', pending: null });
    const paused = await ops.status();
    expect(paused.state).toBe('paused');
    expect(paused.pauseId).not.toBe(pending.pauseId);
    expect((await command('reclosed', proof)).status).toBe(409);
    expect(effects).not.toContain('open');
    await evictDurableObject(ops.stub());
    await expect(runWeb()).rejects.toThrow('lost open');
    expect((await progress()).pauseId).toBe(paused.pauseId);
    expect((await command('reclosed', proof)).status).toBe(409);
    expect(blocked).toBe(false);
    await evictDurableObject(ops.stub());
    await expect(runWeb()).rejects.toThrow();
    expect(blocked).toBe(true);
    expect((await ops.status()).state).toBe('paused');
    wrongHome = false;
    await expect(runWeb()).rejects.toThrow('stale derivative');
    expect(blocked).toBe(true);
    expect((await ops.status()).state).toBe('paused');
    await evictDurableObject(ops.stub());
    expect(await progress()).toMatchObject({ phase: 'block', pending: null });
    staleDerivative = false;
    const success = await runWeb();
    expect(success).toMatchObject({
      releaseId: site.releaseId,
      webVersion,
      apiVersion: versions.api,
      soleFrom: expect.any(String),
    });
    expect(await runWeb()).toEqual(success);
    expect(effects.filter((x) => x === 'web')).toHaveLength(1);
    expect(effects.filter((x) => x === 'open')).toHaveLength(3);
    expect(effects.filter((x) => x === 'images')).toHaveLength(2);
  },
);

test('private pause requires a verified R2 handoff before the first protected capture', async () => {
  const plan: ReleaseIntent = {
    operation: 'publish-bounded-001',
    releaseId: 'install',
    target: 'studio',
    schema: '0003',
    starting: { apiVersion: 'original', webVersion: 'before' },
    intended: {
      apiVersion: 'staged',
      webVersion: 'bounded',
      api: 'a'.repeat(64),
      web: 'b'.repeat(64),
      assets: 'c'.repeat(64),
      sharingMode: 'off',
    },
  };
  const initial = trialStore(env.RECOVERY);
  const key = 'release/studio/owner';
  const owner = new ReleaseOwner(initial, initial, plan);
  const request = { releaseId: plan.releaseId, plan };
  const { call, reader, stub, status, capture } = await controlFixture({
    version: 'staged',
    enabled: 'false',
    startClosed: plan.releaseId,
  });
  const handoff = 'release/handoff';
  // The test entry point's environment is independent of the bound Durable Object.
  // Start that instance with the same closed admission as RELEASE_START_CLOSED.
  await runInDurableObject(stub(), async (_instance, state) => {
    state.storage.kv.put('admission', {
      releaseId: plan.releaseId,
      pauseId: crypto.randomUUID(),
      captureState: 'idle',
    });
  });
  expect((await call(handoff, request, '')).status).toBe(401);
  expect((await call(handoff, request, reader)).status).toBe(403);
  expect.soft((await call(handoff, request)).status).toBe(409);
  await owner.claim(true);
  await owner.perform('block', async () => {});
  await owner.perform('triggers', async () => {});
  expect.soft((await call(handoff, request)).status).toBe(409);
  await owner.perform('deploy-api', async () => {}, {
    releaseId: 'install',
    schema: '0003',
    from: '2026-11-18T00:00:00.000Z',
    through: '2026-11-19T00:00:00.000Z',
    webBlocked: true,
    apiBlocked: true,
    manualWritesBlocked: true,
    cronsDisabled: true,
    inventoryComplete: true,
    admitted: [],
    outcomes: [],
  });
  const staged = (await initial.read(key))!;
  const wrong = await controlFixture({
    version: 'different',
    enabled: 'false',
    startClosed: 'install',
  });
  expect.soft((await wrong.call(handoff, request)).status).toBe(409);
  expect.soft((await call(handoff, { ...request, releaseId: 'rival' })).status).toBe(409);
  expect
    .soft((await call(handoff, { ...request, plan: { ...plan, target: 'elsewhere' } })).status)
    .toBe(409);
  expect
    .soft(
      (
        await call(handoff, {
          ...request,
          plan: { ...plan, intended: { ...plan.intended, web: plan.intended.api } },
        })
      ).status,
    )
    .toBe(409);
  expect(await stub().readRelease(key)).toBeNull();
  expect(await initial.read(key)).toEqual(staged);
  const { pauseId } = await status();
  expect(pauseId).toBeTruthy();
  // Interruption between the coordinator claim and the conditional R2 marker.
  expect(await stub().writeRelease(key, null, staged.value)).toBe(true);
  await evictDurableObject(stub());
  const closure = { releaseId: plan.releaseId, pauseId };
  expect.soft((await call('recovery/capture/begin', closure)).status).toBe(409);
  const transferred = await call(handoff, request);
  expect(transferred.status).toBe(200);
  expect(await transferred.json()).toEqual(closure);
  expect(JSON.parse((await initial.read(key))!.value)).toEqual({
    coordinator: true,
    target: 'studio',
    releaseId: 'install',
  });
  await evictDurableObject(stub());
  expect((await call(handoff, request)).status).toBe(200);
  expect(await status()).toMatchObject({ pauseId, state: 'paused', writes: { state: 'closed' } });
  const point = { ...request, pauseId };
  expect((await call('release/capture', point, reader)).status).toBe(403);
  expect((await call('release/capture', { ...point, pauseId: 'stale' })).status).toBe(409);
  expect((await call('release/capture', point)).status).toBe(200);
  expect((await call('release/captured', point)).status).toBe(409);
  const saved = await capture(closure);
  await evictDurableObject(stub());
  expect.soft((await call(handoff, request)).status).toBe(200);
  const recover = () =>
    captureInstallation(plan, pauseId, call, {}, async () => {
      throw Error('unexpected bookmark');
    });
  const intact = (await env.RECOVERY.get(saved.backup))!;
  const bytes = await intact.arrayBuffer();
  await env.RECOVERY.delete(saved.backup);
  expect.soft((await call('release/captured', point)).status).toBe(503);
  expect.soft(JSON.parse((await stub().readRelease(key))!.value).phase).toBe('deploy-api');
  await env.RECOVERY.put(saved.backup, bytes, { customMetadata: intact.customMetadata! });
  await recover();
  await evictDurableObject(stub());
  await recover();
  expect(JSON.parse((await stub().readRelease(key))!.value)).toMatchObject({
    phase: 'capture',
    pending: null,
    capture: saved,
  });
  expect((await call('schedules/resume', closure)).status).toBe(409);
  // A damaged marker does not prove the coordinator owns this first installation.
  const marker = (await initial.read(key))!;
  await initial.write(
    key,
    marker.version,
    JSON.stringify({
      coordinator: true,
      target: 'studio',
      releaseId: 'rival',
    }),
  );
  expect((await call('release/captured', point)).status).toBe(409);
});

test('the recovery coordinator retains release ownership across eviction and rejects stale transitions', async () => {
  const initial = trialStore(env.RECOVERY);
  const current = () => env.SCHEDULED_OPERATIONS.getByName('recovery');
  const permanent: ReleaseStore = {
    read: (key) => current().readRelease(key),
    write: (key, previous, value) => current().writeRelease(key, previous, value),
  };
  const plan: ReleaseIntent = {
    operation: 'first-install',
    releaseId: 'one',
    target: 'studio',
    schema: '0003',
    starting: { apiVersion: 'original', webVersion: 'before' },
    intended: {
      apiVersion: 'staged',
      webVersion: 'after',
      api: 'a'.repeat(64),
      web: 'b'.repeat(64),
      assets: 'c'.repeat(64),
      sharingMode: 'off',
    },
  };
  const owner = new ReleaseOwner(initial, permanent, plan);
  const next = new ReleaseOwner(initial, permanent, {
    ...plan,
    starting: { apiVersion: 'staged', webVersion: 'after' },
    releaseId: 'two',
    operation: 'promote',
  });
  const noChange = async () => {};
  await owner.claim(true);
  await owner.perform('block', noChange);
  await owner.perform('triggers', noChange);
  await owner.perform('deploy-api', noChange, {
    releaseId: 'one',
    schema: '0003',
    from: '2026-11-18T00:00:00.000Z',
    through: '2026-11-19T00:00:00.000Z',
    webBlocked: true,
    apiBlocked: true,
    manualWritesBlocked: true,
    cronsDisabled: true,
    inventoryComplete: true,
    admitted: [],
    outcomes: [],
  });
  const key = 'release/studio/owner';
  const before = (await initial.read(key))!;
  const other = env.SCHEDULED_OPERATIONS.getByName('unrelated');
  await owner.handoff();
  expect(await initial.write(key, before.version, before.value)).toBe(false);
  const staged = (await permanent.read(key))!;
  expect(await other.readRelease(key)).toBeNull();
  await evictDurableObject(current());
  expect(await permanent.read(key)).toEqual(staged);
  await expect(next.claim(false)).rejects.toThrow();
  await owner.perform('capture', noChange, { pauseId: 'before' });
  expect(await permanent.write(key, staged.version, staged.value)).toBe(false);
  await owner.perform('deploy-web', noChange);
  await owner.perform('resume', noChange, { pauseId: 'before' });
  await owner.perform('open', noChange);
  await evictDurableObject(current());
  await expect(next.claim(false)).rejects.toThrow();
  await owner.finish({ api: true, web: true, apiVersion: 'staged', webVersion: 'after' });
  await next.claim(false);
  await expect(owner.perform('block', noChange)).rejects.toThrow();
  const { call, status } = await controlFixture();
  const beforePause = await permanent.read(key);
  expect((await call('schedules/pause', { releaseId: 'one' })).status).toBe(409);
  expect(await permanent.read(key)).toEqual(beforePause);
  expect(await status()).toMatchObject({ state: 'running', writes: { state: 'open' } });
  expect((await call('schedules/pause', { releaseId: 'two' })).status).toBe(200);
  expect(await status()).toMatchObject({ state: 'paused', writes: { state: 'closed' } });
});

test('an admitted daily job and its queued successor remain discoverable during a pause', async () => {
  const { stub: current, writeOwner, status } = await controlFixture();
  await writeOwner('one');
  const stub = current();
  await runInDurableObject(stub, async (instance, state) => {
    let start!: () => void, finish!: () => void;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    const release = new Promise<void>((resolve) => {
      finish = resolve;
    });
    Reflect.set(instance, 'execute', async () => {
      start();
      await release;
    });
    const first = instance.run('0 3 * * *');
    const second = instance.run('*/5 * * * *');
    await started;
    const durable = await state.storage.list({ prefix: 'scheduled/' });
    const closing = await instance.control('studio', 'schedules/pause', true, { releaseId: 'one' });
    finish();
    await Promise.all([first, second]);
    expect(closing).toMatchObject({
      status: 202,
      body: { state: 'draining', active: 1, queued: 1 },
    });
    const drained = await instance.control('studio', 'schedules/pause', true, { releaseId: 'one' });
    expect(drained).toMatchObject({ status: 200, body: { state: 'paused', queued: 0, active: 0 } });
    expect(drained.body).toMatchObject({ pauseId: Reflect.get(closing.body, 'pauseId') });
    expect(durable.size).toBe(2);
    expect((await state.storage.list({ prefix: 'scheduled/' })).size).toBe(0);
  });
  await evictDurableObject(stub);
  expect(await status()).toMatchObject({ state: 'paused', queued: 0, active: 0 });
});

test.each(['0 3 * * *', '*/5 * * * *'])(
  'paused %s does no work, including after eviction',
  async (cron) => {
    const stub = env.SCHEDULED_OPERATIONS.getByName('recovery');
    await runInDurableObject(stub, async (_, state) => {
      await state.storage.put('admission', {
        pauseId: 'closure-one',
        releaseId: 'one',
        captureState: 'idle',
      });
    });
    await evictDurableObject(stub);
    await scheduled(event(cron), env);
    expect((await env.RECOVERY.list()).objects.map((item) => item.key)).toEqual([]);
  },
);

test('private pause persists, rejects unauthorized or stale resume and drains before explicit restart', async () => {
  const { call, reader, writeOwner, status, stub } = await controlFixture();
  const releaseId = 'one';
  await writeOwner(releaseId);
  const pause = await call('schedules/pause', { releaseId });
  expect(pause.status).toBe(200);
  const { pauseId } = await status();
  expect(pauseId).toBeTruthy();
  expect(await status(reader)).toMatchObject({ state: 'paused', pauseId, active: 0, queued: 0 });
  expect((await status(reader)).writes).not.toHaveProperty('outstanding');
  expect(await (await call('release/mode', undefined, reader)).json()).toEqual({
    apiVersion: 'deployed-api',
    sharingMode: 'on',
  });
  await evictDurableObject(stub());
  for (const [token, closure, code] of [
    ['', pauseId, 401],
    [reader, pauseId, 403],
    [undefined, 'stale', 409],
    [undefined, pauseId, 409],
  ] as const) {
    expect((await call('schedules/resume', { releaseId, pauseId: closure }, token)).status).toBe(
      code,
    );
    expect(await status()).toMatchObject({
      pauseId,
      state: 'paused',
      writes: { state: 'closed', active: 0, outstanding: [] },
    });
    for (const cron of ['0 3 * * *', '*/5 * * * *']) await scheduled(event(cron), env);
    expect((await env.RECOVERY.list()).objects).toHaveLength(0);
  }
  await writeOwner('one', pauseId);
  expect((await call('schedules/resume', { releaseId, pauseId })).status).toBe(200);
  expect(await status()).toMatchObject({
    pauseId: null,
    state: 'running',
    writes: { state: 'open' },
  });
  await scheduled(event('*/5 * * * *'), env);
  expect(await env.RECOVERY.get('operations/maintenance.json')).toBeTruthy();
});

test.each([
  ['incorrect', 'true', 409],
  ['deployed-api', 'false', 409],
  ['', 'true', 503],
  ['deployed-api', '', 503],
] as const)(
  'a paused release cannot resume with version "%s" and flag "%s" unlike its recorded mode',
  async (version, enabled, code) => {
    const { call, writeOwner, status, stub } = await controlFixture({ version, enabled });
    const releaseId = 'one';
    await writeOwner(releaseId);
    await call('schedules/pause', { releaseId });
    const { pauseId } = await status();
    await writeOwner(releaseId, pauseId);
    await evictDurableObject(stub());
    const response = await call('schedules/resume', {
      releaseId,
      pauseId,
      apiVersion: 'deployed-api',
      sharingMode: 'on',
    });
    expect.soft(response.status).toBe(code);
    expect
      .soft(await status())
      .toMatchObject({ pauseId, state: 'paused', writes: { state: 'closed' } });
    for (const cron of ['0 3 * * *', '*/5 * * * *']) await scheduled(event(cron), env);
    expect((await env.RECOVERY.list()).objects).toHaveLength(0);
  },
);

test('a paused off release requires an off API before both admissions can reopen', async () => {
  const { call, status, writeOwner } = await controlFixture();
  const releaseId = 'off';
  await writeOwner(releaseId, undefined, 'off');
  await call('schedules/pause', { releaseId });
  const { pauseId } = await status();
  await writeOwner(releaseId, pauseId, 'off');
  expect((await call('schedules/resume', { releaseId, pauseId })).status).toBe(409);
  expect(await status()).toMatchObject({ state: 'paused', writes: { state: 'closed' } });
  const off = await controlFixture({ version: 'deployed-api', enabled: 'false' });
  expect((await off.call('schedules/resume', { releaseId, pauseId })).status).toBe(200);
  expect(await status()).toMatchObject({ state: 'running', writes: { state: 'open' } });
});

test('a delayed pause from a previous release cannot close the new owner’s admissions', async () => {
  const { call, status, writeOwner } = await controlFixture();
  const pause = (releaseId?: string) => call('schedules/pause', { releaseId });
  expect.soft((await pause()).status).toBe(400);
  expect.soft((await pause('bad id')).status).toBe(400);
  expect.soft((await pause('one')).status).toBe(409);
  await writeOwner('two');
  expect.soft((await pause('one')).status).toBe(409);
  expect.soft(await status()).toMatchObject({ state: 'running', writes: { state: 'open' } });
  expect((await pause('two')).status).toBe(200);
  const { pauseId } = await status();
  expect((await pause('one')).status).toBe(409);
  expect(await status()).toMatchObject({ state: 'paused', pauseId });
});

test('a replacement runner reconciles interrupted work from the current pause inventory only', async () => {
  const { stub, call, writeOwner, status, planCapture } = await controlFixture();
  const releaseId = 'interrupted';
  await writeOwner(releaseId);
  const operationId = await stub().beginWrite('client-edit');
  const runId = crypto.randomUUID();
  await runInDurableObject(stub(), async (_, state) => {
    await state.storage.put('scheduled/' + runId, {
      runId,
      cron: '*/5 * * * *',
      occurrence: Date.now(),
      state: 'queued',
      completed: [],
      step: null,
    });
  });
  expect((await call('schedules/pause', { releaseId })).status).toBe(202);
  const { pauseId } = await status();
  await planCapture(pauseId);
  await evictDurableObject(stub());
  const closure = { releaseId, pauseId };
  const commands: string[] = [];
  const resume = (inventory?: object, recover = true) =>
    captureDeployment(
      closure,
      async (route, body) => {
        if (body) commands.push(route);
        const result = await call(route, body);
        if (route === 'schedules/status' && inventory)
          return Response.json({ ...(await result.json<object>()), ...inventory });
        return result;
      },
      {
        CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
        D1_DATABASE_ID: crypto.randomUUID(),
        CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
      },
      async () => Response.json({ success: true, result: { bookmark: 'recovery-bookmark' } }),
      { reconcileInterrupted: recover },
    );
  await expect(resume(undefined, false)).rejects.toThrow();
  for (const inventory of [
    { pauseId: 'other' },
    { queued: 0 },
    { scheduledRuns: [] },
    { writes: { state: 'draining', active: 1, outstanding: [] } },
    {
      writes: {
        state: 'draining',
        active: 2,
        outstanding: Array(2).fill({ operationId, kind: 'client-edit' }),
      },
    },
  ])
    await expect(resume(inventory)).rejects.toThrow();
  expect(commands).toEqual([]);
  await expect(resume()).resolves.toMatchObject({ ...closure, bookmark: 'recovery-bookmark' });
  expect(commands).toEqual([
    'schedules/reconcile',
    'recovery/reconcile-write',
    'recovery/capture/begin',
    'recovery/capture/copy',
    'recovery/capture/verify',
    'recovery/capture/finish',
  ]);
  expect(await status()).toMatchObject({
    pauseId,
    captureState: 'finished',
    scheduledRuns: [],
    writes: { outstanding: [], active: 0 },
  });
  expect(
    await env.DB.prepare('SELECT action FROM audit_events WHERE id=?')
      .bind(operationId)
      .first('action'),
  ).toBe('client.edit_cancelled');
});

test.each(['completed', 'cancelled'] as const)(
  'pause reconciles an interrupted Settings transaction as %s and fences a late save',
  async (disposition) => {
    const { stub, call, writeOwner, status, reader, planCapture, capture } = await controlFixture();
    const releaseId = 'settings';
    await writeOwner(releaseId);
    const operationId = (await stub().beginWrite('settings'))!;
    const recipient = () =>
      env.DB.prepare('SELECT inquiry_recipient FROM site_config WHERE id=1').first(
        'inquiry_recipient',
      );
    const previous = await recipient();
    const changed = 'next@example.invalid';
    const save = () =>
      auditedMutation(
        env.DB,
        [env.DB.prepare('UPDATE site_config SET inquiry_recipient=? WHERE id=1').bind(changed)],
        { actor: 'owner', action: 'config.saved', outcome: 'ok', requestId: operationId },
        { requireLastChange: true },
      );
    if (disposition === 'completed') expect(await save()).toBe(true);
    expect((await call('schedules/pause', { releaseId })).status).toBe(202);
    await evictDurableObject(stub());
    const { pauseId, writes } = await status();
    expect(writes.outstanding).toEqual([{ operationId, kind: 'settings' }]);
    const closure = { releaseId, pauseId };
    const settle = (credential?: string) =>
      call('recovery/reconcile-write', { ...closure, operationId }, credential);
    expect((await settle(reader)).status).toBe(403);
    for (let i = 0; i < 2; i++) {
      const result = await settle();
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({ operationId, disposition });
      await evictDurableObject(stub());
    }
    await expect(save()).rejects.toThrow();
    expect(await recipient()).toBe(disposition === 'completed' ? changed : previous);
    const events = await env.DB.prepare('SELECT id, outcome FROM audit_events WHERE request_id=?')
      .bind(operationId)
      .all();
    expect(events.results).toEqual([
      { id: operationId, outcome: disposition === 'completed' ? 'ok' : 'error' },
    ]);
    await planCapture(pauseId);
    await expect(capture(closure)).resolves.toMatchObject(closure);
  },
);

test('indeterminate send cannot be cancelled or replayed by interrupted-write recovery', async () => {
  const { stub, writeOwner, call, status } = await controlFixture();
  await writeOwner('one');
  const operationId = await stub().beginWrite('mail');
  expect((await call('schedules/pause', { releaseId: 'one' })).status).toBe(202);
  const { pauseId } = await status();
  for (let i = 0; i < 2; i++) {
    await evictDurableObject(stub());
    expect(
      (await call('recovery/reconcile-write', { releaseId: 'one', pauseId, operationId })).status,
    ).toBe(503);
    expect((await call('recovery/capture/begin', { releaseId: 'one', pauseId })).status).toBe(409);
  }
  expect((await status()).writes).toEqual({
    state: 'draining',
    active: 1,
    outstanding: [{ operationId, kind: 'mail' }],
  });
  expect(await env.DB.prepare('SELECT count(*) AS sends FROM client_emails').first('sends')).toBe(
    0,
  );
});
test('unreadable inventory or pause state keeps capture, resume and scheduled work closed', async () => {
  const { stub, call, writeOwner, status } = await controlFixture();
  await writeOwner('one');
  await call('schedules/pause', { releaseId: 'one' });
  const { pauseId } = await status();
  await writeOwner('one', pauseId);
  await runInDurableObject(stub(), async (_, state) => {
    await state.storage.put('write/unreadable', { kind: 'mail' });
  });
  for (const route of ['schedules/status', 'schedules/resume', 'recovery/capture/begin'])
    expect(
      (await call(route, route === 'schedules/status' ? undefined : { pauseId, releaseId: 'one' }))
        .status,
    ).toBe(503);
  await runInDurableObject(stub(), async (_, state) => {
    await state.storage.put('admission', 'corrupt');
  });
  await expect(scheduled(event('0 3 * * *'), env)).rejects.toThrow();
  expect((await env.RECOVERY.list()).objects).toHaveLength(0);
});

test('a pause with unreadable ownership or an unresolved run never acknowledges a drain', async () => {
  const { stub, call, writeOwner, status } = await controlFixture();
  const body = { releaseId: 'one' };
  await stub().writeRelease('release/studio/owner', null, 'unreadable');
  expect((await call('schedules/pause', body)).status).toBe(503);
  expect(await status()).toMatchObject({ state: 'running' });
  await writeOwner('one');
  await runInDurableObject(stub(), async (_, state) => {
    await state.storage.put('scheduled/outstanding', {
      runId: 'outstanding',
      state: 'active',
      cron: '0 3 * * *',
    });
  });
  await evictDurableObject(stub());
  expect((await call('schedules/pause', body)).status).toBe(202);
  const { pauseId } = await status();
  await writeOwner('one', pauseId);
  expect((await call('schedules/resume', { ...body, pauseId })).status).toBe(409);
  expect((await call('recovery/capture/begin', { ...body, pauseId })).status).toBe(409);
  expect(await status()).toMatchObject({ state: 'draining', active: 1, pauseId });
});

test('redelivery of the daily occurrence cannot create another backup after restart', async () => {
  const occurrence = event('0 3 * * *');
  await scheduled(occurrence, env);
  const before = await env.RECOVERY.list({ prefix: 'backups/' });
  expect(before.objects).toHaveLength(1);
  await evictDurableObject(env.SCHEDULED_OPERATIONS.getByName('recovery'));
  await scheduled(occurrence, env);
  expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects.map((o) => o.key)).toEqual(
    before.objects.map((o) => o.key),
  );
});

test('scheduled reconciliation cancels the queued worker before its delayed dispatch', async () => {
  const { stub, writeOwner, call } = await controlFixture();
  await writeOwner('one');
  let wake!: () => void;
  const wait = new Promise<void>((resolve) => {
    wake = resolve;
  });
  const calls: string[] = [];
  const current = stub();
  await runInDurableObject(current, async (instance) => {
    Reflect.set(instance, 'execute', async (cron: string) => {
      calls.push(cron);
      await wait;
    });
  });
  const first = current.run('0 3 * * *');
  const second = current.run('*/5 * * * *');
  try {
    expect((await call('schedules/pause', { releaseId: 'one' })).status).toBe(202);
    const { pauseId, scheduledRuns } = await (
      await call('schedules/status')
    ).json<{ pauseId: string; scheduledRuns: { runId: string; state: string }[] }>();
    const runId = scheduledRuns.find((row) => row.state === 'queued')!.runId;
    const body = { pauseId, releaseId: 'one', runId };
    for (let i = 0; i < 2; i++) {
      const response = await call('schedules/reconcile', body);
      expect.soft(response.status).toBe(200);
      expect.soft(await response.json()).toEqual({ runId, disposition: 'cancelled' });
    }
  } finally {
    wake();
    await Promise.all([first, second]);
  }
  expect(calls).toEqual(['0 3 * * *']);
});

test.each(['cleanup', 'ledger', 'media', 'backup'] as const)(
  'scheduled reconciliation after an interrupted %s write verifies the effect before draining',
  async (interruption) => {
    const { stub, writeOwner, status, call, planCapture, capture } = await controlFixture();
    const releaseId = 'interrupted';
    await writeOwner(releaseId);
    const mediaKey = 'images/' + '0'.repeat(26) + '/full';
    if (interruption === 'media')
      await env.MEDIA.put(mediaKey, 'orphan', {
        customMetadata: { createdAt: '2020-01-01T00:00:00.000Z' },
      });
    const cron = interruption === 'backup' ? '0 3 * * *' : '*/5 * * * *';
    const occurrence = Date.now();
    await runInDurableObject(stub(), async (instance) => {
      const local = Reflect.get(instance, 'env') as typeof env;
      const binding =
        interruption === 'cleanup' ? 'DB' : interruption === 'media' ? 'MEDIA' : 'RECOVERY';
      const method = binding === 'DB' ? 'batch' : binding === 'MEDIA' ? 'delete' : 'put';
      let lost = false;
      // Let the real provider commit, then discard its reply before the next effect.
      const provider = new Proxy(local[binding], {
        get(target, key) {
          const member = Reflect.get(target, key);
          if (key !== method) return typeof member === 'function' ? member.bind(target) : member;
          return async (...args: unknown[]) => {
            const result = await Reflect.apply(member, target, args);
            if (
              !lost &&
              (binding === 'DB' ||
                args[0] === mediaKey ||
                (interruption === 'ledger' && args[0] === 'client-deletion-ledger/head.json') ||
                (interruption === 'backup' && String(args[0]).startsWith('backups/')))
            ) {
              lost = true;
              throw Error('lost_reply');
            }
            return result;
          };
        },
      });
      Reflect.set(instance, 'env', { ...local, [binding]: provider });
      await expect(instance.run(cron, occurrence)).rejects.toThrow('maintenance_failed');
      expect(lost).toBe(true);
    });
    await evictDurableObject(stub());
    const pause = await call('schedules/pause', { releaseId });
    expect(pause.status).toBe(202);
    const { pauseId, scheduledRuns } = await pause.json<{
      pauseId: string;
      scheduledRuns: { runId: string }[];
    }>();
    const closure = { releaseId, pauseId };
    const runId = scheduledRuns[0]!.runId;
    const settle = () => call('schedules/reconcile', { ...closure, runId });
    expect((await call('recovery/capture/begin', closure)).status).toBe(409);
    if (interruption === 'backup') {
      const key = 'backups/' + runId + '.json';
      const object = (await env.RECOVERY.get(key))!;
      const contents = await object.text();
      const options = { customMetadata: object.customMetadata! };
      await env.RECOVERY.put(key, '{}', options);
      expect((await settle()).status).toBe(503);
      expect((await status()).active).toBe(1);
      await env.RECOVERY.put(key, contents, options);
    }
    const inventory = async () =>
      (await env.RECOVERY.list()).objects.map(({ key, version }) => [key, version]);
    const before = await inventory();
    if (interruption === 'media') expect(await env.MEDIA.head(mediaKey)).toBeNull();
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await settle();
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({ runId, disposition: 'cancelled' });
      await evictDurableObject(stub());
    }
    expect(await status()).toMatchObject({ state: 'paused', active: 0 });
    expect(await inventory()).toEqual(before);
    await planCapture(pauseId);
    await expect(capture(closure)).resolves.toMatchObject(closure);
    expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(
      interruption === 'backup' ? 2 : 1,
    );
  },
);

test('scheduled reconciliation fences later effects when a cleanup acknowledgement arrives after cancellation', async () => {
  const { stub, writeOwner, status } = await controlFixture();
  const releaseId = 'delayed';
  await writeOwner(releaseId);
  await runInDurableObject(stub(), async (instance) => {
    const local = Reflect.get(instance, 'env') as typeof env;
    let commit!: () => void, reply!: () => void;
    const committed = new Promise<void>((resolve) => {
      commit = resolve;
    });
    const response = new Promise<void>((resolve) => {
      reply = resolve;
    });
    const db = new Proxy(local.DB, {
      get(target, key) {
        const member = Reflect.get(target, key);
        if (key !== 'batch') return typeof member === 'function' ? member.bind(target) : member;
        return async (statements: D1PreparedStatement[]) => {
          const result = await target.batch(statements);
          commit();
          await response;
          return result;
        };
      },
    });
    Reflect.set(instance, 'env', { ...local, DB: db });
    const running = instance.run('0 3 * * *').catch(() => undefined);
    try {
      await Promise.race([committed, running]);
      const pause = await instance.control('studio', 'schedules/pause', true, { releaseId });
      if (!('scheduledRuns' in pause.body)) throw Error('missing run');
      const { pauseId, scheduledRuns } = pause.body;
      const runId = scheduledRuns[0]!.runId;
      const result = await instance.control('studio', 'schedules/reconcile', true, {
        releaseId,
        pauseId,
        runId,
      });
      expect(result.body).toEqual({ runId, disposition: 'cancelled' });
    } finally {
      reply();
      await running;
    }
  });
  expect(await status()).toMatchObject({ state: 'paused', active: 0 });
  expect((await env.RECOVERY.list()).objects.map((o) => o.key)).toEqual([
    'operations/maintenance.json',
  ]);
});

test('scheduled reconciliation cannot confuse the receipts of separate steps in the same daily run', async () => {
  await scheduled(event('0 3 * * *'), env);
  const objects = await env.RECOVERY.list({ include: ['customMetadata'] });
  const ids = objects.objects.map((row) => row.customMetadata?.operationId);
  ids.push(
    (await env.DB.prepare(
      "SELECT request_id FROM audit_events WHERE action='scheduled.write'",
    ).first<string>('request_id')) ?? undefined,
  );
  expect(ids.length).toBeGreaterThanOrEqual(5);
  expect(ids).not.toContain(undefined);
  expect(new Set(ids).size).toBe(ids.length);
});

test('scheduled reconciliation fences a delayed backup acknowledgement before history or health', async () => {
  const { stub, writeOwner, status } = await controlFixture();
  const releaseId = 'one';
  await writeOwner(releaseId);
  let release!: () => void, written!: () => void;
  const reply = new Promise<void>((resolve) => {
    release = resolve;
  });
  const backupWritten = new Promise<void>((resolve) => {
    written = resolve;
  });
  const runtime = { now: () => new Date(), fetch: async () => new Response('', { status: 503 }) };
  await runInDurableObject(stub(), async (instance) => {
    Reflect.set(instance, 'execute', (cron: string, step: StepJournal, runId: string) =>
      runScheduled(
        cron,
        env,
        runtime,
        (name, effect) =>
          step(name, async () => {
            const result = await effect();
            if (name === 'backup') {
              written();
              await reply;
            }
            return result;
          }),
        runId,
      ),
    );
    const running = instance.run('0 3 * * *', Date.now());
    try {
      await Promise.race([backupWritten, running]);
      const call = (route: string, payload: object) =>
        instance.control('studio', route, true, payload);
      const pause = await call('schedules/pause', { releaseId });
      expect(pause.status).toBe(202);
      if (!('scheduledRuns' in pause.body)) throw Error('missing snapshot');
      const { pauseId, scheduledRuns } = pause.body;
      const runId = scheduledRuns[0]!.runId;
      const body = { releaseId, pauseId, runId };
      expect((await call('schedules/reconcile', body)).body).toEqual({
        runId,
        disposition: 'cancelled',
      });
      expect((await call('recovery/capture/begin', { releaseId, pauseId })).status).toBe(200);
    } finally {
      release();
      await running;
    }
  });
  expect(await status()).toMatchObject({ state: 'paused', active: 0, captureState: 'held' });
  expect(await env.RECOVERY.get('health/latest.json')).toBeNull();
  expect(
    await env.DB.prepare("SELECT 1 FROM audit_events WHERE action='scheduled.history'").first(),
  ).toBeNull();
  expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(1);
});

test.each(['0 3 * * *', '*/5 * * * *'])(
  'scheduled reconciliation after restart refuses unknown %s effects and unrelated prior results',
  async (cron) => {
    const { stub, writeOwner, call, status, reader } = await controlFixture();
    await writeOwner('one');
    const runId = crypto.randomUUID();
    const inject = async (steps: object) =>
      runInDurableObject(stub(), async (_, state) => {
        await state.storage.put('scheduled/' + runId, {
          runId,
          state: 'active',
          cron,
          occurrence: Date.now(),
          ...steps,
        });
      });
    await inject({ step: 'maintenance', completed: [] });
    await evictDurableObject(stub());
    const releaseId = 'one';
    expect((await call('schedules/pause', { releaseId })).status).toBe(202);
    const { pauseId } = await status();
    const body = { releaseId, pauseId, runId };
    const path = 'schedules/reconcile';
    expect((await call(path, body, reader)).status).toBe(403);
    expect((await call(path, { ...body, pauseId: 'stale' })).status).toBe(409);
    expect((await call(path, body)).status).toBe(503);
    const completed =
      cron === '0 3 * * *' ? ['maintenance', 'backup', 'history', 'health'] : ['maintenance'];
    const backup = cron === '0 3 * * *' ? await createBackup(env, new Date()) : undefined;
    if (backup) {
      await inject({
        step: null,
        completed,
        backup: backup.replace(/[^/]+\.json$/, '0'.repeat(26) + '.json'),
      });
      expect((await call(path, body)).status).toBe(503);
    }
    await inject({ step: null, completed, backup });
    await evictDurableObject(stub());
    expect((await call(path, body)).status).toBe(503);
    expect(await status()).toMatchObject({ active: 1, state: 'draining' });
    expect((await call('recovery/capture/begin', { releaseId, pauseId })).status).toBe(409);
  },
);

test.each([
  ['*/5 * * * *', 'maintenance', 'completed'],
  ['0 3 * * *', 'backup', 'cancelled'],
  ['0 3 * * *', 'history', 'cancelled'],
  ['0 3 * * *', 'health', 'completed'],
] as const)(
  'scheduled reconciliation settles %s after losing the %s result without repeating it',
  async (cron, interrupt, disposition) => {
    const { stub, writeOwner, call, status } = await controlFixture();
    const releaseId = 'one';
    await writeOwner(releaseId);
    const occurrence = Date.now();
    const runtime = {
      now: () => new Date(occurrence),
      fetch: async () => new Response('', { status: 503 }),
    };
    await runInDurableObject(stub(), async (instance) => {
      const execute = async (name: string, step: StepJournal, runId: string) =>
        runScheduled(
          name,
          env,
          runtime,
          (label, effect) =>
            step(label, async () => {
              const result = await effect();
              if (label === interrupt) throw Error('lost_acknowledgement');
              return result;
            }),
          runId,
        );
      Reflect.set(instance, 'execute', execute);
      await expect(instance.run(cron, occurrence)).rejects.toThrow('maintenance_failed');
    });
    await evictDurableObject(stub());
    const pause = await call('schedules/pause', { releaseId });
    expect(pause.status).toBe(202);
    const { pauseId, scheduledRuns } = await pause.json<{
      pauseId: string;
      scheduledRuns: { runId: string }[];
    }>();
    const runId = scheduledRuns[0]!.runId;
    const body = { releaseId, pauseId, runId };
    const objects = async () =>
      (await env.RECOVERY.list()).objects.map(({ key, version }) => [key, version]);
    const before = await objects();
    if (cron === '0 3 * * *') {
      expect(before.filter(([key]) => key!.startsWith('backups/'))).toEqual([
        ['backups/' + runId + '.json', expect.any(String)],
      ]);
    }
    for (let i = 0; i < 2; i++) {
      const settled = await call('schedules/reconcile', body);
      expect(settled.status).toBe(200);
      expect(await settled.json()).toEqual({ runId, disposition });
      await evictDurableObject(stub());
    }
    expect(await status()).toMatchObject({ active: 0, state: 'paused' });
    expect((await call('recovery/capture/begin', { releaseId, pauseId })).status).toBe(200);
    expect(await objects()).toEqual(before);
  },
);

test.each(['off', 'on'] as const)(
  'private %s probe uses normal owner activity and sends no mail after resume',
  async (mode) => {
    const f = await clientSessionFixture();
    const clientId = await f.owner.client();
    const { call, status, writeOwner } = await controlFixture({
      version: 'deployed-api',
      enabled: String(mode === 'on'),
    });
    const releaseId = 'release';
    await writeOwner(releaseId, undefined, mode);
    await call('schedules/pause', { releaseId });
    const { pauseId } = await status();
    const bindings = {
      ...f.owner.bindings,
      RELEASE_TARGET: 'studio',
      SESSION_SHARING_ENABLED: String(mode === 'on'),
    };
    const app = createApp(f.runtime);
    const before = await env.DB.prepare('SELECT last_seen_at FROM sessions').first<string>(
      'last_seen_at',
    );
    f.advanceTo(1000);
    let signedIn = true;
    const send = (path: string, method: string, data?: object) => {
      const owner = path.startsWith('/admin/');
      const request = new Request('https://api.example.invalid' + path, {
        method,
        headers: owner && signedIn ? f.owner.headers : { 'Content-Type': 'application/json' },
        ...(data && { body: JSON.stringify(data) }),
      });
      return withWriteAdmission(request, bindings, (b) => app.request(request, {}, b));
    };
    const measure = async () => ({
      lastSeen: await env.DB.prepare('SELECT last_seen_at FROM sessions').first<string>(
        'last_seen_at',
      ),
      issued: await env.DB.prepare('SELECT count(*) n FROM client_session_codes').first<number>(
        'n',
      ),
      sent: f.mail.length,
    });
    const probe = () =>
      probeSharing({ clientId, webOrigin: bindings.WEB_ORIGIN, mode, send, measure });
    await expect(probe()).rejects.toThrow();
    await writeOwner(releaseId, pauseId, mode);
    expect((await call('schedules/resume', { releaseId, pauseId })).status).toBe(200);
    expect(await status()).toMatchObject({ state: 'running', writes: { state: 'open' } });
    signedIn = false;
    await expect(probe()).rejects.toThrow();
    expect((await measure()).lastSeen).toBe(before);
    signedIn = true;
    const observed = await probe();
    expect(observed).toMatchObject({
      ownerActivity: true,
      issued: 0,
      sent: 0,
      ...(mode === 'off'
        ? { owner: 'session_sharing_off', clients: Array(4).fill('not_available') }
        : { shared: true, view: 'verification_required', revoked: 'not_available' }),
    });
    expect((await measure()).lastSeen).not.toBe(before);
    expect(await f.owner.links(clientId)).toBe(0);
    expect(f.mail).toHaveLength(0);
  },
);

test.each(['lost reply', 'wrong origin', 'invalid response', 'lost revocation', 'stale edit'])(
  'the private sharing probe leaves no synthetic link after %s',
  async (failure) => {
    const f = await clientSessionFixture();
    const clientId = await f.owner.client();
    let writes = 0;
    const run = () =>
      probeSharing({
        clientId,
        mode: 'on',
        webOrigin: f.owner.bindings.WEB_ORIGIN,
        measure: async () => ({
          lastSeen: new Date(1000 * writes).toISOString(),
          issued: 0,
          sent: f.mail.length,
        }),
        send: async (path, method, body) => {
          if (method === 'PUT' && ++writes === 1 && failure === 'stale edit') {
            await f.owner.share(clientId, await f.owner.read(clientId));
          }
          const response = await f.owner.request(
            path,
            method,
            body,
            path.startsWith('/admin/')
              ? f.owner.headers
              : { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.11' },
          );
          if (method !== 'PUT') return response;
          if (writes === 2 && failure === 'lost revocation') throw Error('lost revoke');
          if (writes !== 1) return response;
          if (failure === 'lost reply') throw Error('lost share');
          if (failure === 'invalid response') return Response.json({});
          if (failure === 'wrong origin') {
            const value = await response.json<{ shareUrl: string }>();
            value.shareUrl = 'https://different.example.invalid' + new URL(value.shareUrl).pathname;
            return Response.json(value);
          }
          return response;
        },
      });
    await expect(run()).rejects.toThrow();
    const conflict = failure === 'stale edit';
    expect(await f.owner.links(clientId)).toBe(conflict ? 1 : 0);
    expect(writes).toBe(conflict ? 1 : 2);
    expect(f.mail).toHaveLength(0);
  },
);

test.each(['controls', 'runner'])(
  'protected rotation binds the archived API to the new generation and verifies recovery under closure through %s',
  async (path) => {
    const f = await clientSessionFixture();
    const share = await f.open();
    const outgoing = await sessionGeneration(env);
    const auth = crypto.randomUUID();
    const approved = await sessionGeneration({ ...env, AUTH_KEY: auth });
    const starting = { apiVersion: crypto.randomUUID(), webVersion: crypto.randomUUID() };
    const prior = {
      ...starting,
      api: '1'.repeat(64),
      web: '2'.repeat(64),
      assets: '3'.repeat(64),
      sharingMode: 'on' as const,
    };
    const target = 'studio',
      releaseId = 'rotate-private',
      key = 'release/studio/owner';
    const plan: ReleaseIntent = {
      target,
      releaseId,
      operation: 'promote',
      schema: '0004',
      signingGeneration: approved,
      starting,
      intended: {
        ...prior,
        api: '4'.repeat(64),
        apiVersion: 'pending-api',
        webVersion: 'pending-web',
      },
    };
    const at = new Date().toISOString();
    let ops = await controlFixture({
      version: starting.apiVersion,
      enabled: 'true',
      delivery: prior.api,
    });
    const old = {
      intent: { ...plan, releaseId: 'old', signingGeneration: outgoing, intended: prior },
      phase: 'finished',
      pending: null,
      openedAt: at,
      finished: { at, result: { ...starting, api: true, web: true } },
      signing: { approved: outgoing, retired: [] },
    };
    await trialStore(env.RECOVERY).write(
      key,
      null,
      JSON.stringify({ coordinator: true, target, releaseId: 'old' }),
    );
    await ops.stub().writeRelease(key, null, JSON.stringify(old));
    const base = { releaseId, plan, prior, scope: 'c'.repeat(64) };
    if (path === 'runner') {
      const active = { ...starting };
      let blocked = false;
      let descriptionsValid = false;
      const effects: string[] = [];
      const versions = new Map<string, string>();
      const losses = new Set([
        'upload-api',
        'block',
        'release/retire',
        'deploy-api',
        'deploy-web',
        'recover-web',
        'recover-api',
      ]);
      const interrupt = (step: string) => {
        effects.push(step);
        if (losses.delete(step)) throw Error('interrupted ' + step);
      };
      const run = (mode: 'deploy' | 'recover' = 'deploy') =>
        rotateDeployment(base, mode, {
          inspect: async () => ({ ...active, schema: '0004', crons: ['0 3 * * *', '*/5 * * * *'] }),
          descriptions: async (serving, pauseId) => {
            expect(blocked).toBe(true);
            expect((await ops.status()).pauseId).toBe(pauseId);
            if (!descriptionsValid) throw Error('description conflict');
            expect(serving.api).toBe(
              effects.includes('deploy-web') ? prior.api : plan.intended.api,
            );
          },
          control: async (route, body) => {
            const result = await ops.call(route, body);
            if (route === 'release/retire') interrupt(route);
            return result;
          },
          block: async () => {
            blocked = true;
            interrupt('block');
          },
          verifyBlock: async () => {
            expect(blocked).toBe(true);
          },
          upload: async (service, tag) => {
            expect(versions.has(tag)).toBe(false);
            const version = crypto.randomUUID();
            versions.set(tag, version);
            interrupt('upload-' + service);
            return version;
          },
          lookup: async (_, tag) => versions.get(tag)!,
          capture: (intent, pause) =>
            captureInstallation(
              intent,
              pause,
              ops.call,
              {
                CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
                D1_DATABASE_ID: crypto.randomUUID(),
                CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
              },
              async () => Response.json({ success: true, result: { bookmark: 'native' } }),
            ),
          deploy: async (version) => {
            active.apiVersion = version;
            ops = await controlFixture({
              version,
              enabled: 'true',
              auth,
              delivery: effects.includes('deploy-api') ? prior.api : plan.intended.api,
            });
            interrupt(effects.includes('deploy-api') ? 'recover-api' : 'deploy-api');
          },
          deployWeb: async (version) => {
            active.webVersion = version;
            interrupt(version === starting.webVersion ? 'recover-web' : 'deploy-web');
          },
        });
      await expect(run('recover')).rejects.toThrow();
      expect(effects).toEqual([]);
      for (const step of [...losses].slice(0, -2)) {
        if (step === 'release/retire') {
          await expect(run()).rejects.toThrow('description conflict');
          expect((await f.owner.read(share.id)).linkState).toBe('shared');
          descriptionsValid = true;
        }
        await expect(run()).rejects.toThrow('interrupted ' + step);
        await evictDurableObject(ops.stub());
      }
      expect(await run()).toMatchObject({ ...active, phase: 'deploy-web' });
      await expect(run('recover')).rejects.toThrow('interrupted recover-web');
      await evictDurableObject(ops.stub());
      await expect(run('recover')).rejects.toThrow('interrupted recover-api');
      await evictDurableObject(ops.stub());
      expect(await run('recover')).toMatchObject({ ...active, phase: 'rollback' });
      expect(active.webVersion).toBe(starting.webVersion);
      expect(active.apiVersion).not.toBe(starting.apiVersion);
      expect(effects).toEqual([
        'upload-api',
        'upload-web',
        'upload-recovery',
        'block',
        'release/retire',
        'deploy-api',
        'deploy-web',
        'recover-web',
        'recover-api',
      ]);
      expect(await ops.status()).toMatchObject({ state: 'paused', writes: { state: 'closed' } });
      expect((await f.owner.read(share.id)).linkState).toBe('replacement_required');
      return;
    }
    const call = (action: string, fields: object = {}, token?: string) =>
      ops.call('release/rotation', { ...base, action, ...fields }, token);
    expect((await call('claim', {}, ops.reader)).status).toBe(403);
    expect((await call('claim', { prior: { ...prior, api: plan.intended.api } })).status).toBe(409);
    const verified = await ops.stub().readRelease(key);
    const stale = await controlFixture({
      version: starting.apiVersion,
      enabled: 'true',
      delivery: plan.intended.api,
    });
    const rejected = await stale.call('release/rotation', { ...base, action: 'claim' });
    expect(rejected.status).toBe(409);
    expect(await ops.stub().readRelease(key)).toEqual(verified);
    expect((await call('claim')).status).toBe(200);
    expect((await call('claim', { scope: 'b'.repeat(64) })).status).toBe(409);
    expect((await call('claim', { plan: { ...plan, signingGeneration: outgoing } })).status).toBe(
      409,
    );
    const invoke = async (action: string, extra: object = {}) => {
      const res = await call(action, extra);
      expect(res.status).toBe(200);
      return res.json<{
        tag: string;
        upload: boolean;
        pending: { token: string };
        phase: string;
      }>();
    };
    expect((await call('begin', { effect: 'block' })).status).toBe(409);
    const ids = {
      api: crypto.randomUUID(),
      web: crypto.randomUUID(),
      recovery: crypto.randomUUID(),
    };
    for (const service of ['api', 'web', 'recovery'] as const) {
      const { tag, upload } = await invoke('reserve', { service });
      expect(upload).toBe(true);
      await evictDurableObject(ops.stub());
      expect(await invoke('reserve', { service })).toMatchObject({ tag, upload: false });
      const bind = { service, tag, version: ids[service] };
      expect((await call('bind', { ...bind, version: starting.apiVersion })).status).toBe(409);
      await invoke('bind', bind);
    }
    const begin = async (effect: string) => (await invoke('begin', { effect })).pending.token;
    const complete = (effect: string, token: string) => invoke('complete', { effect, token });
    await complete('block', await begin('block'));
    await ops.call('schedules/pause', { releaseId });
    const { pauseId } = await ops.status();
    const bound = {
      ...plan,
      intended: { ...plan.intended, apiVersion: ids.api, webVersion: ids.web },
    } as ReleaseIntent;
    await captureInstallation(
      bound,
      pauseId,
      ops.call,
      {
        CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
        D1_DATABASE_ID: crypto.randomUUID(),
        CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
      },
      async () => Response.json({ success: true, result: { bookmark: 'native' } }),
    );
    expect((await call('begin', { effect: 'deploy-api' })).status).toBe(409);
    for (let i = 0; i < 2; i++) {
      const res = await ops.call('release/retire', { releaseId, pauseId });
      expect(res.status).toBe(200);
      await evictDurableObject(ops.stub());
    }
    expect((await f.owner.read(share.id)).linkState).toBe('replacement_required');
    const deploying = await begin('deploy-api');
    expect((await call('complete', { effect: 'deploy-api', token: deploying })).status).toBe(409);
    ops = await controlFixture({
      version: ids.api,
      enabled: 'true',
      auth,
      delivery: plan.intended.api,
    });
    await complete('deploy-api', deploying);
    await complete('deploy-web', await begin('deploy-web'));
    await complete('recover-web', await begin('recover-web'));
    const token = await begin('rollback');
    const receipt = { effect: 'rollback', token };
    for (const [version, signing] of [
      [starting.apiVersion, auth],
      [ids.recovery, env.AUTH_KEY],
    ] as const) {
      ops = await controlFixture({ version, enabled: 'true', auth: signing, delivery: prior.api });
      expect((await call('complete', receipt)).status).toBe(409);
    }
    ops = await controlFixture({
      version: ids.recovery,
      enabled: 'true',
      auth,
      delivery: plan.intended.api,
    });
    expect((await call('complete', receipt)).status).toBe(409);
    ops = await controlFixture({
      version: ids.recovery,
      enabled: 'true',
      auth,
      delivery: prior.api,
    });
    expect((await invoke('complete', receipt)).phase).toBe('rollback');
    const final = JSON.parse((await ops.stub().readRelease(key))!.value);
    expect(final.recovery).toMatchObject({
      pair: { ...prior, apiVersion: ids.recovery },
      signingGeneration: approved,
      strategy: 'code',
      sourcePauseId: pauseId,
    });
    expect(final.signing).toEqual({ approved, retired: [outgoing] });
    expect(JSON.stringify(final)).not.toContain(auth);
    expect((await ops.call('schedules/resume', { releaseId, pauseId })).status).toBe(409);
    expect(await ops.status()).toMatchObject({ state: 'paused', writes: { state: 'closed' } });
  },
);

test('a signing rotation interrupted before retirement blocks resume and rejects a retired rollback binding', async () => {
  const f = await clientSessionFixture();
  const one = await f.open('first@example.invalid');
  const two = await f.open('second@example.invalid');
  const outgoing = await sessionGeneration(f.owner.bindings);
  const replacement = { ...f.owner.bindings, AUTH_KEY: crypto.randomUUID() };
  const approved = await sessionGeneration(replacement);
  const grants = [];
  for (const share of [one, two])
    grants.push(await f.redeem(share.token, await f.issue(share.token)));
  f.advanceTo(61000);
  await f.issue(one.token);
  const code = await f.issue(two.token);
  const mail = f.mail.length;
  const releaseId = 'rotate',
    key = 'release/studio/owner';
  const { call, status, stub, writeOwner, reader, planCapture, capture } = await controlFixture();
  await writeOwner(releaseId);
  expect((await call('schedules/pause', { releaseId })).status).toBe(200);
  const { pauseId } = await status();
  const closure = { releaseId, pauseId };
  await planCapture(pauseId);
  await capture(closure);
  const record = async () => JSON.parse((await stub().readRelease(key))!.value);
  const write = async (value: object) => {
    const previous = (await stub().readRelease(key))!;
    expect(await stub().writeRelease(key, previous.version, JSON.stringify(value))).toBe(true);
  };
  const candidate = { apiVersion: 'deployed-api', sharingMode: 'on' };
  await write({
    intent: {
      target: 'studio',
      releaseId,
      schema: '0004',
      intended: candidate,
      starting: { apiVersion: 'deployed-api' },
      signingGeneration: approved,
    },
    previousGeneration: outgoing,
    phase: 'capture',
    capture: (await record()).capture,
    writeResume: closure,
    signing: { approved, retired: [outgoing], pending: outgoing },
  });
  const resume = 'schedules/resume';
  const retire = 'release/retire';
  await evictDurableObject(stub());
  expect.soft((await call(resume, closure)).status).toBe(409);
  expect.soft((await call(retire, closure, reader)).status).toBe(403);
  expect.soft((await call(retire, { ...closure, releaseId: 'other' })).status).toBe(409);
  for (const options of [
    { version: 'unrelated', enabled: 'true' },
    { version: 'deployed-api', enabled: 'true', auth: replacement.AUTH_KEY },
  ]) {
    const wrong = await controlFixture(options);
    expect.soft((await wrong.call(retire, closure)).status).toBe(409);
  }
  expect.soft((await record()).signing.pending).toBe(outgoing);
  expect.soft((await call(retire, closure)).status).toBe(200);
  const inventory = () =>
    env.DB.prepare(
      `SELECT (SELECT count(*) FROM client_session_links WHERE retired_at IS NULL) active,
    (SELECT count(*) FROM client_session_links WHERE retired_at IS NOT NULL) retired,
    (SELECT count(*) FROM client_session_codes) codes,(SELECT count(*) FROM client_session_grants) grants`,
    ).first();
  expect(await inventory()).toEqual({ active: 0, retired: 2, codes: 0, grants: 0 });
  const revisions = async () =>
    (await env.DB.prepare('SELECT sharing_revision FROM clients ORDER BY id').all()).results;
  const after = await revisions();
  await evictDurableObject(stub());
  expect((await call(retire, closure)).status).toBe(200);
  expect(await revisions()).toEqual(after);
  const saved = await record();
  expect(saved.signing).toEqual({ approved, retired: [outgoing] });
  await write({
    ...saved,
    phase: 'rollback',
    recovery: { pair: { ...candidate, apiVersion: 'recovered' } },
  });
  for (const [auth, expected] of [
    [env.AUTH_KEY, 409],
    ['', 503],
    [replacement.AUTH_KEY, 200],
  ] as const) {
    const runtime = await controlFixture({ version: 'recovered', enabled: 'true', auth });
    expect((await runtime.call(resume, closure)).status).toBe(expected);
    expect((await status()).writes.state).toBe(expected === 200 ? 'open' : 'closed');
  }
  f.owner.bindings.AUTH_KEY = replacement.AUTH_KEY;
  expect((await f.owner.read(one.id)).linkState).toBe('replacement_required');
  const fresh = await f.owner.client('replacement@example.invalid');
  const retired = { token: two.token, code, rememberedAccess: grants[1]!.rememberedAccess };
  const routes: string[] = [];
  const probe = (inputs: typeof retired, stale = false) =>
    probeSharing({
      mode: 'on',
      webOrigin: f.owner.bindings.WEB_ORIGIN,
      clientId: fresh,
      retired: inputs,
      send: async (path, method, body) => {
        routes.push(path);
        if (stale && path === '/client-session/verify')
          return Response.json({ status: 'verified' });
        return f.owner.request(
          path,
          method,
          body,
          path.startsWith('/admin/')
            ? f.owner.headers
            : { 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.11' },
        );
      },
      measure: async () => ({
        lastSeen: await env.DB.prepare('SELECT last_seen_at FROM sessions').first<string>(
          'last_seen_at',
        ),
        issued: await env.DB.prepare(
          'SELECT count(*) AS n FROM client_session_codes',
        ).first<number>('n'),
        sent: f.mail.length,
      }),
    });
  f.advanceTo(62000);
  await expect.soft(probe({ ...retired, code: '' })).rejects.toThrow();
  expect.soft(routes).toEqual([]);
  await expect.soft(probe(retired, true)).rejects.toThrow();
  expect.soft(routes.some((path) => path.startsWith('/admin/'))).toBe(false);
  routes.length = 0;
  f.advanceTo(63000);
  const result = await probe(retired);
  expect(result).toMatchObject({
    retired: { link: 'not_available', code: 'not_available', grant: 'not_available' },
    shared: true,
    view: 'verification_required',
    revoked: 'not_available',
    issued: 0,
    sent: 0,
  });
  expect(routes.slice(0, 3)).toEqual([
    '/client-session/view',
    '/client-session/verify',
    '/client-session/view',
  ]);
  for (const value of Object.values(retired))
    expect(JSON.stringify(result).includes(value)).toBe(false);
  expect(await f.owner.links(fresh)).toBe(0);
  expect(f.mail).toHaveLength(mail);
});

test('missing, obsolete and unreadable resume markers leave both admissions paused after eviction', async () => {
  const { stub, call, status, writeOwner } = await controlFixture();
  const releaseId = 'one',
    key = 'release/studio/owner';
  await writeOwner(releaseId);
  await call('schedules/pause', { releaseId });
  const { pauseId } = await status();
  for (const [writeResume, code] of [
    [undefined, 409],
    [{ releaseId, pauseId: 'old' }, 409],
    [{ releaseId: 'old', pauseId }, 409],
    ['unreadable', 503],
  ] as const) {
    const row = (await stub().readRelease(key))!;
    await stub().writeRelease(
      key,
      row.version,
      JSON.stringify({ ...JSON.parse(row.value), writeResume }),
    );
    await evictDurableObject(stub());
    expect((await call('schedules/resume', { releaseId, pauseId })).status).toBe(code);
    expect(await status()).toMatchObject({
      state: 'paused',
      pauseId,
      writes: { state: 'closed', active: 0 },
    });
    expect(await stub().beginWrite('settings')).toBeNull();
    for (const cron of ['0 3 * * *', '*/5 * * * *']) await scheduled(event(cron), env);
    expect((await env.RECOVERY.list()).objects).toHaveLength(0);
  }
});
