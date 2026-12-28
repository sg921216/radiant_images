import {
  bytes,
  variants,
  seedPublication,
  capturedPhoto,
  insertFixtureRow,
} from './helpers/recovery-publication';
import { applyD1Migrations, reset, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { sessionGeneration } from '../src/services/sessionShare';
import { controlFixture } from './helpers/release';
import { captureRecovery } from '../../../scripts/release-capture';
import {
  ReleaseOwner,
  type ReleaseIntent,
  type ReleaseStore,
} from '../../../scripts/release-owner';
import { trialStore } from '../../../scripts/live-mail-trial-store';
import { env } from 'cloudflare:workers';
import type { PricingRevision } from '@radiant/shared';
import { defaultDescriptions } from '@radiant/shared';
import { expect, onTestFinished, test, vi } from 'vitest';
import { parse } from 'yaml';
import { createSyntheticHarness } from '../../../e2e/worker';
import publication from '../../../e2e/fixtures/recovered-publication.json';
import contractSource from '../../../specs/002-radiant-images-v1-intent/contracts/openapi.yaml?raw';
import rehearsal from '../../../scripts/cloudflare-recovery-rehearsal/worker';
import { createApp as createApi } from '../src';
import { seedLocalDatabase } from '../src/db/seedData';
import { createBackup, reopenAfterRestore, restoreBackup } from '../src/services/backup';
import { deleteClient } from '../src/services/clientDeletion';
import { sha256 } from '../src/services/crypto';
import { deleteImage, imageKeys } from '../src/services/images';
import { redeemGrant } from '../src/services/session';
import { createApp } from './helpers/app';
import { assertContract, type ContractDocument } from './helpers/contracts';
import { ownerHeaders } from './helpers/owner';
import {
  recoveryClientId,
  recoveryKey,
  recoverySnapshot,
  putRecoverySnapshot,
  recoveryTime,
  publicationSections,
} from './helpers/recovery-copy';

const publicationContract = parse(contractSource) as ContractDocument;
test.each(['normal', 'cancelled', 'lost reply'])(
  'the selected owner date edit stays uncommitted until the tester releases it once (%s)',
  async (outcome) => {
    const legacy = (
      await env.DB.prepare('PRAGMA table_info(clients)').all<{ name: string }>()
    ).results.some(({ name }) => name === 'shoot_type');
    await seedLocalDatabase(env.DB, true, legacy ? '001' : 'V1');
    const harness = createSyntheticHarness();
    const ops = await controlFixture();
    const releaseId = 'one';
    await ops.writeOwner(releaseId);
    let dropCompletion = false;
    const source = env.SCHEDULED_OPERATIONS;
    const local = {
      ...env,
      SCHEDULED_OPERATIONS: new Proxy(source, {
        get(target, key) {
          if (key !== 'getByName') return Reflect.get(target, key);
          return (name: string) =>
            dropCompletion
              ? {
                  finishWrite: async () => {
                    throw Error('completion lost');
                  },
                }
              : source.getByName(name);
        },
      }),
      RELEASE_TARGET: 'studio',
      WEB_ORIGIN: 'http://127.0.0.1:4173',
      API_ORIGIN: 'http://127.0.0.1:8787',
    };
    const headers = await ownerHeaders(local);
    const id = crypto.randomUUID();
    const call = (path: string, init: RequestInit) =>
      harness.fetch(new Request(local.API_ORIGIN + path, init), local);
    const control = (action: string, operationId: string = id) =>
      call('/__test/write-barrier/' + action, {
        method: 'POST',
        headers: { 'X-Synthetic-Test': 'local-only', 'Content-Type': 'application/json' },
        body: JSON.stringify({ operationId }),
      });
    const original = '2027-01-02',
      changed = '2027-01-03';
    async function fixture(firstName: string) {
      const input = {
        firstName,
        lastName: 'Example',
        email: 'portrait@example.invalid',
        sessionDate: original,
        ...(legacy ? { shootType: 'family' } : { sessionTypeId: '01K00000000000000000000003' }),
      };
      const created = await call('/admin/clients', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
      expect(created.status).toBe(201);
      const { id: client } = await created.json<{ id: string }>();
      const path = '/admin/clients/' + client;
      const read = async () => {
        const response = await call(path, { headers });
        expect(response.status).toBe(200);
        return response.json<{ sessionDate: string; sharingRevision?: string }>();
      };
      const { sharingRevision } = await read();
      const edit = (selected?: string) =>
        call(path, {
          method: 'PUT',
          headers: { ...headers, ...(selected ? { 'X-Rehearsal-Operation': selected } : {}) },
          body: JSON.stringify({
            ...input,
            sessionDate: changed,
            expectedRevision: sharingRevision,
          }),
        });
      return { read, edit, client };
    }
    const selected = await fixture('Selected'),
      independent = await fixture('Independent');
    const arm = await control('hold');
    let pauseId = '';
    const backup = vi.fn(async () => {
      await ops.writeOwner(releaseId, pauseId);
      await evictDurableObject(ops.stub());
      expect((await ops.call('schedules/resume', { releaseId, pauseId })).status).toBe(409);
      await ops.writeOwner(releaseId);
      await ops.planCapture(pauseId);
      const result = await ops.call('recovery/capture/copy', { releaseId, pauseId });
      expect(result.status).toBe(200);
      return (await result.json<{ backup: string }>()).backup;
    });
    const bookmark = vi.fn(async () => 'synthetic-bookmark');
    const capturePoint = () =>
      captureRecovery({ releaseId, pauseId }, ops.call, {
        backup,
        bookmark,
        verify: async (backup, bookmark) =>
          (await ops.call('recovery/capture/verify', { releaseId, pauseId, backup, bookmark })).ok,
      });
    let operationId = '';
    const reconcile = (closure = pauseId, token?: string) =>
      ops.call('recovery/reconcile-write', { releaseId, pauseId: closure, operationId }, token);
    let acknowledged = false;
    const saving = selected.edit(id).then((response) => {
      acknowledged = response.ok;
      return response;
    });
    try {
      await expect
        .poll(async () => acknowledged || (await control('held')).status === 204)
        .toBe(true);
      expect((await selected.read()).sessionDate, 'date visible before release').toBe(original);
      expect(arm.status).toBe(204);
      expect((await control('release', crypto.randomUUID())).status).toBe(409);
      expect((await independent.edit()).status).toBe(200);
      expect((await independent.read()).sessionDate).toBe(changed);
      expect((await selected.read()).sessionDate).toBe(original);
      expect((await ops.call('schedules/pause', { releaseId })).status).toBe(202);
      pauseId = (await ops.status()).pauseId;
      expect(await ops.status()).toMatchObject({
        pauseId,
        state: 'paused',
        active: 0,
        queued: 0,
        writes: { state: 'draining', active: 1, outstanding: [{ kind: 'client-edit' }] },
      });
      expect((await independent.edit()).status).toBe(503);
      await evictDurableObject(ops.stub());
      operationId = (await ops.status()).writes.outstanding![0]!.operationId;
      expect((await ops.status(ops.reader)).writes).not.toHaveProperty('outstanding');
      expect((await ops.call('recovery/capture/begin', { releaseId, pauseId })).status).toBe(409);
      await expect(capturePoint()).rejects.toThrow();
      expect(backup).not.toHaveBeenCalled();
      expect(bookmark).not.toHaveBeenCalled();
      expect((await env.RECOVERY.list({ prefix: 'backups/' })).objects).toHaveLength(0);
      if (outcome === 'cancelled') {
        expect((await reconcile('stale')).status).toBe(409);
        expect((await reconcile(pauseId, ops.reader)).status).toBe(403);
        expect((await reconcile()).status).toBe(200);
      }
      dropCompletion = outcome === 'lost reply';
    } finally {
      await control('release');
    }
    if (outcome === 'lost reply') {
      await expect(saving).rejects.toThrow('completion lost');
      dropCompletion = false;
      await evictDurableObject(ops.stub());
      expect((await ops.status()).writes.outstanding).toEqual([
        { operationId, kind: 'client-edit' },
      ]);
    } else {
      const reply = await saving;
      if (outcome === 'cancelled') expect(reply.ok).toBe(false);
      else {
        expect(reply.status).toBe(200);
        expect((await reply.json<{ sessionDate: string }>()).sessionDate).toBe(changed);
        expect(reply.headers.get('X-Request-Id')).toBe(operationId);
      }
    }
    if (outcome !== 'normal') {
      for (let attempt = 0; attempt < 2; attempt++) {
        const settled = await reconcile();
        expect(settled.status).toBe(200);
        expect(await settled.json()).toEqual({
          operationId,
          disposition: outcome === 'cancelled' ? 'cancelled' : 'completed',
        });
      }
    }
    expect(await ops.status()).toMatchObject({
      pauseId,
      writes: { state: 'closed', active: 0, outstanding: [] },
    });
    const capture = (action: string, closure = pauseId, token?: string) =>
      ops.call('recovery/capture/' + action, { releaseId, pauseId: closure }, token);
    expect((await capture('begin', 'stale')).status).toBe(409);
    expect((await capture('begin', pauseId, ops.reader)).status).toBe(403);
    expect((await capture('finish')).status).toBe(409);
    const { backup: point } = await capturePoint();
    await expect(capturePoint()).rejects.toThrow();
    expect(backup).toHaveBeenCalledTimes(1);
    expect(bookmark).toHaveBeenCalledTimes(1);
    const saved = await (await env.RECOVERY.get(point))!.json<{
      snapshot: { tables: { clients: unknown[] } };
    }>();
    const expectedDate = outcome === 'cancelled' ? original : changed;
    expect(saved.snapshot.tables.clients).toContainEqual(
      expect.objectContaining({ id: selected.client, session_date: expectedDate }),
    );
    expect((await capture('finish')).status).toBe(200);
    expect((await capture('finish')).status).toBe(200);
    await ops.writeOwner(releaseId, pauseId);
    expect((await ops.call('schedules/resume', { releaseId, pauseId })).status).toBe(200);
    expect((await selected.read()).sessionDate).toBe(expectedDate);
    expect((await control('release')).status).toBe(409);
    const audits = await env.DB.prepare(
      'SELECT id,request_id,outcome FROM audit_events WHERE request_id=?',
    )
      .bind(operationId)
      .all();
    expect(audits.results).toEqual([
      {
        id: operationId,
        request_id: operationId,
        outcome: outcome === 'cancelled' ? 'error' : 'ok',
      },
    ]);
  },
  // This rehearsal spans two owner edits, coordinator eviction, a verified
  // backup and resume. Keep the barrier's own polling deadline independent.
  20_000,
);

test.each([
  { build: '001', version: 1, permission: 'withdrawn' },
  { build: '001', version: 1, permission: 'withdrawn', bookmark: true },
  { build: 'V1', version: 1, permission: 'withdrawn' },
  { build: 'V1', version: 2, permission: 'withdrawn' },
  { build: 'V1', version: 2, permission: 'changed quote' },
  { build: 'V1', version: 2, permission: 'changed attribution' },
  { build: '001', version: 1, permission: 'empty' },
  { build: 'V1', version: 1, permission: 'empty' },
  { build: 'V1', version: 2, permission: 'empty' },
  { build: '001', version: 1, permission: 'unavailable after interruption' },
  { build: 'V1', version: 2, permission: 'unavailable after interruption' },
] as const)(
  '$build recovery of v$version respects the $permission permission fixture %#',
  async (scenario) => {
    const { build, version, permission } = scenario;
    const native = 'bookmark' in scenario;
    const oldCommand = (action: string, selector: Record<string, string> = {}) =>
      rehearsal.fetch(
        new Request('https://recovery.invalid/old-schema', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, ...selector }),
        }),
        env,
      );
    if (build === '001') {
      await reset();
      const migrations = env.TEST_MIGRATIONS.filter(({ name }) => /^000[1-3]_/.test(name));
      expect(migrations).toHaveLength(3);
      await applyD1Migrations(env.DB, migrations);
    }
    await seedLocalDatabase(env.DB, true, build);
    const copy = await recoverySnapshot(version);
    const legacy = await seedPublication(copy);
    const defaults =
      version === 1 && !legacy
        ? await env.DB.prepare(
            'SELECT home_intro_md AS homeIntroMd, service_area AS serviceArea FROM site_content WHERE id=1',
          ).first()
        : null;
    if (defaults)
      await env.DB.prepare(
        "UPDATE site_content SET home_intro_md='Intervening V1 publication' WHERE id=1",
      ).run();
    const key = build === '001' ? await createBackup(env, new Date()) : recoveryKey;
    if (build !== '001') await putRecoverySnapshot(copy);
    const closure = new Date(recoveryTime.getTime() + 1000);
    const provider = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('Unexpected provider request'));
    const runtime = { now: () => closure, fetch: provider };
    const before = createApi(runtime);
    for (const photo of Object.values(publication.photos))
      for (const variant of variants) {
        const response = await before.request(`/images/${photo.id}/${variant}`, {}, env);
        expect(response.status).toBe(200);
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes(photo.webp[variant]));
      }
    if (version === 2 && !legacy) {
      // Deleting the client must leave the independently permitted quote eligible.
      await deleteClient(
        env,
        recoveryClientId,
        closure,
        'owner@example.invalid',
        'permission-fixture',
      );
      await env.DB.prepare('UPDATE site_content SET hero_image_id=NULL WHERE id=1').run();
      const { withdrawn } = publication.testimonials;
      if (permission === 'changed quote' || permission === 'changed attribution') {
        const field = permission === 'changed quote' ? 'quote' : 'attribution';
        await env.DB.prepare(`UPDATE testimonials SET ${field}=? WHERE id=?`)
          .bind('Newly approved wording', withdrawn.id)
          .run();
      } else {
        await env.DB.prepare('DELETE FROM testimonials WHERE id=?').bind(withdrawn.id).run();
      }
      if (permission === 'empty') await env.DB.prepare('DELETE FROM testimonials').run();
    }
    const { approved, withdrawn } = publication.photos;
    const empty = permission === 'empty' || permission === 'unavailable after interruption';
    for (const photo of permission === 'empty' ? [withdrawn, approved] : [withdrawn]) {
      await deleteImage(env, runtime, photo.id, 'owner@example.invalid', 'withdrawal-fixture');
      for (const variant of variants)
        expect((await before.request(`/images/${photo.id}/${variant}`, {}, env)).status).toBe(404);
    }
    if (native) {
      const point = { bookmark: 'synthetic-001-bookmark' };
      expect((await oldCommand('prepare-bookmark', point)).status).toBe(200);
      // The permitted asset is available only in its eligible private recovery copy.
      const capturedAt = new Date();
      const privatePrefix = 'media-recovery/' + approved.id + '/';
      await env.RECOVERY.put(
        privatePrefix + 'manifest.json',
        JSON.stringify({
          id: approved.id,
          createdAt: capturedAt.toISOString(),
          expiresAt: new Date(capturedAt.getTime() + 28 * 86400000).toISOString(),
        }),
      );
      for (const path of imageKeys(approved.id)) {
        const object = (await env.MEDIA.get(path))!;
        const name = path.startsWith('originals/') ? 'original' : path.split('/').at(-1)!;
        await env.RECOVERY.put(privatePrefix + name, object.body, {
          httpMetadata: object.httpMetadata ?? {},
        });
        await env.MEDIA.delete(path);
      }
      // Model the pre-withdrawal D1 rows of a provider rewind. R2 is independent.
      await insertFixtureRow(
        'gallery_images',
        capturedPhoto(withdrawn, { tag: publication.service }),
      ).run();
      expect((await oldCommand('reconcile-bookmark', { bookmark: 'different-point' })).status).toBe(
        500,
      );
      expect((await oldCommand('reconcile-bookmark', point)).status).toBe(200);
      expect((await oldCommand('reconcile-bookmark', point)).status).toBe(200);
      expect((await oldCommand('reopen')).status).toBe(200);
    } else {
      // A failed import keeps the site closed. Retry the same capture and closure.
      const precedingKeys = new Set((await env.RECOVERY.list()).objects.map(({ key }) => key));
      await env.DB.exec(
        "CREATE TRIGGER interrupt_import BEFORE INSERT ON pricing_revisions BEGIN SELECT RAISE(ABORT,'interrupt_import'); END;",
      );
      if (legacy) expect((await oldCommand('restore-copy', { key })).status).toBe(500);
      else await expect(restoreBackup(env, key, closure)).rejects.toThrow();
      await expect(reopenAfterRestore(env)).rejects.toThrow('restore_not_verified');
      expect((await before.request('/public/bootstrap', {}, env)).status).toBe(503);
      if (permission === 'unavailable after interruption') {
        // Lose the pinned approval record while the recovery process is stopped.
        // Keep the original backup, media, ledger and other reconciliation inputs intact.
        const lost = [];
        for (const object of (await env.RECOVERY.list()).objects) {
          if (precedingKeys.has(object.key)) continue;
          const record = await env.RECOVERY.get(object.key);
          if ((await record?.text())?.includes(approved.id)) lost.push(object.key);
        }
        expect.soft(lost.length, 'pinned approval record for this recovery').toBeGreaterThan(0);
        for (const key of lost) await env.RECOVERY.delete(key);
      }
      await env.DB.exec('DROP TRIGGER interrupt_import');
      vi.resetModules();
      const restarted = await import('../src/services/backup');
      if (legacy) {
        expect((await oldCommand('restore-copy', { key })).status).toBe(200);
        expect((await oldCommand('reopen')).status).toBe(200);
      } else {
        await restarted.restoreBackup(env, key, closure);
        await restarted.reopenAfterRestore(env);
      }
    }
    if (version === 2) {
      expect(
        await env.DB.prepare('SELECT id FROM clients WHERE id=?').bind(recoveryClientId).first(),
      ).toBeNull();
      expect(
        await env.DB.prepare('SELECT client_id FROM client_session_details WHERE client_id=?')
          .bind(recoveryClientId)
          .first(),
      ).toBeNull();
    }
    const after = legacy
      ? {
          request: (path: string, _options: unknown, target: typeof env) =>
            rehearsal.fetch(new Request('https://recovery.invalid' + path), target),
        }
      : createApi(runtime);
    const restoredPhotos = (
      await env.DB.prepare('SELECT id FROM gallery_images ORDER BY sort_order').all<{
        id: string;
      }>()
    ).results;
    expect.soft(restoredPhotos.map(({ id }) => id)).toEqual(empty ? [] : [approved.id]);
    for (const photo of [withdrawn, approved]) {
      for (const variant of variants) {
        const path = `/images/${photo.id}/${variant}`;
        const reply = await after.request(path, {}, env);
        const permitted = !empty && photo.id === approved.id;
        expect.soft(reply.status, path).toBe(permitted ? 200 : 404);
        if (permitted && reply.ok) {
          expect
            .soft(reply.headers.get('Cache-Control'))
            .toBe('public, max-age=20, must-revalidate');
          expect
            .soft(new Uint8Array(await reply.arrayBuffer()))
            .toEqual(bytes(photo.webp[variant]));
        }
        if (!permitted && reply.status === 404)
          expect.soft(await reply.json()).toMatchObject({ error: { code: 'not_found' } });
      }
    }
    const paths = ['/public/bootstrap', '/public/001/bootstrap'];
    if (build === 'V1') paths.push('/public/v1/bootstrap');
    for (const path of paths) {
      const reply = await after.request(path, {}, env);
      expect.soft(reply.status, path).toBe(200);
      if (!reply.ok) continue;
      await expect
        .soft(assertContract(publicationContract, path, 'GET', reply))
        .resolves.toBeUndefined();
      const data = await reply.json<{
        gallery: { id: string; sortOrder: number; tag?: string; categoryId?: string }[];
        categories?: { id: string; serviceKey: string | null }[];
        home?: { heroImageId: string | null; homeIntroMd: string; serviceArea: string };
        testimonials?: unknown[];
      }>();
      const showControl = !empty && path !== '/public/bootstrap';
      expect
        .soft(
          data.gallery.map((p) => p.id),
          path,
        )
        .toEqual(showControl ? [approved.id] : []);
      if (showControl) expect.soft(data.gallery[0]?.sortOrder).toBe(approved.sortOrder);
      if (showControl && path === '/public/001/bootstrap')
        expect.soft(data.gallery[0]?.tag).toBe(publication.service);
      if (path === '/public/v1/bootstrap') {
        if (showControl) {
          const family = data.categories?.find((c) => c.serviceKey === publication.service);
          expect(family).toBeDefined();
          expect.soft(data.gallery[0]?.categoryId).toBe(family!.id);
        }
        expect.soft(data.home?.heroImageId).toBeNull();
        if (defaults) expect.soft(data.home).toMatchObject(defaults);
        expect
          .soft(data.testimonials)
          .toEqual(version === 2 && !empty ? [publication.testimonials.approved] : []);
      }
    }
    expect(provider).toHaveBeenCalledTimes(0);
  },
);

