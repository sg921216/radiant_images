import { z } from '../validation';
import { idSchema, safeCopy } from './common';
import { marketingMetadata } from '../marketingMetadata';
export { testimonialSchema, testimonialListSchema } from './testimonial';

export const homeContentSchema = z.strictObject({
  heroImageId: idSchema.nullable(),
  homeIntroMd: z.string().max(1200).regex(/\S/, 'Enter a Home introduction before saving.'),
  serviceArea: z.string().min(1).max(200).regex(/\S/),
});
export const homeInputSchema = homeContentSchema.extend({
  homeIntroMd: homeContentSchema.shape.homeIntroMd.refine(
    safeCopy,
    'Use plain text or safe Markdown without HTML or executable links.',
  ),
});
export const marketingPageSchema = z.enum([
  'home',
  'maternity',
  'newborn',
  'family',
  'about',
  'faq',
  'contact',
  'portfolio',
]);
export const pageDescriptionsSchema = z.record(
  marketingPageSchema,
  z.union([z.literal(''), z.string().min(50).max(160).regex(/\S/)]),
);
// Check the raw authority before URL parsing normalizes empty userinfo or a missing host.
export const socialProfileUrl = z
  .string()
  .regex(
    /^https:\/\/(?![^/?#]*@)[^:/?#\\\s][^\\\s]*$/i,
    'Use an HTTPS profile URL without credentials.',
  )
  .pipe(z.url({ normalize: true }));

export const socialProfileSchema = z.strictObject({
  id: idSchema,
  label: z.string().min(1).max(40).regex(/\S/),
  url: socialProfileUrl,
});

export const publishedSocialProfileSchema = socialProfileSchema.extend({
  url: z.string().refine((value) => {
    const parsed = socialProfileUrl.safeParse(value);
    return parsed.success && parsed.data === value;
  }, 'Publish the serialized HTTPS profile URL.'),
});
function distinctProfiles(rows: { id: string }[], ctx: z.RefinementCtx) {
  const ids = new Set<string>();
  rows.forEach(({ id }, index) => {
    if (ids.has(id))
      ctx.addIssue({
        code: 'custom',
        path: [index, 'id'],
        message: 'Each profile needs a distinct ID.',
      });
    ids.add(id);
  });
}
export const socialLinksInputSchema = z
  .array(socialProfileSchema)
  .max(8)
  .superRefine(distinctProfiles);
export const socialLinksSchema = z
  .array(publishedSocialProfileSchema)
  .max(8)
  .superRefine(distinctProfiles);
export const editorTagSchema = z.string().regex(/^"[a-f0-9]{32}"$/);
export const siteContentSchema = z.strictObject({
  home: homeContentSchema,
  pageDescriptions: pageDescriptionsSchema,
  socialLinks: socialLinksSchema,
  editTags: z.strictObject({
    home: editorTagSchema,
    pageDescriptions: editorTagSchema,
    socialLinks: editorTagSchema,
  }),
});
export type SiteContent = z.infer<typeof siteContentSchema>;
export const defaultDescriptions = Object.fromEntries(
  Object.entries(marketingMetadata).map(([page, [, description]]) => [page, description]),
);
export function findDuplicatePageDescriptions(
  defaults: Readonly<Record<string, string>>,
  overrides: Readonly<Record<string, string>>,
): string[][] {
  const groups = new Map<string, string[]>();
  for (const [page, defaultCopy] of Object.entries(defaults)) {
    const copy = overrides[page] || defaultCopy;
    const comparison = copy.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
    const pages = groups.get(comparison);
    if (pages) pages.push(page);
    else groups.set(comparison, [page]);
  }
  return [...groups.values()].filter((pages) => pages.length > 1);
}

export const pageDescriptionsInputSchema = pageDescriptionsSchema.superRefine((value, ctx) => {
  for (const group of findDuplicatePageDescriptions(defaultDescriptions, value))
    for (const page of group)
      ctx.addIssue({
        code: 'custom',
        path: [page],
        message:
          'This description matches ' + group.filter((other) => other !== page).join(', ') + '.',
      });
});
