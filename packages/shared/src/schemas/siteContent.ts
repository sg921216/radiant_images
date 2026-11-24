import { z } from '../validation';
import { idSchema } from './common';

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