test.each([1, 2] as const)(
  'a v%i restore invalidates all pre-restore edit tokens even when draft values match',
  async (version) => {
    await seedLocalDatabase(env.DB, true);
    // Establish matching client and publication values for this snapshot format.
    await putRecoverySnapshot(await recoverySnapshot(version));
    await restoreBackup(env, recoveryKey, recoveryTime);
    await reopenAfterRestore(env);
    let headers = await ownerHeaders(env, recoveryTime);
    const provider = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('Unexpected provider request'));
    const app = createApi({ now: () => recoveryTime, fetch: provider });
    const clientPath = `/admin/clients/${recoveryClientId}`;
    const get = async (path: string) => {
      const reply = await app.request(path, { headers }, env);
      expect(reply.status, path).toBe(200);
      return reply;
    };
    const put = (path: string, draft: unknown, tag?: string) =>
      app.request(
        path,
        {
          method: 'PUT',
          headers: tag ? { ...headers, 'If-Match': tag } : headers,
          body: JSON.stringify(draft),
        },
        env,
      );
    const revisions = async () => {
      const cols = publicationSections.map((s) => `${s}_revision`);
      const tokens = await env.DB.prepare(
        `SELECT ${cols.join(',')} FROM site_content WHERE id=1`,
      ).first<Record<string, string>>();
      expect(tokens).toBeTruthy();
      const values = cols.map((col) => tokens![col]!);
      expect(values.every((value) => /^[0-9a-f]{32}$/.test(value))).toBe(true);
      expect(new Set(values).size).toBe(11);
      return values;
    };
    const oldTokens = await revisions();
    const priorSite = await (
      await get('/admin/site-content')
    ).json<{
      home: unknown;
      pageDescriptions: unknown;
      socialLinks: unknown;
      editTags: { home: string; pageDescriptions: string; socialLinks: string };
    }>();
    const priorQuotes = await get('/admin/testimonials');
    const quoteDraft = await priorQuotes.json();
    const price = await get('/admin/pricing');
    const oldTag = price.headers.get('ETag');
    expect(/^"[0-9a-f]{32}"$/.test(oldTag ?? '')).toBe(true);
    const priceBefore = await price.json<PricingRevision>();
    const priceDraft = {
      packages: priceBefore.packages.map((p) => ({ ...p, priceCents: p.priceCents + 100 })),
    };
    type ClientRecord = {
      firstName: string;
      lastName: string;
      email: string;
      phone: string | null;
      sessionTypeId: string;
      sessionDate: string | null;
      notes: string;
      sharingRevision: string;
    };
    const readClient = async () => (await get(clientPath)).json<ClientRecord>();
    const clientBefore = await readClient();
    const clientDraft = (record: ClientRecord) => ({
      firstName: record.firstName,
      lastName: record.lastName,
      email: record.email,
      phone: record.phone,
      sessionTypeId: record.sessionTypeId,
      sessionDate: record.sessionDate,
      notes: 'Reviewed synthetic change',
      expectedRevision: record.sharingRevision,
    });
    let key = recoveryKey;
    if (version === 1) await putRecoverySnapshot(await recoverySnapshot(1));
    else key = await createBackup(env, recoveryTime);
    await restoreBackup(env, key, recoveryTime);
    await reopenAfterRestore(env);
    expect((await app.request(clientPath, { headers }, env)).status).toBe(401);
    const grant = 'r'.repeat(43);
    await env.DB.prepare(
      'INSERT INTO exchange_codes(code_hash,owner_email,expires_at) VALUES (?,?,?)',
    )
      .bind(
        await sha256(grant),
        'owner@example.invalid',
        new Date(recoveryTime.getTime() + 60_000).toISOString(),
      )
      .run();
    headers = {
      ...headers,
      Authorization: 'Bearer ' + (await redeemGrant(env, grant, recoveryTime)).token,
    };
    const renewed = await revisions();
    const restoredSite = await (await get('/admin/site-content')).json<typeof priorSite>();
    for (const [key, path] of [
      ['home', 'home'],
      ['pageDescriptions', 'page-descriptions'],
      ['socialLinks', 'social-links'],
    ] as const) {
      expect(restoredSite[key]).toEqual(priorSite[key]);
      expect((await put('/admin/' + path, priorSite[key], priorSite.editTags[key])).status).toBe(
        412,
      );
      expect((await put('/admin/' + path, priorSite[key], restoredSite.editTags[key])).status).toBe(
        200,
      );
    }
    expect(
      (await put('/admin/testimonials', quoteDraft, priorQuotes.headers.get('etag')!)).status,
    ).toBe(412);
    const restoredQuotes = await get('/admin/testimonials');
    expect(await restoredQuotes.json()).toEqual(quoteDraft);
    expect(
      (await put('/admin/testimonials', quoteDraft, restoredQuotes.headers.get('etag')!)).status,
    ).toBe(200);
    expect.soft(renewed.every((token) => !oldTokens.includes(token))).toBe(true);
    const successCount = () =>
      env.DB.prepare(
        "SELECT count(*) AS n FROM audit_events WHERE outcome='ok' AND action IN ('pricing.published','client.edited')",
      ).first<number>('n');
    const priorCount = (await successCount())!;
    const priceAfter = await get('/admin/pricing');
    const freshTag = priceAfter.headers.get('ETag');
    expect.soft(/^"[0-9a-f]{32}"$/.test(freshTag ?? '') && freshTag !== oldTag).toBe(true);
    expect(await priceAfter.json()).toEqual(priceBefore);
    const clientAfter = await readClient();
    expect
      .soft(
        /^[0-9a-f]{32}$/.test(clientAfter.sharingRevision) &&
          clientAfter.sharingRevision !== clientBefore.sharingRevision,
      )
      .toBe(true);
    expect(
      JSON.stringify(
        clientDraft({ ...clientAfter, sharingRevision: clientBefore.sharingRevision }),
      ) === JSON.stringify(clientDraft(clientBefore)),
    ).toBe(true);
    expect(clientAfter.notes === clientBefore.notes).toBe(true);
    expect.soft((await put('/admin/pricing', priceDraft, oldTag!)).status).toBe(412);
    expect.soft((await put(clientPath, clientDraft(clientBefore))).status).toBe(409);
    expect(await successCount()).toBe(priorCount);
    expect(await (await get('/admin/pricing')).json()).toEqual(priceBefore);
    expect(JSON.stringify(await readClient()) === JSON.stringify(clientAfter)).toBe(true);
    expect((await put('/admin/pricing', priceDraft, freshTag!)).status).toBe(200);
    expect((await put(clientPath, clientDraft(clientAfter))).status).toBe(200);
    expect((await readClient()).notes).toBe('Reviewed synthetic change');
    expect(
      (await (await get('/admin/pricing')).json<PricingRevision>()).packages.map(
        (p) => p.priceCents,
      ),
    ).toEqual(priceDraft.packages.map((p) => p.priceCents));
    expect(await successCount()).toBe(priorCount + 2);
    expect(provider).not.toHaveBeenCalled();
  },
);

