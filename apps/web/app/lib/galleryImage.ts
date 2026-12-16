import type { V1GalleryImage } from '@radiant/shared';

export const gallerySizes = '(max-width: 600px) 90vw, (max-width: 1000px) 45vw, 30vw';
// Match the one-column layout. With scripts disabled, the responsive image
// remains the only source throughout the visit.
export const mobilePreviewMedia = '(max-width: 700px) and (scripting: enabled)';
export const emptyGallery = 'Photographs will appear here as the collection is published.';
export function visibleImages(images: V1GalleryImage[], categoryId?: string) {
  return images
    .filter((image) => categoryId === undefined || image.categoryId === categoryId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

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
