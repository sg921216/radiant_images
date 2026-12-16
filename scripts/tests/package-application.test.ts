import { expect, test } from 'vitest';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createTestHarness } from 'wrangler';
import { createHash } from 'node:crypto';
import type { Env } from '../../apps/api/src/env';
import { ownerHeaders } from '../../apps/api/tests/helpers/owner';
import { seedLocalDatabase } from '../../apps/api/src/db/seedData';
import { SERVICE_CATEGORY_IDS } from '../../packages/shared/src';
import { probeSharing } from '../release-probe';
import { join, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { packageApplication } from '../package-application';
import { unpackRelease } from '../release-package';
import { privateCandidateConfigs } from '../private-browser/prepare-rehearsal';

async function exercisePackage(
  directory: string,
  pair: ReturnType<typeof privateCandidateConfigs>,
  mode: 'on' | 'off',
) {
  const credential = crypto.randomUUID();
  const digest = createHash('sha256').update(credential).digest('hex');
  const inspector = {
    name: 'ri-offline-inspector',
    main: 'inspector.mjs',
    compatibility_date: '2026-11-13',
    services: [{ binding: 'CONTROL', service: pair.api.name, entrypoint: 'ReleaseOperations' }],
  };
  writeFileSync(
    join(directory, 'inspector.mjs'),
    'export default {fetch(){return new Response(null,{status:404})}}',
  );
  const workers = Object.entries({ ...pair, inspector }).map(([name, config]) => {
    const configPath = join(directory, name + '.jsonc');
    writeFileSync(configPath, JSON.stringify(config));
    return {
      configPath,
      ...(name === 'api' && {
        vars: {
          OWNER_ALLOWLIST: 'owner@example.invalid',
          AUTH_KEY: crypto.randomUUID(),
          RATE_LIMIT_KEY: crypto.randomUUID(),
          RELEASE_CREDENTIALS: JSON.stringify({ [digest]: 'release-operator' }),
        },
      }),
    };
  });
  const server = createTestHarness({ root: directory, workers });
  try {
    await server.listen();
    const api = server.getWorker<Env>(pair.api.name);
    const env = await api.getEnv();
    const { CONTROL } = await server.getWorker<{ CONTROL: Fetcher }>(inspector.name).getEnv();
    const read = await CONTROL.fetch('https://control.invalid/v1/release/mode', {
      headers: { Authorization: 'Bearer ' + credential },
    });
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ sharingMode: mode, apiVersion: expect.any(String) });
    // A package without this private operation could not continue a rotation
    // after deployment. A malformed command must reach validation without a claim.
    const response = await CONTROL.fetch('https://control.invalid/v1/release/rotation', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + credential },
      body: '{}',
    });
    expect(response.status).toBe(400);
    await api.applyD1Migrations('DB');
    await seedLocalDatabase(env.DB, true);
    const web = server.getWorker(pair.web.name);
    expect((await web.fetch('/portfolio')).status).toBe(200);
    const headers = await ownerHeaders(env, new Date(Date.now() - 60000));
    const send = async (path: string, method: string, data?: object) => {
      const result = await api.fetch(path, {
        method,
        headers: path.startsWith('/admin/') ? headers : { 'Content-Type': 'application/json' },
        ...(data && { body: JSON.stringify(data) }),
      });
      return new Response(await result.arrayBuffer(), { status: result.status });
    };
    const created = await send('/admin/clients', 'POST', {
      firstName: 'Fixture',
      lastName: 'Portrait',
      email: 'synthetic@example.invalid',
      sessionTypeId: SERVICE_CATEGORY_IDS.family,
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const measure = async () => ({
      lastSeen: await env.DB.prepare('SELECT last_seen_at FROM sessions').first<string>(
        'last_seen_at',
      ),
      issued: await env.DB.prepare('SELECT count(*) n FROM client_session_codes').first<number>(
        'n',
      ),
      sent: (await env.DB.prepare('SELECT count(*) n FROM client_emails').first<number>('n'))!,
    });
    const proof = await probeSharing({
      clientId: id,
      webOrigin: pair.api.vars.WEB_ORIGIN,
      mode,
      send,
      measure,
    });
    expect(proof).toMatchObject({ sharingMode: mode, ownerActivity: true, issued: 0, sent: 0 });
    expect((await measure()).sent).toBe(0);
  } finally {
    await server.close();
  }
}

