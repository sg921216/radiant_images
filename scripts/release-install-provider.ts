import { z } from '../packages/shared/src/validation';

const worker = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const version = z.uuid();
const list = z.object({
  deployments: z
    .array(
      z.object({
        created_on: z.iso.datetime({ offset: true }),
        versions: z.array(z.object({ version_id: version, percentage: z.number() })),
      }),
    )
    .nonempty(),
});
const scriptVersions = z.object({
  items: z.array(
    z.object({
      id: version,
      annotations: z.record(z.string(), z.unknown()).nullish(),
    }),
  ),
});
const migrations = [
  z.object({ name: z.literal('0001_initial.sql') }),
  z.object({ name: z.literal('0002_lifecycle.sql') }),
  z.object({ name: z.literal('0003_restore_state.sql') }),
] as const;
const journal = (schema: '0003' | '0004') =>
  z.tuple([
    z.object({
      success: z.literal(true),
      results:
        schema === '0003'
          ? z.tuple(migrations)
          : z.tuple([...migrations, z.object({ name: z.literal('0004_radiant_v1.sql') })]),
    }),
  ]);

export function installationProvider(
  values: Record<string, string | undefined>,
  call: typeof fetch = fetch,
) {
  const account = z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .parse(values.CLOUDFLARE_ACCOUNT_ID);
  const database = version.parse(values.D1_DATABASE_ID);
  const scripts = {
    api: 'workers/scripts/' + worker.parse(values.API_WORKER_NAME),
    web: 'workers/scripts/' + worker.parse(values.WEB_WORKER_NAME),
  };
  const token = values.CLOUDFLARE_API_TOKEN;
  if (!token || scripts.api === scripts.web) throw Error('Incomplete installation scope');
  async function request(path: string, method = 'GET', body?: object) {
    const response = await call(
      'https://api.cloudflare.com/client/v4/accounts/' + account + '/' + path,
      {
        method,
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        ...(body && { body: JSON.stringify(body) }),
      },
    );
    if (!response.ok) throw Error('Installation request failed (' + response.status + ')');
    const reply = z
      .object({ success: z.literal(true), result: z.unknown() })
      .parse(await response.json());
    return reply.result;
  }
  async function current(script: string) {
    const { deployments } = list.parse(await request(script + '/deployments'));
    deployments.sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on));
    const latest = deployments[0]!;
    if (
      latest.versions.length !== 1 ||
      latest.versions[0]?.percentage !== 100 ||
      (deployments[1] && Date.parse(deployments[1].created_on) === Date.parse(latest.created_on))
    )
      throw Error('Expected one active Worker version');
    return latest.versions[0].version_id;
  }
  const cronPath = scripts.api + '/schedules';
  async function deployVersion(service: keyof typeof scripts, id: string) {
    await request(scripts[service] + '/deployments', 'POST', {
      strategy: 'percentage',
      versions: [{ version_id: version.parse(id), percentage: 100 }],
    });
  }
  return {
    async verifyAvailable(pair: { apiVersion: string; webVersion: string }) {
      for (const service of ['api', 'web'] as const) {
        const expected = version.parse(service === 'api' ? pair.apiVersion : pair.webVersion);
        z.object({ id: z.literal(expected) }).parse(
          await request(scripts[service] + '/versions/' + expected),
        );
      }
    },
    async bookmark() {
      const row = z
        .object({ bookmark: z.string().min(1).max(256) })
        .parse(await request('d1/database/' + database + '/time_travel/bookmark'));
      return row.bookmark;
    },
    async descriptions() {
      const [row] = z
        .tuple([
          z.object({
            success: z.literal(true),
            results: z.tuple([z.object({ description_overrides: z.string() })]),
          }),
        ])
        .parse(
          await request('d1/database/' + database + '/query', 'POST', {
            sql: 'SELECT description_overrides FROM site_content WHERE id=1',
          }),
        );
      return row.results[0];
    },
    async approved() {
      const [images] = z
        .tuple([
          z.object({
            success: z.literal(true),
            results: z.array(z.object({ id: z.ulid() })).max(60),
          }),
        ])
        .parse(
          await request('d1/database/' + database + '/query', 'POST', {
            sql: 'SELECT id FROM gallery_images ORDER BY sort_order',
          }),
        );
      return images.results.map((image) => image.id);
    },
    async inspect(expected: '0003' | '0004' = '0003') {
      const [apiVersion, webVersion, config, schema] = await Promise.all([
        current(scripts.api),
        current(scripts.web),
        request(cronPath),
        request('d1/database/' + database + '/query', 'POST', {
          sql: 'SELECT name FROM d1_migrations ORDER BY id',
        }),
      ]);
      journal(expected).parse(schema);
      const { schedules } = z
        .object({ schedules: z.array(z.object({ cron: z.string() })) })
        .parse(config);
      return { apiVersion, webVersion, schema: expected, crons: schedules.map((row) => row.cron) };
    },
    async schedules(crons: string[]) {
      await request(
        cronPath,
        'PUT',
        crons.map((cron) => ({ cron })),
      );
    },
    async lookup(service: keyof typeof scripts, tag: string) {
      const { items } = scriptVersions.parse(await request(scripts[service] + '/versions'));
      const matches = items.filter((v) => v.annotations?.['workers/tag'] === tag);
      if (matches.length !== 1) throw Error('Interrupted upload needs provider reconciliation');
      return matches[0]!.id;
    },
    deploy: (id: string) => deployVersion('api', id),
    deployWeb: (id: string) => deployVersion('web', id),
  };
}
