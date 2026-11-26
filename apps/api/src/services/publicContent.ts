import {
  bootstrapSchema,
  v1BootstrapSchema,
  pricingRevisionSchema,
  marketingPageSchema,
} from '@radiant/shared';
import type { Env } from '../env';
import { ApiFault } from '../middleware/validate';
import { activeBannerQuery } from './banners';
import { decodeCategories, publishedCategoriesSql } from './categories';
import { galleryReadSql, galleryView } from './images';
import { databaseVersion } from './backupFormat';

type Row = Record<string, unknown>;
export const pricingSql = `SELECT r.id AS revisionId,r.published_at AS publishedAt,p.id,p.shoot_type AS shootType,p.sort_order AS sortOrder,
  p.name,p.price_cents AS priceCents,p.description,p.inclusions FROM pricing_publication c JOIN pricing_revisions r ON r.id=c.current_revision_id
  JOIN pricing_packages p ON p.revision_id=r.id WHERE c.id=1 ORDER BY CASE p.shoot_type WHEN 'maternity' THEN 0 WHEN 'newborn' THEN 1 ELSE 2 END,p.sort_order`;
function requiredRow(rows: Row[]) {
  if (!rows[0]) throw new ApiFault(500, 'content_unavailable', 'Published content is unavailable.');
  return rows[0];
}
export function decodePricing(rows: Row[]) {
  const { revisionId, publishedAt } = requiredRow(rows);
  return pricingRevisionSchema.parse({
    revisionId,
    publishedAt,
    packages: rows.map(({ revisionId: _revision, publishedAt: _published, inclusions, ...p }) => ({
      ...p,
      inclusions: JSON.parse(String(inclusions)),
    })),
  });
}
export async function currentPricing(db: D1Database) {
  return decodePricing((await db.prepare(pricingSql).all()).results);
}
export async function publicContent(env: Env, now: Date, version: 'archived' | '001' | 'v1') {
  const db = env.DB;
  const queries = [
    db.prepare(
      'SELECT shoot_locations,referral_sources,timezone,public_contact_email FROM site_config WHERE id=1',
    ),
    db.prepare('SELECT page,intro_md AS introMd,how_it_works FROM page_content ORDER BY page'),
    db.prepare(
      'SELECT id,question,answer,sort_order AS sortOrder FROM faq_entries ORDER BY sort_order',
    ),
    activeBannerQuery(db, now),
    db.prepare(pricingSql),
  ];
  const predecessor = version === '001' && (await databaseVersion(db)) === 1;
  if (predecessor)
    queries.push(
      db.prepare(
        'SELECT id,tag,alt_text AS altText,sort_order AS sortOrder,width,height FROM gallery_images ORDER BY sort_order',
      ),
    );
  else if (version !== 'archived')
    queries.push(
      db.prepare(galleryReadSql + ' ORDER BY sort_order'),
      db.prepare(publishedCategoriesSql),
    );
  if (version === 'v1')
    queries.push(
      db.prepare(
        'SELECT hero_image_id AS heroImageId,home_intro_md AS homeIntroMd,service_area AS serviceArea,social_links,description_overrides FROM site_content WHERE id=1',
      ),
      db.prepare(
        'SELECT id,quote,attribution,sort_order AS sortOrder FROM testimonials ORDER BY sort_order',
      ),
    );
  const [
    configRows,
    pages,
    faq,
    banners,
    prices,
    photos = [],
    categoryRows = [],
    site = [],
    testimonials = [],
  ] = (await db.batch<Row>(queries)).map((result) => result.results);
  const config = requiredRow(configRows!);
  const common = {
    config: {
      shootLocations: JSON.parse(String(config.shoot_locations)),
      referralSources: JSON.parse(String(config.referral_sources)),
      timezone: config.timezone,
      publicContactEmail: config.public_contact_email,
    },
    pages: pages!.map(({ how_it_works, ...page }) => ({
      ...page,
      howItWorks: JSON.parse(String(how_it_works)),
    })),
    faq,
    banner: banners![0] ?? null,
    pricing: decodePricing(prices!),
  };
  if (version === 'archived') return bootstrapSchema.parse({ ...common, gallery: [] });
  if (predecessor)
    return bootstrapSchema.parse({
      ...common,
      gallery: photos.map(({ tag, ...row }) => {
        const { categoryId: _unused, ...image } = galleryView(env, { ...row, categoryId: null });
        return { ...image, tag };
      }),
    });
  const gallery = photos.map((row) => galleryView(env, row)),
    categories = decodeCategories(categoryRows);
  if (version === '001') {
    const tags = new Map(categories.map((category) => [category.id, category.serviceKey]));
    return bootstrapSchema.parse({
      ...common,
      gallery: gallery.map(({ categoryId, ...image }) => ({
        ...image,
        tag: (categoryId && tags.get(categoryId)) || 'general',
      })),
    });
  }
  const { social_links, description_overrides, ...home } = requiredRow(site);
  return v1BootstrapSchema.parse({
    ...common,
    gallery,
    categories,
    home,
    testimonials,
    socialLinks: JSON.parse(String(social_links)),
    pageDescriptions: {
      ...Object.fromEntries(marketingPageSchema.options.map((page) => [page, ''])),
      ...JSON.parse(String(description_overrides)),
    },
  });
}