test.each(
  (['v1 copy', 'v2 copy', 'native bookmark'] as const).flatMap((point) =>
    [true, false].map((authoritative) => ({ point, authoritative })),
  ),
)(
  '$point and retry verify questionnaire handlers with authoritative state $authoritative',
  async ({ point, authoritative }) => {
    const columns = (await env.DB.prepare('PRAGMA table_info(clients)').all<{ name: string }>())
      .results;
    const oldSchema = columns.some(({ name }) => name === 'shoot_type');
    const operations = oldSchema
      ? { prepare: 'prepare-bookmark', reconcile: 'reconcile-bookmark', restore: 'restore-copy' }
      : { prepare: 'prepare', reconcile: 'reconcile', restore: 'restore' };
    await seedLocalDatabase(env.DB, true, oldSchema ? '001' : 'V1');
    const deletedClientId = '01K00000000000000000000004';
    const submittedInvite = '01K00000000000000000000005';
    const pendingInvite = '01K00000000000000000000006';
    const deletedInvite = '01K00000000000000000000007';
    const unconfirmedInvite = '01K00000000000000000000009';
    const completedInvite = '01K00000000000000000000010';
    const questionId = '01K00000000000000000000008';
    const questions = JSON.stringify([
      {
        id: questionId,
        prompt: 'Test setting',
        kind: 'short_text',
        options: null,
        required: true,
        sortOrder: 0,
      },
    ]);
    const submittedAt = new Date(recoveryTime.getTime() + 1_000);
    const closure = new Date(recoveryTime.getTime() + 2_000);
    const expiry = new Date(recoveryTime.getTime() + 30 * 86_400_000).toISOString();
    const submittedToken = 's'.repeat(43);
    await env.DB.prepare(
      "INSERT INTO questionnaire_questions(id,prompt,kind,options,required,sort_order) VALUES (?,'Test setting','short_text',NULL,1,0)",
    )
      .bind(questionId)
      .run();
    const makeCopy = async (format: 1 | 2) => {
      const copy = await recoverySnapshot(format);
      copy.tables.clients!.push({
        ...copy.tables.clients![0]!,
        id: deletedClientId,
        email: 'deleted@example.invalid',
      });
      for (const [id, client, token] of [
        [submittedInvite, recoveryClientId, submittedToken],
        [pendingInvite, recoveryClientId, 'p'.repeat(43)],
        [deletedInvite, deletedClientId, 'd'.repeat(43)],
        [unconfirmedInvite, recoveryClientId, 'u'.repeat(43)],
        [completedInvite, recoveryClientId, 'c'.repeat(43)],
      ] as const) {
        copy.tables.questionnaire_invites!.push({
          id,
          client_id: client,
          token_hash: await sha256(token),
          questions_snapshot: questions,
          sent_at: recoveryTime.toISOString(),
          expires_at: expiry,
          submitted_at: id === completedInvite ? recoveryTime.toISOString() : null,
        });
        copy.tables.client_emails!.push({
          id,
          client_id: client,
          template_id: null,
          questionnaire_invite_id: id,
          subject: 'Synthetic questionnaire',
          body: '[questionnaire link omitted]',
          gmail_message_id: id,
          sent_at: recoveryTime.toISOString(),
        });
      }
      copy.tables.questionnaire_responses!.push({
        invite_id: completedInvite,
        answers: JSON.stringify({ [questionId]: 'Synthetic studio' }),
        submitted_at: recoveryTime.toISOString(),
      });
      return copy;
    };
    const legacy = await makeCopy(1);
    const live = oldSchema ? legacy : await makeCopy(2);
    const captured = (
      ['clients', 'questionnaire_invites', 'questionnaire_responses', 'client_emails'] as const
    ).flatMap((table) => live.tables[table]!.map((row) => insertFixtureRow(table, row)));
    await env.DB.batch(captured);
    if (point !== 'native bookmark')
      await putRecoverySnapshot(point === 'v1 copy' ? legacy : await makeCopy(2));
    // The last authoritative live state cannot confirm this captured pending invitation.
    await env.DB.batch([
      env.DB.prepare('DELETE FROM client_emails WHERE questionnaire_invite_id=?').bind(
        unconfirmedInvite,
      ),
      env.DB.prepare('DELETE FROM questionnaire_invites WHERE id=?').bind(unconfirmedInvite),
    ]);
    let current = submittedAt;
    const provider = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('Unexpected provider request'));
    const app = (oldSchema ? createApi : createApp)({ now: () => current, fetch: provider });
    const submit = (token = submittedToken) =>
      app.request(
        `/questionnaire/${token}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ answers: { [questionId]: 'Synthetic studio' } }),
        },
        env,
      );
    expect((await submit()).status).toBe(201);
    await deleteClient(env, deletedClientId, closure, 'owner@example.invalid', 'recovery-fixture');
    current = closure;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(closure);
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const run = '20261126-ab1234';
    const bindings = Object.assign({}, env, {
      REHEARSAL_TARGET: 'disposable-recovery',
      REHEARSAL_RUN: run,
    });
    const url = 'https://recovery.invalid/' + (oldSchema ? 'old-schema' : 'recovery-copy');
    const operate = async (operator: typeof rehearsal, action: string, fields = {}) => {
      const response = await operator.fetch(
        new Request(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Rehearsal-Run': run },
          body: JSON.stringify({ action, ...fields }),
        }),
        bindings,
      );
      expect(response.status, action).toBe(200);
    };
    const bookmark = 'pending-questionnaires';
    if (point === 'native bookmark') {
      await operate(rehearsal, operations.prepare, {
        bookmark,
        authoritative,
      });
      // Rewind D1 fixture rows only. The independent closure evidence and deletion receipt stay in R2.
      await env.DB.batch([
        env.DB.prepare('DELETE FROM clients WHERE id IN (?,?)').bind(
          recoveryClientId,
          deletedClientId,
        ),
        ...captured,
      ]);
    }
    const action = point === 'native bookmark' ? operations.reconcile : operations.restore;
    const params = point === 'native bookmark' ? { bookmark } : { key: recoveryKey, authoritative };
    await operate(rehearsal, action, params);
    vi.resetModules();
    const { default: restarted } =
      await import('../../../scripts/cloudflare-recovery-rehearsal/worker');
    await operate(restarted, action, params);
    await operate(restarted, 'reopen');
    const check = async (
      token: string,
      caseId: string,
      id: string,
      expiresAt: string,
      authorization?: string,
    ) => {
      const request = new Request('https://recovery.invalid/questionnaire-check', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Rehearsal-Run': run,
          Authorization: authorization ?? (await ownerHeaders(env, new Date())).Authorization,
        },
        body: JSON.stringify({
          caseId,
          token,
          clientId: caseId === 'deleted' ? deletedClientId : recoveryClientId,
          inviteId: id,
          questions: JSON.parse(questions),
          answers: { [questionId]: 'Synthetic studio' },
          expiresAt,
          submittedAt:
            caseId === 'submitted'
              ? (id === completedInvite ? recoveryTime : submittedAt).toISOString()
              : null,
        }),
      });
      return restarted.fetch(request, bindings);
    };
    const inspect = async (token: string, caseId: string, id: string, expiresAt: string) => {
      const response = await check(token, caseId, id, expiresAt);
      expect(response.status, caseId).toBe(200);
      expect(await response.json()).toEqual({ ok: true, caseId });
    };
    // The probe needs a fresh authenticated owner read before it may consume a control.
    const denied = await check(
      submittedToken,
      'submitted',
      submittedInvite,
      expiry,
      'Bearer rejected',
    );
    expect(denied.status).toBe(401);
    const mismatch = await check(submittedToken, 'pending', submittedInvite, expiry);
    expect(mismatch.status).toBe(409);
    expect(await mismatch.json()).toEqual({ ok: false, issue: 'questionnaire_mismatch' });
    await inspect('c'.repeat(43), 'submitted', completedInvite, expiry);
    // The second set of synthetic visitors arrives in the next questionnaire rate-limit window.
    current = new Date(closure.getTime() + 600_000);
    vi.setSystemTime(current);
    if (!authoritative) {
      await inspect(submittedToken, 'expired', submittedInvite, closure.toISOString());
      await inspect('p'.repeat(43), 'expired', pendingInvite, closure.toISOString());
      await inspect('d'.repeat(43), 'deleted', deletedInvite, expiry);
      expect(provider).not.toHaveBeenCalled();
      const mailbox: string[] = [];
      provider.mockImplementation(async (url, init) => {
        if (String(url) === 'https://oauth2.googleapis.com/token')
          return Response.json({ access_token: 'synthetic' });
        if (String(url) !== 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send')
          throw new Error('Unexpected fixture provider');
        const raw = JSON.parse(String(init?.body)).raw as string;
        const mime = atob(raw.replaceAll('-', '+').replaceAll('_', '/'));
        const message = atob(mime.split('\r\n\r\n')[1]!.replace(/\s/g, ''));
        mailbox.push(message);
        return Response.json({ id: 'synthetic-owner-reissue' });
      });
      const reissue = await app.request(
        '/admin/clients/' + recoveryClientId + '/questionnaires',
        {
          method: 'POST',
          headers: await ownerHeaders(env, current),
        },
        env,
      );
      expect(reissue.status).toBe(201);
      expect(mailbox).toHaveLength(1);
      const token = mailbox[0]!.match(/\/q\/([A-Za-z0-9_-]{43})/)?.[1];
      expect(Boolean(token && token !== submittedToken)).toBe(true);
      expect((await submit(token!)).status).toBe(201);
      expect((await submit(submittedToken)).status).toBe(409);
      expect(mailbox).toHaveLength(1);
      return;
    }
    const detail = await app.request(
      `/admin/clients/${recoveryClientId}`,
      { headers: await ownerHeaders(env, current) },
      env,
    );
    expect(detail.status).toBe(200);
    const { questionnaires } = (await detail.json()) as {
      questionnaires: {
        id: string;
        status: string;
        expiresAt: string;
        submittedAt: string | null;
        answers: Record<string, string> | null;
      }[];
    };
    const submitted = questionnaires.filter(({ id }) => id === submittedInvite);
    expect(submitted).toHaveLength(1);
    expect.soft(submitted[0]!.status).toBe('submitted');
    expect.soft(submitted[0]!.submittedAt).toBe(submittedAt.toISOString());
    expect.soft(submitted[0]!.answers?.[questionId] === 'Synthetic studio').toBe(true);
    expect(questionnaires.find(({ id }) => id === pendingInvite)).toMatchObject({
      status: 'pending',
      expiresAt: expiry,
      answers: null,
    });
    expect.soft(questionnaires.find(({ id }) => id === unconfirmedInvite)).toMatchObject({
      status: 'expired',
      expiresAt: closure.toISOString(),
      submittedAt: null,
      answers: null,
    });
    expect
      .soft(questionnaires.map(({ id }) => id).sort())
      .toEqual([submittedInvite, pendingInvite, unconfirmedInvite, completedInvite].sort());
    expect(
      await env.DB.prepare('SELECT id FROM clients WHERE id=?').bind(deletedClientId).first(),
    ).toBeNull();
    expect(
      await env.DB.prepare('SELECT id FROM questionnaire_invites WHERE id=?')
        .bind(deletedInvite)
        .first(),
    ).toBeNull();
    await inspect(submittedToken, 'submitted', submittedInvite, expiry);
    await inspect('u'.repeat(43), 'expired', unconfirmedInvite, closure.toISOString());
    await inspect('p'.repeat(43), 'pending', pendingInvite, expiry);
    await inspect('d'.repeat(43), 'deleted', deletedInvite, expiry);
    expect(provider).toHaveBeenCalledTimes(0);
  },
);

test('private rehearsal exercises recovery and returns assertions without client payloads', async () => {
  for (const action of [
    'seed',
    'backup',
    'delete',
    'restore',
    'unsafe',
    'retention',
    'retry',
    'healthy',
    'checklist-proof',
  ]) {
    const response = await rehearsal.fetch(
      new Request(`https://recovery.invalid/${action}`, { method: 'POST' }),
      env,
    );
    const result = await response.text();
    expect(response.status, `${action}: ${result}`).toBe(200);
    expect(JSON.parse(result), action).toMatchObject({ ok: true, action });
    if (action === 'seed') {
      for (const table of [
        'client_checklist_state',
        'client_emails',
        'questionnaire_invites',
        'questionnaire_responses',
      ])
        expect(
          (
            await env.DB.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first<{
              count: number;
            }>()
          )?.count,
          table,
        ).toBe(2);
    }
    expect(result).not.toContain('@');
    expect(result).not.toContain('backups/');
  }
});

