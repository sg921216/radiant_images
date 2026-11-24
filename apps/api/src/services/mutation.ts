import { ulid } from 'ulid';
import { audit, fallbackAudit, sanitizedDetail, type AuditEvent } from './audit';
export async function auditedMutation(
  db: D1Database,
  statements: D1PreparedStatement[],
  event: AuditEvent,
  { requireLastChange = false }: { requireLastChange?: boolean } = {},
) {
  // For a guarded update, record its actual outcome in the same transaction.
  const outcome = requireLastChange ? "CASE WHEN changes() > 0 THEN 'ok' ELSE 'error' END" : "'ok'";
  const entry = db
    .prepare(
      `INSERT INTO audit_events (id,actor,action,outcome,request_id,entity_type,entity_id,detail) VALUES(?,?,?,${outcome},?,?,?,?)`,
    )
    .bind(
      ulid(),
      event.actor,
      event.action,
      event.requestId,
      event.entityType ?? null,
      event.entityId ?? null,
      JSON.stringify(sanitizedDetail(event.detail)),
    );
  try {
    const results = await db.batch([...statements, entry]);
    return !requireLastChange || (results[statements.length - 1]?.meta.changes ?? 0) > 0;
  } catch (error) {
    try {
      await audit(db, { ...event, outcome: 'error', detail: { code: 'mutation_failed' } });
    } catch {
      fallbackAudit({ ...event, outcome: 'error' }, 'audit_write_failed');
    }
    throw error;
  }
}
