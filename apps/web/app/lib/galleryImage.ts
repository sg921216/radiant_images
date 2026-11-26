import type { V1GalleryImage } from '@radiant/shared';

export function gallerySources(image: V1GalleryImage) {
  const edge = Math.max(image.width, image.height);
  const widths = new Map<number, string>();
  for (const [variant, cap] of [
    ['thumb', 320],
    ['card', 800],
    ['full', edge],
  ] as const) {
    const width = Math.max(1, Math.round(image.width * Math.min(1, cap / edge)));
    if (!widths.has(width)) widths.set(width, image.urls[variant]);
  }
  return Array.from(widths, ([width, url]) => url + ' ' + width + 'w').join(', ');
}