test.each(['restore-copy', 'reconcile-bookmark', 'private-only'] as const)(
  '001 recovery preserves questionnaire finality through %s and retry',
  async (mode) => {
    await reset();
    await applyD1Migrations(
      env.DB,
      env.TEST_MIGRATIONS.filter(({ name }) => /^000[1-3]_/.test(name)),
    );
    await seedLocalDatabase(env.DB, true, '001');
    const now = new Date();
    const expiry = new Date(now.getTime() + 86_400_000).toISOString();
    const token = 't'.repeat(43);
    const invite = '01K00000000000000000000061';
    const question = '01K00000000000000000000062';
    const specimen = await recoverySnapshot(1);
    await insertFixtureRow('clients', specimen.tables.clients![0]!).run();
    await insertFixtureRow('questionnaire_invites', {
      id: invite,
      client_id: recoveryClientId,
      token_hash: await sha256(token),
      questions_snapshot: JSON.stringify([
        {
          id: question,
          prompt: 'Choose a setting',
          kind: 'short_text',
          options: null,
          required: true,
          sortOrder: 0,
        },
      ]),
      sent_at: now.toISOString(),
      expires_at: expiry,
      submitted_at: null,
    }).run();
    const key = await createBackup(env, now);
    const provider = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('Unexpected provider request'));
    const app = createApi({ now: () => now, fetch: provider });
    const submit = () =>
      app.request(
        '/questionnaire/' + token,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ answers: { [question]: 'Studio fixture' } }),
        },
        env,
      );
    expect((await submit()).status).toBe(201);
    const call = async (body: Record<string, unknown>) =>
      rehearsal.fetch(
        new Request('https://recovery.invalid/old-schema', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
        env,
      );
    const point = { bookmark: '001-questionnaire-fixture' };
    const native = mode === 'reconcile-bookmark';
    if (native) {
      expect((await call({ action: 'prepare-bookmark', ...point })).status).toBe(200);
      await env.DB.batch([
        env.DB.prepare('DELETE FROM questionnaire_responses WHERE invite_id=?').bind(invite),
        env.DB.prepare('UPDATE questionnaire_invites SET submitted_at=NULL WHERE id=?').bind(
          invite,
        ),
      ]);
    }
    const restore = native
      ? { action: mode, ...point }
      : { action: 'restore-copy', key, authoritative: mode !== 'private-only' };
    let firstCutoff = '';
    for (let i = 0; i < 2; i++) {
      expect((await call(restore)).status).toBe(200);
      const row = await env.DB.prepare(
        'SELECT i.submitted_at,i.expires_at,r.answers,r.submitted_at AS answered FROM questionnaire_invites i LEFT JOIN questionnaire_responses r ON i.id=r.invite_id WHERE i.id=?',
      )
        .bind(invite)
        .first<{
          submitted_at: string | null;
          expires_at: string;
          answers: string | null;
          answered: string | null;
        }>();
      if (mode === 'private-only') {
        expect(row?.answers).toBeNull();
        expect(row?.submitted_at).toBeNull();
        expect(Date.parse(row!.expires_at)).toBeLessThanOrEqual(Date.now());
        if (i === 0) firstCutoff = row!.expires_at;
        else expect(row!.expires_at).toBe(firstCutoff);
      } else {
        expect(row?.submitted_at).toBe(now.toISOString());
        expect(row?.answered).toBe(now.toISOString());
        expect(JSON.parse(row!.answers!)[question] === 'Studio fixture').toBe(true);
      }
    }
    expect((await call({ action: 'reopen' })).status).toBe(200);
    const repeat = await createApi({ now: () => new Date(), fetch: provider }).request(
      '/questionnaire/' + token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: { [question]: 'Second answer' } }),
      },
      env,
    );
    expect(repeat.status).toBe(409);
    expect(provider).not.toHaveBeenCalled();
  },
);

