import { marketingPageSchema, siteContentSchema, type SiteContent } from '@radiant/shared';
import { ApiFault } from '../middleware/validate';
import type { AuditEvent } from './audit';
import { mutationAudit } from './mutation';
import { PublicationRefusal } from './publication';

export function decodeDescriptions(value: unknown) {
  return {
    ...Object.fromEntries(marketingPageSchema.options.map((page) => [page, ''])),
    ...JSON.parse(String(value)),
  };
}
export async function ownerSiteContent(db: D1Database) {
  const row = await db
    .prepare(
      'SELECT hero_image_id,home_intro_md,service_area,description_overrides,social_links,home_revision,descriptions_revision,social_revision FROM site_content WHERE id=1',
    )
    .first();
  if (!row) throw new ApiFault(500, 'content_unavailable', 'Site content is unavailable.');
  return siteContentSchema.parse({
    home: {
      heroImageId: row.hero_image_id,
      homeIntroMd: row.home_intro_md,
      serviceArea: row.service_area,
    },
    pageDescriptions: decodeDescriptions(row.description_overrides),
    socialLinks: JSON.parse(String(row.social_links)),
    editTags: {
      home: '"' + row.home_revision + '"',
      pageDescriptions: '"' + row.descriptions_revision + '"',
      socialLinks: '"' + row.social_revision + '"',
    },
  });
}
type SiteEdit =
  | { section: 'home'; value: SiteContent['home'] }
  | { section: 'descriptions'; value: SiteContent['pageDescriptions'] }
  | { section: 'social'; value: SiteContent['socialLinks'] };
export async function saveSiteSection(
  db: D1Database,
  edit: SiteEdit,
  expected: string,
  event: AuditEvent,
  now: string,
) {
  const { section, value } = edit;
  const next = crypto.randomUUID().replaceAll('-', '');
  let assignment: string;
  let values: (string | null)[];
  if (section === 'home') {
    assignment = 'hero_image_id=?,home_intro_md=?,service_area=?';
    values = [value.heroImageId, value.homeIntroMd, value.serviceArea];
  } else {
    assignment = section === 'descriptions' ? 'description_overrides=?' : 'social_links=?';
    values = [JSON.stringify(value)];
  }
  const column = section + '_revision';
  const update = db
    .prepare(
      `UPDATE site_content SET ${assignment},updated_at=?,${column}=? WHERE id=1 AND ${column}=?`,
    )
    .bind(...values, now, next, expected);
  try {
    const [changed] = await db.batch([update, mutationAudit(db, event, { skipUnchanged: true })]);
    if (changed?.meta.changes !== 1) throw new PublicationRefusal(section, 412);
  } catch (error) {
    if (section === 'home' && String(error).includes('FOREIGN KEY'))
      throw new ApiFault(400, 'validation_failed', 'Choose a currently published photograph.', {
        heroImageId: 'Choose a currently published photograph or decorative artwork.',
      });
    throw error;
  }
  return '"' + next + '"';
}
