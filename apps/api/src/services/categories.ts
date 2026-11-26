import { categoryListSchema } from '@radiant/shared';
import { ApiFault } from '../middleware/validate';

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
export function unavailableCategory(field: 'categoryId' | 'sessionTypeId') {
  return new ApiFault(400, 'validation_failed', 'Please choose a currently offered category.', {
    [field]: 'Choose a currently offered category.',
  });
}