test('rehearsal rejects unknown actions and mutation via GET', async () => {
  expect((await rehearsal.fetch(new Request('https://recovery.invalid/seed'), env)).status).toBe(
    404,
  );
  expect(
    (await rehearsal.fetch(new Request('https://recovery.invalid/sql', { method: 'POST' }), env))
      .status,
  ).toBe(404);
});

test('provider rollback reconciliation keeps deleted data offline until the independent ledger is replayed', async () => {
  for (const action of ['seed', 'backup', 'provider-delete']) {
    const response = await rehearsal.fetch(
      new Request(`https://recovery.invalid/${action}`, { method: 'POST' }),
      env,
    );
    expect(response.status, action).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, action });
  }
  // Local simulation of D1 Time Travel; a separate remote command supplies the live proof.
  await env.DB.prepare(
    "INSERT INTO clients(id,first_name,last_name,email,session_type_id) VALUES ('01K00000000000000000000002','Synthetic','Retained','retained@example.invalid','01K00000000000000000000003')",
  ).run();
  const response = await rehearsal.fetch(
    new Request('https://recovery.invalid/provider-reconcile', { method: 'POST' }),
    env,
  );
  expect(await response.json()).toMatchObject({ ok: true, action: 'provider-reconcile' });
  expect(
    await env.DB.prepare("SELECT id FROM clients WHERE id='01K00000000000000000000002'").first(),
  ).toBeNull();
});

