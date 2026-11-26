import type { V1Bootstrap } from '@radiant/shared';
import { marketingMetadata as pages } from '@radiant/shared/marketingMetadata';
import { marketingPaths } from './marketingPaths';
export { marketingPaths as publicPaths };

export const studioName = 'Radiant Images';
export const studioEmail = 'radiantimages.ct@gmail.com';
export function routeMetadata(
  path: string,
  data?: V1Bootstrap | null,
  origin = import.meta.env?.VITE_WEB_ORIGIN || 'http://127.0.0.1:5173',
) {
  path = path.replace(/\/+$/, '') || '/';
  const key = (path.slice(1) || 'home') as keyof typeof pages;
  if (!marketingPaths.some((p) => p === path))
    return {
      title: 'Radiant Images | Private workspace',
      canonical: null,
      description: '',
      robots: 'noindex, nofollow',
    };
  return {
    title: pages[key][0],
    canonical: new URL(path, origin).href,
    description: data?.pageDescriptions[key] || pages[key][1],
    robots: 'index, follow',
  };
}
export function businessDetails(path: string, data: V1Bootstrap | null, origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: studioName,
    url: new URL('/', origin).href,
    ...(data &&
      ['/', '/newborn', '/family'].includes(path) && { areaServed: data.home.serviceArea }),
    ...(data?.socialLinks.length && { sameAs: data.socialLinks.map((link) => link.url) }),
    ...(path === '/contact' && data && { email: data.config.publicContactEmail }),
  };
}
export function serialized(value: unknown) {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}
