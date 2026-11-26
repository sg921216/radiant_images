import type { Row } from './backupFormat';

// The repair receipt is transient. Only this ordinary, redacted message belongs in history.
export const confirmedHistorySql = `SELECT issuance_id AS id, client_id, NULL AS template_id,
  NULL AS questionnaire_invite_id, 'Session verification' AS subject, '[access code omitted]' AS body,
  gmail_message_id, accepted_at AS sent_at FROM verification_history_receipts WHERE accepted_at IS NOT NULL`;

export function mergeConfirmedHistory(history: Row[], confirmed: Row[]) {
  const byId = new Map(history.map((row) => [row.id, row]));
  for (const row of confirmed) {
    const existing = byId.get(row.id);
    if (existing && Object.keys(row).some((key) => row[key] !== existing[key]))
      throw new Error('backup_history_conflict');
    byId.set(row.id, row);
  }
  return [...byId.values()];
}
export function historyRepairStatements(db: D1Database) {
  // An identical row needs no insert. A conflicting row hits its primary key and rolls
  // back the entire batch, preserving the receipt for investigation.
  return [
    db.prepare(`INSERT INTO client_emails(id,client_id,template_id,questionnaire_invite_id,subject,body,gmail_message_id,sent_at)
    SELECT r.* FROM (${confirmedHistorySql}) r WHERE NOT EXISTS (
      SELECT 1 FROM client_emails e WHERE e.id=r.id AND e.client_id=r.client_id
      AND e.template_id IS NULL AND e.questionnaire_invite_id IS NULL AND e.subject=r.subject
      AND e.body=r.body AND e.gmail_message_id=r.gmail_message_id AND e.sent_at=r.sent_at)`),
    db.prepare('DELETE FROM verification_history_receipts WHERE accepted_at IS NOT NULL'),
  ];
}