test(
  'the offline V1 ZIP contains the production API, renderer and matching browser build',
  { timeout: 60000 },
  async () => {
    const parent = realpathSync(tmpdir());
    const directory = realpathSync(mkdtempSync(join(parent, 'ri-v1-package-')));
    if (dirname(directory) !== parent || !basename(directory).startsWith('ri-v1-package-'))
      throw Error('Unexpected package fixture path');
    try {
      const supplied = process.env.RI_V1_ZIP;
      const values = supplied
        ? {
            WEB_ORIGIN: process.env.WEB_ORIGIN!,
            API_ORIGIN: process.env.API_ORIGIN!,
            TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY!,
            PUBLIC_CONTACT_EMAIL: process.env.PUBLIC_CONTACT_EMAIL!,
          }
        : {
            WEB_ORIGIN: 'https://web.release-fixture.dev',
            API_ORIGIN: 'https://api.release-fixture.dev',
            TURNSTILE_SITE_KEY: 'fixture-public-site-key',
            PUBLIC_CONTACT_EMAIL: 'hello@release-fixture.dev',
          };
      const zip = supplied ?? join(directory, 'candidate.zip');
      const pin = supplied ? undefined : await packageApplication(zip, values);
      const archive = join(directory, 'archive');
      const manifests = unpackRelease(
        readFileSync(zip),
        pin?.package ?? process.env.RI_V1_SHA256!,
        archive,
      );
      const digests = {
        api: manifests.api.sha256,
        web: manifests.web.sha256,
        assets: manifests.assets.sha256,
      };
      if (pin) expect(pin).toMatchObject({ ...digests, delivery: digests.api });
      const read = (path: string) => readFileSync(join(archive, path), 'utf8');
      expect.soft(read('api/index.js')).toContain('TrialApi');
      expect.soft(read('api/index.js')).toContain('ReleaseOperations');
      expect.soft(read('web/worker.js')).toContain('/public/v1/bootstrap');
      const client = manifests.assets.files
        .filter((f) => f.path.endsWith('.js'))
        .map((f) => read('assets/' + f.path))
        .join('\n');
      for (const expected of ['/public/v1/bootstrap', values.API_ORIGIN, values.TURNSTILE_SITE_KEY])
        expect.soft(client.includes(expected), expected).toBe(true);
      expect(read('assets/portfolio/index.html')).toContain(values.WEB_ORIGIN + '/portfolio');
      expect(read('assets/security-policy.json')).toContain(values.API_ORIGIN);
      expect(read('assets/contact/index.html')).toContain(values.PUBLIC_CONTACT_EMAIL);
      const configure = (web: string, api: string, mode: 'off' | 'on' = 'off') =>
        privateCandidateConfigs(
          { target: 'private-candidate', run: 'review' },
          crypto.randomUUID(),
          web,
          api,
          { archive, digests, mode },
        );
      expect(() => configure(values.WEB_ORIGIN, values.API_ORIGIN)).not.toThrow();
      expect
        .soft(() => configure('https://other.release-fixture.dev', values.API_ORIGIN))
        .toThrow(/origin/i);
      expect
        .soft(() => configure(values.WEB_ORIGIN, 'https://other.release-fixture.dev'))
        .toThrow(/origin/i);
      for (const mode of ['on', 'off'] as const)
        await exercisePackage(
          directory,
          configure(values.WEB_ORIGIN, values.API_ORIGIN, mode),
          mode,
        );
    } finally {
      rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  },
);
