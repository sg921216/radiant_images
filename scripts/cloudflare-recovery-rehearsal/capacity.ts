import type { Env } from '../../apps/api/src/env';
import { databaseVersion } from '../../apps/api/src/services/backupFormat';

type Bindings = Env & { REHEARSAL_RUN?: string; REHEARSAL_TARGET?: string };
// Two accepted messages per month for 24 months, then five per day for seven days.
const population = `WITH RECURSIVE sequence(n) AS (VALUES(0) UNION ALL SELECT n+1 FROM sequence WHERE n<82),
  people(client_id,i) AS (SELECT id,ROW_NUMBER() OVER (ORDER BY id)-1 FROM clients)`;
async function counts(db: D1Database) {
  const results = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM clients) AS clients,
    (SELECT COUNT(*) FROM client_emails WHERE id GLOB '63*') AS historical,
    (SELECT COUNT(*) FROM client_emails WHERE id GLOB '64*') AS peak,
    (SELECT COUNT(*) FROM client_emails WHERE id GLOB '65*') AS ordinary,
    (SELECT COUNT(*) FROM audit_events WHERE id GLOB '66*') AS audits`,
    )
    .first<{
      clients: number;
      historical: number;
      peak: number;
      ordinary: number;
      audits: number;
    }>();
  if (!results) throw new Error('Missing volume counts.');
  return results;
}
export async function capacityFixture(request: Request, env: Bindings) {
  if (
    request.method !== 'POST' ||
    env.REHEARSAL_TARGET !== 'disposable-recovery' ||
    !env.REHEARSAL_RUN
  )
    return new Response(null, { status: 404 });
  if (request.headers.get('X-Rehearsal-Run') !== env.REHEARSAL_RUN)
    return new Response(null, { status: 409 });
  if (
    (await request.json<{ action?: string }>()).action !== 'seed' ||
    (await databaseVersion(env.DB)) !== 2
  )
    return new Response(null, { status: 400 });
  const before = await counts(env.DB);
  let rowsWritten = 0;
  if (
    !before.historical &&
    !before.peak &&
    !before.ordinary &&
    !before.audits &&
    before.clients <= 200
  ) {
    const at = new Date().toISOString();
    const results = await env.DB.batch([
      env.DB.prepare(
        `WITH RECURSIVE sequence(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM sequence WHERE n<200)
        INSERT INTO clients(id,first_name,last_name,email,session_type_id)
        SELECT printf('62%024d',n),'Synthetic','Volume',printf('capacity-%d@example.invalid',n),'01K00000000000000000000003'
        FROM sequence WHERE n<=?`,
      ).bind(200 - before.clients),
      env.DB.prepare(
        population +
          `
        INSERT INTO client_emails(id,client_id,subject,body,gmail_message_id,sent_at)
        SELECT printf(CASE WHEN n<48 THEN '63%024d' ELSE '64%024d' END,83*i+n),client_id,
        'Session verification','[access code omitted]',lower(hex(randomblob(16))),
        CASE WHEN n<48 THEN strftime('%Y-%m-%dT%H:%M:%fZ',?,'-7 days',printf('-%d months',24-n/2),printf('+%d days',7*(n%2)))
          ELSE strftime('%Y-%m-%dT%H:%M:%fZ',?,printf('-%d hours',4*(82-n)+(82-n)/5*4)) END
        FROM people CROSS JOIN sequence`,
      ).bind(at, at),
      env.DB.prepare(
        population +
          `
        INSERT INTO client_emails(id,client_id,subject,body,gmail_message_id,sent_at)
        SELECT printf('65%024d',2*i+n),client_id,'Session arrangements','Synthetic ordinary studio correspondence.',lower(hex(randomblob(16))),
        strftime('%Y-%m-%dT%H:%M:%fZ',?,printf('-%d years',n)) FROM people CROSS JOIN sequence WHERE n<2`,
      ).bind(at),
      env.DB.prepare(
        population +
          `
        INSERT INTO audit_events(id,at,actor,action,entity_type,entity_id,outcome,request_id,detail)
        SELECT printf('66%024d',24*i+n),strftime('%Y-%m-%dT%H:%M:%fZ',?,printf('-%d months',n)),
        'owner@example.invalid','client.updated','client',client_id,'ok',lower(hex(randomblob(16))),NULL
        FROM people CROSS JOIN sequence WHERE n<24`,
      ).bind(at),
    ]);
    rowsWritten = results.reduce((sum, r) => sum + r.meta.rows_written, 0);
  }
  const result = await counts(env.DB);
  if (
    result.clients !== 200 ||
    result.historical !== 9600 ||
    result.peak !== 7000 ||
    result.ordinary !== 400 ||
    result.audits !== 4800
  )
    return Response.json({ ok: false, issue: 'incomplete_capacity_fixture' }, { status: 409 });
  return Response.json({ ...result, rowsWritten });
}
