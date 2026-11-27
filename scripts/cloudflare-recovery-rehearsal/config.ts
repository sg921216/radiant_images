import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

export function questionnaireConfig(base: ReturnType<typeof recoveryConfig>, main: string) {
  return {
    name: base.name + '-questionnaire',
    main,
    compatibility_date: base.compatibility_date,
    compatibility_flags: base.compatibility_flags,
    workers_dev: false,
    preview_urls: false,
    routes: [],
    dev: { ip: '127.0.0.1', port: 8797 },
    d1_databases: base.d1_databases.map(({ binding, database_id, database_name }) => ({
      binding,
      database_id,
      database_name,
      remote: true,
    })),
    vars: {
      ...base.vars,
      OWNER_ALLOWLIST: 'owner@example.invalid',
      RATE_LIMIT_KEY: randomBytes(32).toString('hex'),
    },
    observability: { enabled: false },
  };
}

export function recoveryDirectory(run?: string) {
  if (!run) return '.wrangler/recovery-rehearsal';
  if (!/^\d{8}-[a-f0-9]{6}$/.test(run)) throw new Error('Invalid isolated recovery run.');
  return '.wrangler/recovery-rehearsal/' + run;
}

export function recoveryConfig(suffix: string, databaseId: string) {
  if (
    !/^\d{8}-[a-f0-9]{6}$/.test(suffix) ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(databaseId)
  )
    throw new Error('Invalid isolated recovery identity.');
  const name = `radiant-recovery-${suffix}`;
  return {
    name,
    main: resolve('scripts/cloudflare-recovery-rehearsal/worker.ts'),
    compatibility_date: '2026-11-14',
    compatibility_flags: ['nodejs_compat'],
    workers_dev: false,
    preview_urls: false,
    routes: [],
    durable_objects: {
      bindings: [{ name: 'SCHEDULED_OPERATIONS', class_name: 'RehearsalScheduledOperations' }],
    },
    migrations: [
      { tag: 'scheduled-operations-v1', new_sqlite_classes: ['RehearsalScheduledOperations'] },
    ],
    vars: {
      REHEARSAL_TARGET: 'disposable-recovery',
      REHEARSAL_RUN: suffix,
      WEB_ORIGIN: 'https://web.rehearsal.invalid',
      API_ORIGIN: 'https://api.rehearsal.invalid',
    },
    d1_databases: [
      {
        binding: 'DB',
        database_name: name,
        database_id: databaseId,
        migrations_dir: resolve('apps/api/src/db/migrations'),
      },
    ],
    r2_buckets: [
      { binding: 'MEDIA', bucket_name: `${name}-media` },
      { binding: 'RECOVERY', bucket_name: `${name}-recovery` },
    ],
    triggers: { crons: ['* * * * *'] },
    observability: {
      enabled: true,
      head_sampling_rate: 1,
      logs: { enabled: true, invocation_logs: true },
      traces: { enabled: true, head_sampling_rate: 1 },
    },
  };
}
