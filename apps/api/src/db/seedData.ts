import rows from './local-seed.json' with { type: 'json' };
export function localSeedRows(build: '001' | 'V1' = 'V1') {
  return rows.filter((row) => build === 'V1' || row.schemaVersion !== 2);
}
export async function seedLocalDatabase(
  db: D1Database,
  local: boolean,
  build: '001' | 'V1' = 'V1',
): Promise<void> {
  if (!local) throw new Error('Synthetic seeding is local-only');
  await db.batch(localSeedRows(build).map((row) => db.prepare(row.sql).bind(...row.values)));
}
