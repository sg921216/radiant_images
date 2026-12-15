import { ulid } from 'ulid';
import { audit, fallbackAudit, sanitizedDetail, type AuditEvent } from './audit';
export function mutationAudit(
  db: D1Database,
  event: AuditEvent,
  {
    requireLastChange = false,
    skipUnchanged = false,
  }: { requireLastChange?: boolean; skipUnchanged?: boolean },
) {
  // For a guarded update, record its actual outcome in the same transaction.
  const outcome = requireLastChange ? "CASE WHEN changes() > 0 THEN 'ok' ELSE 'error' END" : "'ok'";
  return db
    .prepare(
      `INSERT INTO audit_events (id,actor,action,outcome,request_id,entity_type,entity_id,detail) SELECT ?,?,?,${outcome},?,?,?,? ${skipUnchanged ? 'WHERE changes()>0' : ''}`,
    )
    .bind(
      event.action === 'client.edited' ? event.requestId : ulid(),
      event.actor,
      event.action,
      event.requestId,
      event.entityType ?? null,
      event.entityId ?? null,
      JSON.stringify(sanitizedDetail(event.detail)),
    );
}
export async function auditedMutation(
  db: D1Database,
  statements: D1PreparedStatement[],
  event: AuditEvent,
  {
    requireLastChange = false,
    skipUnchanged = false,
    after = [],
  }: {
    requireLastChange?: boolean;
    skipUnchanged?: boolean;
    after?: D1PreparedStatement[];
  } = {},
) {
  const entry = mutationAudit(db, event, { requireLastChange, skipUnchanged });
  try {
    const results = await db.batch([...statements, entry, ...after]);
    return (
      !(requireLastChange || skipUnchanged) ||
      (results[statements.length - 1]?.meta.changes ?? 0) > 0
    );
  } catch (error) {
    try {
      // A cancellation (or a successful batch whose reply was lost) already
      // owns this operation's only terminal event.
      if (
        event.action !== 'client.edited' ||
        !(await db.prepare('SELECT id FROM audit_events WHERE id=?').bind(event.requestId).first())
      )
        await audit(db, { ...event, outcome: 'error', detail: { code: 'mutation_failed' } });
    } catch {
      fallbackAudit({ ...event, outcome: 'error' }, 'audit_write_failed');
    }
    throw error;
  }
}
