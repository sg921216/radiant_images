import { ApiFault } from '../middleware/validate';
import type { AuditEvent } from './audit';
import { auditedMutation } from './mutation';

export type CopyPage = 'about' | 'maternity' | 'newborn' | 'family';
type Section = 'pricing' | 'faq' | CopyPage;
export class PublicationRefusal extends ApiFault {
  constructor(
    public section: Section,
    missing: boolean,
  ) {
    super(
      missing ? 428 : 412,
      missing ? 'edit_version_required' : 'stale_edit',
      missing
        ? 'Keep this draft open. Open the current editor in a new tab, review the published section and save the edits you want to apply.'
        : 'This section has changed. Review the latest publication before saving.',
    );
  }
}
export function reviewedTag(section: Section, header: string | undefined) {
  if (!header || !/^"[0-9a-f]{32}"$/.test(header))
    throw new PublicationRefusal(section, header === undefined);
  return header.slice(1, -1);
}
export async function readPublication(
  db: D1Database,
  section: Section,
  statement: D1PreparedStatement,
) {
  const [state, content] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT ${section}_revision AS revision FROM site_content WHERE id=1`),
    statement,
  ]);
  const revision = state?.results[0]?.revision;
  if (typeof revision !== 'string' || !content)
    throw new ApiFault(500, 'content_unavailable', 'Published content is unavailable.');
  return { etag: `"${revision}"`, rows: content.results };
}
export async function publishSection(
  db: D1Database,
  section: Section,
  expected: string,
  event: AuditEvent,
  changes: (guard: string) => D1PreparedStatement[],
) {
  const column = section + '_revision';
  const next = crypto.randomUUID().replaceAll('-', '');
  // Only the transaction that swaps the reviewed tag may change its dependent rows.
  const guard = `EXISTS(SELECT 1 FROM site_content WHERE id=1 AND ${column}='${next}')`;
  const accepted = await auditedMutation(
    db,
    [
      db
        .prepare(`UPDATE site_content SET ${column}=? WHERE id=1 AND ${column}=?`)
        .bind(next, expected),
    ],
    event,
    { skipUnchanged: true, after: changes(guard) },
  );
  if (!accepted) throw new PublicationRefusal(section, false);
  return `"${next}"`;
}
