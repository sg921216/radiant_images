import { ApiFault } from '../middleware/validate';
import type { AuditEvent } from './audit';
import { auditedMutation } from './mutation';
import type { Context } from 'hono';
import type { AppEnv } from '../env';

export type CopyPage = 'about' | 'maternity' | 'newborn' | 'family';
type Section =
  'pricing' | 'faq' | 'categories' | 'testimonials' | 'home' | 'descriptions' | 'social' | CopyPage;
export const publicationActions: Record<Section, string> = {
  pricing: 'pricing.published',
  faq: 'content.faq_saved',
  categories: 'content.categories_saved',
  testimonials: 'content.testimonials_saved',
  home: 'content.home_saved',
  descriptions: 'content.descriptions_saved',
  social: 'content.social_saved',
  about: 'content.page_saved',
  maternity: 'content.page_saved',
  newborn: 'content.page_saved',
  family: 'content.page_saved',
};
const editorPaths = new Map<string, Section>([
  ['/admin/categories', 'categories'],
  ['/admin/testimonials', 'testimonials'],
  ['/admin/home', 'home'],
  ['/admin/page-descriptions', 'descriptions'],
  ['/admin/social-links', 'social'],
]);
export function ownerSaveSection(method: string, path: string) {
  return method === 'PUT' ? editorPaths.get(path.replace(/\/$/, '')) : undefined;
}
export function publicationEvent(c: Context<AppEnv>, section: Section): AuditEvent {
  return {
    actor: c.get('owner').email,
    action: publicationActions[section],
    outcome: 'ok',
    requestId: c.get('requestId'),
  };
}
const refusals = {
  400: ['validation_failed', 'Supply a single strong edit tag.'],
  412: ['stale_edit', 'This section has changed. Review the latest publication before saving.'],
  428: [
    'edit_version_required',
    'Keep this draft open. Open the current editor in a new tab, review the published section and save the edits you want to apply.',
  ],
} as const;
export class PublicationRefusal extends ApiFault {
  constructor(
    public section: Section,
    status: keyof typeof refusals,
  ) {
    super(status, refusals[status][0], refusals[status][1]);
  }
}
export function reviewedTag(section: Section, header: string | undefined) {
  if (header === undefined) throw new PublicationRefusal(section, 428);
  if (!/^"[0-9a-f]{32}"$/.test(header)) throw new PublicationRefusal(section, 400);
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
  if (!accepted) throw new PublicationRefusal(section, 412);
  return `"${next}"`;
}
