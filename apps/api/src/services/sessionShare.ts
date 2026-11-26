// The release operator calls this with admissions closed and the outgoing generation recorded.
export async function retireSessionGeneration(db: D1Database, generation: string, at: Date) {
  if (!generation.trim()) throw new Error('Missing outgoing session generation');
  const active = 'FROM client_session_links WHERE generation_id=? AND retired_at IS NULL';
  const links = `SELECT id ${active}`;
  const [, , , retired] = await db.batch([
    db.prepare(`DELETE FROM client_session_codes WHERE link_id IN (${links})`).bind(generation),
    db.prepare(`DELETE FROM client_session_grants WHERE link_id IN (${links})`).bind(generation),
    db
      .prepare(
        `UPDATE clients SET sharing_revision=lower(hex(randomblob(16))) WHERE id IN (SELECT client_id ${active})`,
      )
      .bind(generation),
    db
      .prepare(
        `UPDATE client_session_links SET token_hash=NULL,recipient_hash=NULL,
      retired_at=?,send_times='[]',wrong_times='[]' WHERE generation_id=? AND retired_at IS NULL`,
      )
      .bind(at.toISOString(), generation),
  ]);
  return retired!.meta.changes;
}