test('the capacity rehearsal loads the two-year history and peak week exactly once', async () => {
  await seedLocalDatabase(env.DB, true);
  const target = { ...env, REHEARSAL_TARGET: 'disposable-recovery', REHEARSAL_RUN: 'volume-test' };
  const seed = () =>
    rehearsal.fetch(
      new Request('https://recovery.invalid/capacity', {
        method: 'POST',
        headers: { 'X-Rehearsal-Run': 'volume-test', 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'seed' }),
      }),
      target,
    );
  for (let retry = 0; retry < 2; retry++) {
    const res = await seed();
    expect(res.status).toBe(200);
    const countsBeforeRestore = await res.json<{ rowsWritten: number }>();
    expect(countsBeforeRestore).toMatchObject({
      clients: 200,
      historical: 9600,
      peak: 7000,
      ordinary: 400,
      audits: 4800,
    });
    if (retry === 0) expect(countsBeforeRestore.rowsWritten).toBeGreaterThan(0);
    else expect(countsBeforeRestore.rowsWritten).toBe(0);
    console.info('Capacity seed writes', countsBeforeRestore.rowsWritten);
    const counts = await env.DB.prepare(
      "SELECT client_id,COUNT(*) AS n FROM client_emails WHERE subject='Session verification' GROUP BY client_id",
    ).all<{ n: number }>();
    expect(counts.results.length).toBe(200);
    expect(counts.results.every((r) => r.n === 83)).toBe(true);
  }
  const now = new Date();
  const copy = await createBackup(env, now);
  expect((await env.RECOVERY.head(copy))!.size).toBeLessThanOrEqual(12 * 1024 * 1024);
  // Each batch must fit in one day's allowance, even if other work can be rescheduled.
  const writes: number[] = [];
  const db = new Proxy(env.DB, {
    get(target, prop) {
      if (prop === 'batch')
        return async (statements: D1PreparedStatement[]) => {
          const results = await target.batch(statements);
          writes.push(results.reduce((sum, r) => sum + r.meta.rows_written, 0));
          return results;
        };
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  await restoreBackup({ ...env, DB: db }, copy, now);
  await reopenAfterRestore(env);
  expect(
    await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM client_emails WHERE subject='Session verification'",
    ).first<number>('n'),
  ).toBe(16600);
  expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM clients').first<number>('n')).toBe(200);
  console.info('Capacity rehearsal local restore batch writes', JSON.stringify(writes));
}, 120000);

test('the disposable copy runner reads back a verified envelope, enforces day 28 and restores on retry', async () => {
  await seedLocalDatabase(env.DB, true);
  const target = { ...env, REHEARSAL_RUN: 'copy-test', REHEARSAL_TARGET: 'disposable-recovery' };
  const send = (body: object, run = 'copy-test') =>
    rehearsal.fetch(
      new Request('https://recovery.invalid/recovery-copy', {
        method: 'POST',
        headers: { 'X-Rehearsal-Run': run, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      target,
    );
  expect.soft((await send({ action: 'capture' }, 'another-run')).status).toBe(409);
  const response = await send({ action: 'capture' });
  expect(response.status).toBe(200);
  const receipt = await response.json<{ key: string; bytes: number; createdAt: string }>();
  expect((await env.RECOVERY.head(receipt.key))?.size).toBe(receipt.bytes);
  const boundary = new Date(Date.parse(receipt.createdAt) + 28 * 86400000).toISOString();
  expect((await send({ action: 'restore', key: receipt.key, at: boundary })).ok).toBe(false);
  expect((await send({ action: 'reopen' })).ok).toBe(false);
  expect((await send({ action: 'restore', key: receipt.key })).status).toBe(200);
  expect((await send({ action: 'reopen' })).status).toBe(200);
});

test('the disposable V1 operator exposes the restored projections and media through the real handlers', async () => {
  await seedLocalDatabase(env.DB, true);
  const copy = await recoverySnapshot(2);
  await seedPublication(copy);
  for (const path of ['/public/bootstrap', '/public/001/bootstrap', '/public/v1/bootstrap']) {
    const res = await rehearsal.fetch(new Request('https://recovery.invalid' + path), env);
    expect.soft(res.status, path).toBe(200);
    if (!res.ok) continue;
    const body = await res.json<{ gallery: { id: string }[] }>();
    expect(body.gallery.some((photo) => photo.id === publication.photos.approved.id)).toBe(
      path !== '/public/bootstrap',
    );
  }
  for (const variant of variants) {
    const res = await rehearsal.fetch(
      new Request(
        'https://recovery.invalid/images/' + publication.photos.approved.id + '/' + variant,
      ),
      env,
    );
    expect.soft(res.status, variant).toBe(200);
    if (res.ok)
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(
        bytes(publication.photos.approved.webp[variant]),
      );
  }
});

test.each(['pending', 'identical', 'conflict', 'incomplete rewind'] as const)(
  'post-0004 rehearsal checks the populated bookmark and %s history',
  async (mode) => {
    await seedLocalDatabase(env.DB, true);
    const target = {
      ...env,
      REHEARSAL_TARGET: 'disposable-recovery',
      REHEARSAL_RUN: 'bookmark-unit',
    };
    const invoke = (action: string) =>
      rehearsal.fetch(
        new Request('https://recovery.invalid/v1-bookmark', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Rehearsal-Run': 'bookmark-unit' },
          body: JSON.stringify({
            action,
            ...(action === 'seed'
              ? { at: recoveryTime.toISOString() }
              : { bookmark: 'captured-fixture-bookmark' }),
          }),
        }),
        target,
      );
    expect((await invoke('seed')).status).toBe(200);
    const kept = '01K00000000000000000000081',
      removed = '01K00000000000000000000082';
    const readDeleted = await env.DB.prepare('SELECT * FROM clients WHERE id=?')
      .bind(removed)
      .first<Record<string, string | null>>();
    const deletedReceipt = await env.DB.prepare(
      'SELECT * FROM verification_history_receipts WHERE client_id=?',
    )
      .bind(removed)
      .first<Record<string, string | null>>();
    expect(readDeleted && deletedReceipt).toBeTruthy();
    if (mode === 'identical' || mode === 'conflict')
      await env.DB.prepare(
        `INSERT INTO client_emails(id,client_id,subject,body,gmail_message_id,sent_at)
        SELECT issuance_id,client_id,'Session verification',?,gmail_message_id,accepted_at FROM verification_history_receipts WHERE client_id=? AND accepted_at IS NOT NULL`,
      )
        .bind(mode === 'identical' ? '[access code omitted]' : 'Conflicting fixture', kept)
        .run();
    const revisions = async () => ({
      publication: await env.DB.prepare(
        'SELECT ' +
          publicationSections.map((s) => s + '_revision').join(',') +
          ' FROM site_content WHERE id=1',
      ).first<Record<string, string>>(),
      client: await env.DB.prepare('SELECT sharing_revision FROM clients WHERE id=?')
        .bind(kept)
        .first<string>('sharing_revision'),
    });
    const before = await revisions();
    expect((await invoke('prepare')).status).toBe(200);
    expect(
      await env.DB.prepare('SELECT id FROM clients WHERE id=?').bind(removed).first(),
    ).toBeNull();
    // Only the captured D1 rows rewind. External ledger, clock and operation state survive.
    await insertFixtureRow('clients', readDeleted!).run();
    const columns = Object.keys(deletedReceipt!);
    await env.DB.prepare(
      'INSERT INTO verification_history_receipts (' +
        columns.join(',') +
        ') VALUES (' +
        columns.map(() => '?').join(',') +
        ')',
    )
      .bind(...Object.values(deletedReceipt!))
      .run();
    await env.DB.prepare('UPDATE lifecycle_state SET restore_status=0 WHERE id=1').run();
    if (mode === 'incomplete rewind')
      await env.DB.prepare('DELETE FROM client_session_grants').run();
    if (mode === 'conflict' || mode === 'incomplete rewind') {
      expect((await invoke('reconcile')).ok).toBe(false);
      expect(
        await env.DB.prepare('SELECT restore_status FROM lifecycle_state WHERE id=1').first<number>(
          'restore_status',
        ),
      ).toBe(1);
      return;
    }
    for (let i = 0; i < 2; i++) {
      expect((await invoke('reconcile')).status).toBe(200);
      for (const table of [
        'client_session_links',
        'client_session_grants',
        'client_session_codes',
        'verification_history_receipts',
      ])
        expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM ' + table).first<number>('n')).toBe(
          0,
        );
      const history = await env.DB.prepare(
        'SELECT client_id,subject,body,sent_at FROM client_emails WHERE client_id IN (?,?)',
      )
        .bind(kept, removed)
        .all();
      expect(history.results).toEqual([
        {
          client_id: kept,
          subject: 'Session verification',
          body: '[access code omitted]',
          sent_at: recoveryTime.toISOString(),
        },
      ]);
      const after = await revisions();
      expect(after.client).not.toBe(before.client);
      for (const key of Object.keys(before.publication!))
        expect(after.publication![key]).not.toBe(before.publication![key]);
    }
  },
);

test('native bookmark reconciliation preserves a later questionnaire submission across retry', async () => {
  const invoke = (action: string) =>
    rehearsal.fetch(new Request(`https://recovery.invalid/${action}`, { method: 'POST' }), env);
  expect((await invoke('seed')).status).toBe(200);
  const client = '01K00000000000000000000001';
  const deleted = '01K00000000000000000000002';
  const questionId = '01K00000000000000000000057';
  const ids = {
    submitted: '01K00000000000000000000051',
    pending: '01K00000000000000000000052',
    unknown: '01K00000000000000000000053',
    deleted: '01K00000000000000000000054',
  };
  const tokens = {
    submitted: 's'.repeat(43),
    pending: 'p'.repeat(43),
    unknown: 'u'.repeat(43),
    deleted: 'd'.repeat(43),
  };
  const instant = new Date(Date.now() - 1000);
  const submittedAt = new Date(instant.getTime() + 100);
  const expiry = new Date(instant.getTime() + 30 * 86_400_000).toISOString();
  const questions = JSON.stringify([
    {
      id: questionId,
      prompt: 'Choose a setting',
      kind: 'short_text',
      options: null,
      required: true,
      sortOrder: 0,
    },
  ]);
  const bookmark = [];
  for (const kind of ['submitted', 'pending', 'unknown', 'deleted'] as const) {
    bookmark.push(
      env.DB.prepare(
        'INSERT INTO questionnaire_invites (id,client_id,token_hash,questions_snapshot,sent_at,expires_at) VALUES (?,?,?,?,?,?)',
      ).bind(
        ids[kind],
        kind === 'deleted' ? deleted : client,
        await sha256(tokens[kind]),
        questions,
        instant.toISOString(),
        expiry,
      ),
    );
  }
  await env.DB.batch(bookmark);
  const deletedRow = (await env.DB.prepare('SELECT * FROM clients WHERE id=?')
    .bind(deleted)
    .first<Record<string, string | number | null>>())!;
  expect((await invoke('backup')).status).toBe(200);
  const provider = vi.fn<typeof fetch>().mockRejectedValue(new Error('Unexpected provider call'));
  const app = createApi({ now: () => submittedAt, fetch: provider });
  const submit = (token: string) =>
    app.request(
      `/questionnaire/${token}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers: { [questionId]: 'Studio fixture' } }),
      },
      env,
    );
  expect((await submit(tokens.submitted)).status).toBe(201);
  await env.DB.prepare('DELETE FROM questionnaire_invites WHERE id=?').bind(ids.unknown).run();
  expect((await invoke('provider-delete')).status).toBe(200);
  // Replace just the affected D1 rows with their bookmark values. R2 stays at the closure.
  const columns = Object.keys(deletedRow);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM questionnaire_responses WHERE invite_id=?').bind(ids.submitted),
    env.DB.prepare('DELETE FROM questionnaire_invites WHERE id IN (?,?,?,?)').bind(
      ...Object.values(ids),
    ),
    env.DB.prepare(
      `INSERT INTO clients (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`,
    ).bind(...Object.values(deletedRow)),
    ...bookmark,
  ]);
  for (let attempt = 0; attempt < 2; attempt++) {
    vi.resetModules();
    const { default: restarted } =
      await import('../../../scripts/cloudflare-recovery-rehearsal/worker');
    expect(
      (
        await restarted.fetch(
          new Request('https://recovery.invalid/provider-reconcile', { method: 'POST' }),
          env,
        )
      ).status,
    ).toBe(200);
    const observed = new Date(Math.max(Date.now(), submittedAt.getTime()) + 1000);
    const api = createApi({ now: () => observed, fetch: provider });
    const detail = await api.request(
      `/admin/clients/${client}`,
      { headers: await ownerHeaders(env, observed) },
      env,
    );
    expect(detail.status).toBe(200);
    const { questionnaires } = await detail.json<{
      questionnaires: {
        id: string;
        status: string;
        expiresAt: string;
        answers: Record<string, string> | null;
        submittedAt: string | null;
      }[];
    }>();
    const completed = questionnaires.filter((q) => q.id === ids.submitted);
    expect(completed).toHaveLength(1);
    expect.soft(completed[0]!.status).toBe('submitted');
    expect.soft(completed[0]!.submittedAt).toBe(submittedAt.toISOString());
    expect.soft(completed[0]!.answers?.[questionId] === 'Studio fixture').toBe(true);
    expect
      .soft(questionnaires.find((q) => q.id === ids.pending))
      .toMatchObject({ status: 'pending', expiresAt: expiry, answers: null });
    expect
      .soft(questionnaires.find((q) => q.id === ids.unknown))
      .toMatchObject({ status: 'expired', submittedAt: null, answers: null });
    expect(
      await env.DB.prepare('SELECT id FROM questionnaire_invites WHERE id=?')
        .bind(ids.deleted)
        .first(),
    ).toBeNull();
    expect(
      await env.DB.prepare('SELECT id FROM clients WHERE id=?').bind(deleted).first(),
    ).toBeNull();
  }
  expect((await submit(tokens.submitted)).status).toBe(409);
  expect(provider).not.toHaveBeenCalled();
});

test.each(['held', 'empty', 'failed read'])(
  'the last inquiry claim before migration fences resume after restart (%s)',
  async (scenario) => {
    const legacy = (
      await env.DB.prepare('PRAGMA table_info(clients)').all<{ name: string }>()
    ).results.some((row) => row.name === 'shoot_type');
    await seedLocalDatabase(env.DB, true, legacy ? '001' : 'V1');
    const ops = await controlFixture({ version: 'deployed-api', enabled: 'false' });
    const key = 'release/studio/owner',
      releaseId = 'first-cutover';
    const claim = {
      intent: {
        target: 'studio',
        releaseId,
        schema: '0004',
        intended: { apiVersion: 'deployed-api', sharingMode: 'off' },
      },
      phase: 'block',
      initialCutover: true,
      signing: { approved: await sessionGeneration(env), retired: [] },
    };
    await ops.stub().writeRelease(key, null, JSON.stringify(claim));
    const start = Date.parse('2026-11-13T12:00:00.000Z');
    const harness = createSyntheticHarness(new Date(start).toISOString());
    let entered!: () => void, release!: () => void;
    const ready = new Promise<void>((r) => {
      entered = r;
    });
    const barrier = new Promise<void>((r) => {
      release = r;
    });
    const local = {
      ...env,
      RELEASE_TARGET: 'studio',
      WEB_ORIGIN: 'http://127.0.0.1:4173',
      API_ORIGIN: 'http://127.0.0.1:8787',
      SCHEDULED_OPERATIONS: new Proxy(env.SCHEDULED_OPERATIONS, {
        get(target, key) {
          if (key !== 'getByName') return Reflect.get(target, key);
          return () => ({
            beginWrite: async () => {
              const id = await ops.stub().beginWrite('mail');
              entered();
              await barrier;
              return id;
            },
            finishWrite: (id: string) => ops.stub().finishWrite(id),
          });
        },
      }),
    };
    const send = () =>
      harness.fetch(
        new Request(local.API_ORIGIN + '/inquiries', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            firstName: 'Avery',
            lastName: 'Fixture',
            email: 'test@example.invalid',
            contactMethod: 'email',
            ...(legacy ? { shootType: 'family' } : { sessionTypeId: '01K00000000000000000000003' }),
            turnstileToken: 'synthetic',
          }),
        }),
        local,
      );
    const pending = scenario === 'held' ? send() : null;
    if (pending) await ready;
    const paused = await ops.call('schedules/pause', { releaseId });
    expect(paused.status).toBe(pending ? 202 : 200);
    const { pauseId } = await ops.status();
    const closure = { releaseId, pauseId };
    const begin = () => ops.call('recovery/capture/begin', closure);
    if (pending) {
      expect((await begin()).status).toBe(409);
      release();
      expect((await pending).status).toBe(202);
      await env.DB.prepare('INSERT INTO inquiry_dedupe(hash,expires_at) VALUES(?,?)')
        .bind('a'.repeat(64), new Date(start + 50000).toISOString())
        .run();
    }
    if (scenario === 'failed read') {
      await env.DB.exec('ALTER TABLE inquiry_dedupe RENAME TO unreadable_claims');
      expect((await begin()).status).toBe(503);
      expect(await ops.status()).toMatchObject({ state: 'paused', captureState: 'idle' });
      return;
    }
    expect((await begin()).status).toBe(200);
    await ops.planCapture(pauseId);
    await ops.capture(closure);
    const row = (await ops.stub().readRelease(key))!;
    const state = JSON.parse(row.value);
    expect
      .soft(state.legacyInquiry)
      .toEqual({ pauseId, expiresAt: pending ? new Date(start + 120000).toISOString() : null });
    state.writeResume = closure;
    state.pending = { action: 'resume', token: crypto.randomUUID() };
    state.phase = 'deploy-web';
    await ops.stub().writeRelease(key, row.version, JSON.stringify(state));
    if (legacy) await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
    await env.DB.exec('DELETE FROM inquiry_dedupe');
    const resume = async (at: number) => {
      await evictDurableObject(ops.stub());
      await runInDurableObject(ops.stub(), async (instance) => {
        Reflect.set(instance, 'utcNow', () => at);
      });
      return (await ops.call('schedules/resume', closure)).status;
    };
    if (pending) {
      expect(await resume(start + 119999)).toBe(409);
      expect(await ops.stub().beginWrite('mail')).toBeNull();
    }
    expect(await resume(start + (pending ? 120000 : 0))).toBe(200);
    const op = await ops.stub().beginWrite('mail');
    expect(op).toBeTruthy();
    await ops.stub().finishWrite(op!);
  },
);

test.each(['private', 'public'] as const)(
  'an acknowledged date survives a failed %s probe after write resume',
  async (stage) => {
    await seedLocalDatabase(env.DB, true);
    const releaseId = 'release',
      key = 'release/studio/owner';
    const original = trialStore(env.RECOVERY);
    const ops = await controlFixture({ version: 'candidate', enabled: 'false' });
    const permanent: ReleaseStore = {
      read: (key) => ops.stub().readRelease(key),
      write: (key, previous, value) => ops.stub().writeRelease(key, previous, value),
    };
    const signingGeneration = await sessionGeneration(env);
    const previous = {
      api: 'a'.repeat(64),
      web: 'b'.repeat(64),
      assets: 'c'.repeat(64),
      webVersion: 'before-web',
      apiVersion: 'before-api',
      sharingMode: 'off' as const,
    };
    const intended = {
      ...previous,
      apiVersion: 'candidate',
      webVersion: 'candidate-web',
      api: 'd'.repeat(64),
    };
    const plan: ReleaseIntent = {
      releaseId,
      target: 'studio',
      operation: 'promote',
      schema: '0004',
      signingGeneration,
      starting: { apiVersion: previous.apiVersion, webVersion: previous.webVersion },
      intended,
    };
    const initial = stage === 'public';
    await original.write(
      key,
      null,
      JSON.stringify({ coordinator: true, target: 'studio', releaseId: 'first' }),
    );
    const at = '2026-12-01T00:00:00.000Z';
    await permanent.write(
      key,
      null,
      JSON.stringify({
        intent: {
          ...plan,
          releaseId: 'first',
          schema: initial ? '0003' : '0004',
          intended: previous,
        },
        ...(!initial && { signing: { approved: signingGeneration, retired: [] } }),
        phase: 'finished',
        openedAt: at,
        pending: null,
        finished: { at, result: { ...plan.starting, api: true, web: true } },
      }),
    );
    const owner = () =>
      new ReleaseOwner(original, permanent, plan, async () => ({
        defaults: defaultDescriptions,
        overrides: JSON.parse(
          String(
            await env.DB.withSession('first-primary')
              .prepare('SELECT description_overrides FROM site_content WHERE id=1')
              .first('description_overrides'),
          ),
        ),
      }));
    let blocked = true;
    const local = {
      ...env,
      RELEASE_TARGET: 'studio',
      WEB_ORIGIN: 'http://127.0.0.1:4173',
      API_ORIGIN: 'http://127.0.0.1:8787',
      SESSION_SHARING_ENABLED: 'false',
    };
    const harness = createSyntheticHarness();
    let headers = await ownerHeaders(local);
    const send = (path: string, method = 'GET', data?: object) =>
      harness.fetch(
        new Request(local.API_ORIGIN + path, {
          method,
          headers,
          ...(data && { body: JSON.stringify(data) }),
        }),
        local,
      );
    const input = {
      firstName: 'Avery',
      lastName: 'Fixture',
      email: 'example@example.invalid',
      sessionTypeId: '01K00000000000000000000003',
      sessionDate: '2027-01-01',
    };
    const created = await send('/admin/clients', 'POST', input);
    const { id } = await created.json<{ id: string }>();
    const path = '/admin/clients/' + id;
    const read = async () =>
      (await send(path)).json<{ sessionDate: string; sharingRevision: string }>();
    const noop = async () => {};
    const protect = async () => {
      expect(blocked).toBe(true);
      expect((await ops.call('schedules/pause', { releaseId })).status).toBe(200);
      const { pauseId } = await ops.status();
      let backup = '';
      await owner().perform(
        'capture',
        async () => {
          const current = JSON.parse((await permanent.read(key))!.value);
          const serving = current.writeResume
            ? ops
            : await controlFixture({
                version: previous.apiVersion,
                enabled: 'false',
              });
          const point = await serving.capture({ releaseId, pauseId });
          backup = point.backup;
        },
        { pauseId },
      );
      const snapshot = await (await env.RECOVERY.get(backup))!.json<{
        snapshot: { tables: { clients: { id: string; session_date: string }[] } };
      }>();
      return {
        pauseId,
        date: snapshot.snapshot.tables.clients.find((row) => row.id === id)!.session_date,
      };
    };
    await owner().claim(false);
    await owner().perform('block', noop);
    const before = await protect();
    expect(before.date).toBe(input.sessionDate);
    if (initial) {
      // This recovery fixture already uses the V1 tables. Model only the
      // provider's schema change and native bookmark, keeping the private
      // pause, R2 verification and owner transitions on the real coordinator.
      const outgoing = await controlFixture({ version: previous.apiVersion, enabled: 'false' });
      const { bookmark } = JSON.parse((await permanent.read(key))!.value).capture;
      let schema = '0003';
      const migration = {
        control: outgoing.call,
        inspect: async () => ({
          ...plan.starting,
          target: plan.target,
          releaseId,
          pauseId: before.pauseId,
          schema,
          bookmark,
          webBlocked: blocked,
          apiBlocked: blocked,
        }),
        apply: async () => {
          expect(schema).toBe('0003');
          schema = '0004';
        },
      };
      await expect(owner().perform('deploy-api', noop)).rejects.toThrow(/migration/);
      await owner().migrate(migration);
      expect(schema).toBe('0004');
    }
    await owner().perform('deploy-api', noop);
    await owner().perform('deploy-web', noop);
    // A refused deployment read must leave the release ready for correction.
    // Writing a resume marker here would unnecessarily rule out restoration.
    const observe = async (pair = intended) => ({
      ...pair,
      target: 'studio',
      releaseId,
      signingGeneration,
      apiBlocked: blocked,
      webBlocked: blocked,
    });
    for (const deployment of [
      { version: 'candidate', enabled: 'true' },
      { version: previous.apiVersion, enabled: 'false' },
      { version: 'candidate', enabled: '' },
    ]) {
      const wrong = await controlFixture(deployment);
      await expect(owner().resumeDeployment(before.pauseId, wrong.call, observe)).rejects.toThrow();
    }
    for (const mismatch of [
      { webVersion: previous.webVersion },
      { apiBlocked: false },
      { webBlocked: false },
      { signingGeneration: previous.api },
      { assets: previous.web },
      { releaseId: 'other' },
    ])
      await expect(
        owner().resumeDeployment(before.pauseId, ops.call, async () => ({
          ...(await observe()),
          ...mismatch,
        })),
      ).rejects.toThrow();
    const unstarted = JSON.parse((await permanent.read(key))!.value);
    expect(unstarted).toMatchObject({ phase: 'deploy-web', pending: null });
    expect(unstarted).not.toHaveProperty('writeResume');
    expect(await ops.status()).toMatchObject({ state: 'paused', writes: { state: 'closed' } });
    let posts = 0;
    const resume = () =>
      owner().resumeDeployment(
        before.pauseId,
        async (route, body) => {
          const response = await ops.call(route, body);
          if (route === 'schedules/resume') {
            posts++;
            if (stage === 'private') throw Error('lost resume reply');
          }
          return response;
        },
        observe,
      );
    if (stage === 'private') {
      await expect(resume()).rejects.toThrow('lost resume reply');
      await evictDurableObject(ops.stub());
      await expect(
        owner().resumeDeployment(before.pauseId, ops.call, () => observe(previous)),
      ).rejects.toThrow();
      await expect(
        owner().resumeDeployment(
          before.pauseId,
          async (route) =>
            route === 'schedules/status'
              ? Response.json({ writes: { state: 'open' } })
              : ops.call(route),
          observe,
        ),
      ).rejects.toThrow();
      await resume();
    } else await resume();
    expect(posts).toBe(1);
    const attempt = await owner().beginOpening();
    if (stage === 'public') {
      expect((await ops.call('release/settings/hold', attempt)).status).toBe(200);
      const snapshot = { ...intended, releaseId, apiBlocked: true, webBlocked: true };
      await expect(
        owner().perform(
          'open',
          async () => {
            blocked = false;
            throw Error('lost edge reply');
          },
          {
            ...attempt,
            probe: {
              ...snapshot,
              signingGeneration,
              target: 'studio',
              pauseId: before.pauseId,
              checkedAt: new Date().toISOString(),
              ownerActivity: true,
              issued: 0,
              sent: 0,
              owner: 'session_sharing_off',
              clients: Array(4).fill('not_available'),
            },
            delivery: {
              ...snapshot,
              inquiryRunId: 'inquiries',
              senderProfileId: previous.web,
              destinationProfileId: previous.api,
            },
          },
        ),
      ).rejects.toThrow('lost edge reply');
    }
    const changed = '2027-02-03';
    const saved = await send(path, 'PUT', {
      ...input,
      expectedRevision: (await read()).sharingRevision,
      sessionDate: changed,
    });
    expect(saved.status).toBe(200);
    const requestId = saved.headers.get('X-Request-Id');
    await evictDurableObject(ops.stub());
    expect(blocked).toBe(stage === 'private');
    if (stage === 'public') {
      await owner().reconcile('open', async () => !blocked);
      await expect(owner().finish({ api: false, web: true, ...plan.starting })).rejects.toThrow();
    } else {
      await expect(
        owner().perform('open', noop, { probe: { owner: 'unauthorized' } }),
      ).rejects.toThrow();
      expect((await ops.call('release/settings/hold', attempt)).status).toBe(200);
    }
    await owner().perform('block', async () => {
      blocked = true;
    });
    await owner().confirmOpening(attempt.openingId, {
      target: 'studio',
      apiBlocked: blocked,
      webBlocked: blocked,
    });
    expect((await ops.call('release/settings/release', attempt)).status).toBe(200);
    const current = await protect();
    expect(current.date).toBe(changed);
    expect(current.pauseId).not.toBe(before.pauseId);
    const pair = initial ? { ...intended, apiVersion: 'repair' } : previous;
    const recover = (evidence: object) =>
      owner().perform('rollback', noop, { pair, excludedKeys: [], signingGeneration, ...evidence });
    await expect(recover({})).rejects.toThrow();
    for (const strategy of ['backup', 'bookmark'])
      await expect(recover({ strategy, sourcePauseId: before.pauseId })).rejects.toThrow();
    if (initial)
      await expect(
        recover({ pair: previous, strategy: 'code', sourcePauseId: current.pauseId }),
      ).rejects.toThrow();
    await recover({ strategy: initial ? 'repair' : 'code', sourcePauseId: current.pauseId });
    const restored = await controlFixture({ version: pair.apiVersion, enabled: 'false' });
    await expect(
      owner().resumeDeployment(current.pauseId, restored.call, observe),
    ).rejects.toThrow();
    await owner().resumeDeployment(current.pauseId, restored.call, () => observe(pair));
    headers = await ownerHeaders(local);
    expect((await read()).sessionDate).toBe(changed);
    expect(
      await env.DB.prepare(
        "SELECT count(*) n FROM audit_events WHERE action='client.edited' AND outcome='ok' AND request_id=?",
      )
        .bind(requestId)
        .first('n'),
    ).toBe(1);
    const inbox = await harness.fetch(
      new Request(local.API_ORIGIN + '/__test/messages', {
        headers: { 'X-Synthetic-Test': 'local-only' },
      }),
      local,
    );
    expect(await inbox.json()).toMatchObject({ attempts: 0, count: 0 });
    expect(blocked).toBe(true);
  },
);
