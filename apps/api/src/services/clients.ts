import { clientSchema, sharingRevisionSchema, type Client } from '@radiant/shared';
import { ApiFault } from '../middleware/validate';
const clientColumns =
  'c.id,c.first_name AS firstName,c.last_name AS lastName,c.email,c.phone,c.session_type_id AS sessionTypeId,t.name AS sessionTypeName,c.session_date AS sessionDate,c.notes,c.created_at AS createdAt';
const clientTables = 'FROM clients c JOIN categories t ON t.id=c.session_type_id';
const editableClient = clientSchema.extend({ sharingRevision: sharingRevisionSchema });
export async function listClients(db: D1Database, query: string) {
  const { results } = await db
    .prepare(
      `SELECT ${clientColumns} ${clientTables} WHERE instr(lower(c.first_name),lower(?))>0 OR instr(lower(c.last_name),lower(?))>0 OR instr(lower(c.email),lower(?))>0 ORDER BY c.last_name,c.first_name,c.id`,
    )
    .bind(query, query, query)
    .all();
  return results.map((row) => clientSchema.parse(row));
}
export async function getClient(db: D1Database, id: string): Promise<Client> {
  const row = await db
    .prepare(`SELECT ${clientColumns} ${clientTables} WHERE c.id=?`)
    .bind(id)
    .first();
  if (!row) throw new ApiFault(404, 'not_found', 'This client was not found.');
  return clientSchema.parse(row);
}
export async function getEditableClient(db: D1Database, id: string) {
  const row = await db
    .prepare(
      `SELECT ${clientColumns},c.sharing_revision AS sharingRevision ${clientTables} WHERE c.id=?`,
    )
    .bind(id)
    .first();
  if (!row) throw new ApiFault(404, 'not_found', 'This client was not found.');
  return editableClient.parse(row);
}
export async function clientDetail(db: D1Database, id: string, now: Date) {
  const client = await getEditableClient(db, id);
  const [emails, checklist, invites] = await Promise.all([
    db
      .prepare(
        'SELECT id,template_id AS templateId,questionnaire_invite_id AS questionnaireInviteId,subject,body,sent_at AS sentAt FROM client_emails WHERE client_id=? ORDER BY sent_at DESC,id DESC',
      )
      .bind(id)
      .all(),
    db
      .prepare(
        'SELECT s.item_id AS itemId,i.label,s.completed_at AS completedAt FROM client_checklist_state s JOIN checklist_items i ON i.id=s.item_id WHERE s.client_id=? ORDER BY i.sort_order,i.id',
      )
      .bind(id)
      .all(),
    db
      .prepare(
        'SELECT i.id,i.sent_at AS sentAt,i.expires_at AS expiresAt,i.submitted_at AS submittedAt,i.questions_snapshot AS questionsSnapshot,r.answers FROM questionnaire_invites i LEFT JOIN questionnaire_responses r ON r.invite_id=i.id WHERE i.client_id=? ORDER BY i.sent_at DESC,i.id DESC',
      )
      .bind(id)
      .all<{
        id: string;
        sentAt: string;
        expiresAt: string;
        submittedAt: string | null;
        questionsSnapshot: string;
        answers: string | null;
      }>(),
  ]);
  return {
    ...client,
    emails: emails.results,
    checklist: checklist.results,
    questionnaires: invites.results.map((invite) => ({
      ...invite,
      questionsSnapshot: JSON.parse(invite.questionsSnapshot),
      answers: invite.answers ? JSON.parse(invite.answers) : null,
      status: invite.submittedAt
        ? 'submitted'
        : invite.expiresAt <= now.toISOString()
          ? 'expired'
          : 'pending',
    })),
  };
}
