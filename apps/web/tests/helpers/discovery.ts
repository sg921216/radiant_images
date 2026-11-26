import {
  marketingPageSchema,
  SERVICE_CATEGORY_IDS,
  SHOOT_TYPES,
  v1BootstrapSchema,
} from '@radiant/shared';
import rows from '../../../api/src/db/local-seed.json';
const pricing = rows.find((r) => r.sql.includes('pricing_revisions'))!;
export const discovery = v1BootstrapSchema.parse({
  categories: SHOOT_TYPES.map((serviceKey, sortOrder) => ({
    id: SERVICE_CATEGORY_IDS[serviceKey],
    name: serviceKey[0]!.toUpperCase() + serviceKey.slice(1),
    serviceKey,
    sortOrder,
    showInPortfolio: true,
    offerForInquiries: true,
  })),
  home: { heroImageId: null, homeIntroMd: 'Welcome to the studio.', serviceArea: 'Connecticut' },
  testimonials: [],
  socialLinks: [],
  pageDescriptions: Object.fromEntries(marketingPageSchema.options.map((page) => [page, ''])),
  banner: null,
  config: {
    shootLocations: ['Studio'],
    referralSources: ['Business Card'],
    timezone: 'America/New_York',
    publicContactEmail: 'hello@example.invalid',
  },
  gallery: [],
  pages: [],
  faq: [],
  pricing: { revisionId: pricing.values[0], publishedAt: pricing.values[1], packages: [] },
});
