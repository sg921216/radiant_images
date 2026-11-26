import { z } from '../validation';
import { idSchema } from './common';

export const homeContentSchema = z.strictObject({
  heroImageId: idSchema.nullable(),
  homeIntroMd: z.string().min(1).max(1200).regex(/\S/),
  serviceArea: z.string().min(1).max(200).regex(/\S/),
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
export const testimonialSchema = z.strictObject({
  id: idSchema,
  quote: z.string().min(1).max(600).regex(/\S/),
  attribution: z.string().min(1).max(80).regex(/\S/),
  sortOrder: z.number().int().nonnegative(),
});
export const testimonialListSchema = z
  .array(testimonialSchema)
  .max(12)
  .refine(
    (rows) =>
      new Set(rows.map((row) => row.id)).size === rows.length &&
      new Set(rows.map((row) => row.sortOrder)).size === rows.length,
    'Each testimonial needs a distinct ID and position.',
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
export const socialLinksSchema = z
  .array(publishedSocialProfileSchema)
  .max(8)
  .refine(
    (rows) => new Set(rows.map((row) => row.id)).size === rows.length,
    'Each profile needs a distinct ID.',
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
