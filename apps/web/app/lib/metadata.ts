import type { V1Bootstrap } from '@radiant/shared';
import { marketingPaths } from './marketingPaths';
export { marketingPaths as publicPaths };

export const studioName = 'Radiant Images';
export const studioEmail = 'radiantimages.ct@gmail.com';
const pages = {
  home: [
    'Radiant Images | Photography by Rebekah',
    'Explore maternity, newborn and family photography by Rebekah at Radiant Images, and start planning your portrait session.',
  ],
  maternity: [
    'Maternity Photography | Radiant Images',
    'Explore maternity portraits, see how sessions work and review current maternity photography packages at Radiant Images.',
  ],
  newborn: [
    'Newborn Photography | Radiant Images',
    'Discover newborn photography with Rebekah, from the first little details to session preparation and current newborn packages.',
  ],
  family: [
    'Family Photography | Radiant Images',
    'Browse family portraits and learn about session preparation, family photography packages and how to inquire with Rebekah.',
  ],
  portfolio: [
    'Portrait Portfolio | Radiant Images',
    'Browse the Radiant Images portrait portfolio and explore photographs from maternity, newborn and family sessions.',
  ],
  about: [
    'About Rebekah | Radiant Images',
    'Meet Rebekah, the photographer behind Radiant Images, and learn about her maternity, newborn and family photography.',
  ],
  faq: [
    'Frequently Asked Questions | Radiant Images',
    'Find answers to common questions about portrait sessions, preparing for photographs, payment and deposits with Radiant Images.',
  ],
  contact: [
    'Plan Your Session | Radiant Images',
    'Get in touch with Rebekah to discuss a portrait session, share your preferences and ask about maternity, newborn or family photography.',
  ],
} as const;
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
