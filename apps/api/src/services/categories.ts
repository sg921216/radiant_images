import {
  categoryListSchema,
  SERVICE_CATEGORY_IDS,
  SHOOT_TYPES,
  type Category,
} from '@radiant/shared';
import { ApiFault } from '../middleware/validate';
import { mutationAudit } from './mutation';
import { PublicationRefusal } from './publication';
import type { AuditEvent } from './audit';

const categoryColumns = `id,name,service_key AS serviceKey,sort_order AS sortOrder,
  show_in_portfolio AS showInPortfolio,offer_for_inquiries AS offerForInquiries`;
export const publishedCategoriesSql = `SELECT ${categoryColumns} FROM categories WHERE show_in_portfolio=1 OR offer_for_inquiries=1 ORDER BY sort_order,id`;
export async function ownerCategories(db: D1Database) {
  const rows = (
    await db
      .prepare(
        `SELECT ${categoryColumns},(SELECT categories_revision FROM site_content WHERE id=1) AS revision FROM categories ORDER BY sort_order,id`,
      )
      .all()
  ).results;
  return {
    categories: decodeCategories(rows.map(({ revision: _revision, ...category }) => category)),
    revision: rows[0]?.revision,
  };
}

export function decodeCategories(rows: Record<string, unknown>[]) {
  return categoryListSchema.parse(
    rows.map((row) => ({
      ...row,
      showInPortfolio: row.showInPortfolio === 1,
      offerForInquiries: row.offerForInquiries === 1,
    })),
  );
}
export async function publishedCategories(db: D1Database) {
  return decodeCategories((await db.prepare(publishedCategoriesSql).all()).results);
}

const serviceKeys = new Map<string, Category['serviceKey']>(
  SHOOT_TYPES.map((key) => [SERVICE_CATEGORY_IDS[key], key]),
);
const removed = "id NOT IN (SELECT json_extract(value,'$.id') FROM json_each(?))";
const dependencies = `SELECT * FROM (
  SELECT c.id, c.service_key AS serviceKey,
    EXISTS(SELECT 1 FROM gallery_images g WHERE g.category_id=c.id) AS photos,
    EXISTS(SELECT 1 FROM clients p WHERE p.session_type_id=c.id) AS clients
  FROM categories c WHERE ${removed}
) WHERE serviceKey IS NOT NULL OR photos OR clients`;

export async function saveCategories(
  db: D1Database,
  rows: Omit<Category, 'serviceKey'>[],
  expected: string,
  event: AuditEvent,
) {
  const categories = rows
    .map((row, index) => {
      const serviceKey = serviceKeys.get(row.id) ?? null;
      if (serviceKey) {
        const fields: Record<string, string> = {};
        for (const flag of ['showInPortfolio', 'offerForInquiries'] as const)
          if (!row[flag]) fields[index + '.' + flag] = 'Keep this studio service available.';
        if (Object.keys(fields).length)
          throw new ApiFault(
            400,
            'validation_failed',
            'Fixed services must stay available.',
            fields,
          );
      }
      return { ...row, serviceKey };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);
  const input = JSON.stringify(
    categories.map((row) => ({ ...row, normalizedName: row.name.toLowerCase() })),
  );
  const revision = crypto.randomUUID().replaceAll('-', '');
  const accepted = 'EXISTS(SELECT 1 FROM site_content WHERE id=1 AND categories_revision=?)';
  // The dependency read and revision swap share the transaction with the list and success audit.
  const [prior, blocked, changed] = await db.batch<Record<string, unknown>>([
    db.prepare('SELECT categories_revision FROM site_content WHERE id=1'),
    db.prepare(dependencies).bind(input),
    db
      .prepare(
        `UPDATE site_content SET categories_revision=? WHERE id=1 AND categories_revision=? AND NOT EXISTS(${dependencies})`,
      )
      .bind(revision, expected, input),
    mutationAudit(db, event, { skipUnchanged: true }),
    db.prepare(`DELETE FROM categories WHERE ${removed} AND ${accepted}`).bind(input, revision),
    // Move both unique keys into a temporary namespace while swapping. Input positions are JS safe integers,
    // and normalized input names are lowercase. The temporary values exist only inside this batch.
    db
      .prepare(
        `UPDATE categories SET sort_order=9007199254740992+rowid, normalized_name='STAGING:'||id WHERE ${accepted}`,
      )
      .bind(revision),
    db
      .prepare(
        `INSERT INTO categories(id,name,normalized_name,service_key,sort_order,show_in_portfolio,offer_for_inquiries)
      SELECT value->>'$.id',value->>'$.name',value->>'$.normalizedName',value->>'$.serviceKey',
        value->>'$.sortOrder',value->>'$.showInPortfolio',value->>'$.offerForInquiries'
      FROM json_each(?) WHERE ${accepted}
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,normalized_name=excluded.normalized_name,
        sort_order=excluded.sort_order,show_in_portfolio=excluded.show_in_portfolio,offer_for_inquiries=excluded.offer_for_inquiries`,
      )
      .bind(input, revision),
  ]);
  if (prior?.results[0]?.categories_revision !== expected)
    throw new PublicationRefusal('categories', 412);
  if (blocked?.results.length) {
    const fields: Record<string, string> = {};
    for (const row of blocked.results) {
      const uses = [
        ...(row.serviceKey ? ['service page', 'pricing'] : []),
        ...(row.photos ? ['photos'] : []),
        ...(row.clients ? ['clients'] : []),
      ];
      fields[String(row.id)] = 'Used by ' + uses.join(', ') + '.';
    }
    throw new ApiFault(409, 'category_in_use', 'The listed categories are still in use.', fields);
  }
  if (changed?.meta.changes !== 1) throw new Error('Category publication did not advance.');
  return { categories, revision };
}
export function unavailableCategory(field: 'categoryId' | 'sessionTypeId') {
  return new ApiFault(400, 'validation_failed', 'Please choose a currently offered category.', {
    [field]: 'Choose a currently offered category.',
  });
}
