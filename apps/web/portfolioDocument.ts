import type { V1Bootstrap } from '@radiant/shared';
import {
  emptyGallery,
  gallerySizes,
  gallerySources,
  mobilePreviewMedia,
  visibleImages,
} from './app/lib/galleryImage';
import { portfolioSelection } from './app/lib/portfolioSelection';

const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#x27;',
};
export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => entities[character]!);
}

function link(href: string, content: string, current = false) {
  const selected = current ? ' aria-current="page"' : '';
  return `<a${selected} href="${escapeHtml(href)}" data-discover="true">${content}</a>`;
}

function portfolioGallery(images: V1Bootstrap['gallery']) {
  const preloads = new Map<string, string>();
  const figures = images.map((photo, index) => {
    const sources = escapeHtml(gallerySources(photo));
    const priority = index === 0 ? 'high' : 'low';
    const loading = index === 0 ? 'eager' : 'lazy';
    if (loading === 'eager' && !preloads.has(sources)) {
      preloads.set(
        sources,
        `<link rel="preload" as="image" imageSrcSet="${sources}" imageSizes="${gallerySizes}" fetchPriority="${priority}"/>`,
      );
    }
    const src = escapeHtml(photo.urls.card);
    const alt = escapeHtml(photo.altText);
    const image = `<img src="${src}" srcSet="${sources}" sizes="${gallerySizes}" width="${photo.width}" height="${photo.height}" alt="${alt}" loading="${loading}" fetchPriority="${priority}" decoding="async"/>`;
    const content =
      index === 0
        ? image
        : `<picture><source media="${mobilePreviewMedia}" srcSet="${escapeHtml(photo.urls.thumb)}"/>${image}</picture>`;
    return `<figure style="aspect-ratio:${photo.width}/${photo.height}">${content}</figure>`;
  });
  return {
    preloads: [...preloads.values()].join(''),
    gallery: figures.length
      ? `<div class="gallery">${figures.join('')}</div>`
      : `<p class="gallery-empty">${emptyGallery}</p>`,
  };
}

function announcement(banner: V1Bootstrap['banner']) {
  const now = Date.now();
  if (!banner || Date.parse(banner.startsAt) > now || now >= Date.parse(banner.endsAt)) return '';
  const message = escapeHtml(banner.message);
  const content = banner.linkUrl
    ? `<a href="${escapeHtml(banner.linkUrl)}" rel="noopener noreferrer">${message}</a>`
    : `<p>${message}</p>`;
  return `<section class="announcement" aria-label="Announcement">${content}</section>`;
}

function socialNavigation(links: V1Bootstrap['socialLinks']) {
  if (!links.length) return '';
  const items = links.map(
    ({ url, label }) => `<a href="${escapeHtml(url)}" rel="noreferrer">${escapeHtml(label)}</a>`,
  );
  return `<nav aria-label="Studio social profiles" class="social-links">${items.join('')}</nav>`;
}

// Fill the gallery and navigation in the built React shell. The reference renderer
// handles other template shapes and URL schemes with its existing URL sanitation.
export function portfolioBody(template: string, data: V1Bootstrap, search: string) {
  const shell = template.match(/<\/header>(<main\b[\s\S]*?<\/footer>)/)?.[1];
  const filters = /(<nav class="portfolio-filters"[^>]*>)[\s\S]*?<\/nav>/;
  const loading = '<div class="gallery-loading" role="status">Loading photographs…</div>';
  if (!shell?.includes(loading) || !filters.test(shell)) return;

  const { offered, selected } = portfolioSelection(data.categories, search);
  const images = visibleImages(data.gallery, selected?.id);
  const webUrl = (value: string) => /^https?:\/\//i.test(value);
  if (
    images.some((image) => !Object.values(image.urls).every(webUrl)) ||
    (data.banner?.linkUrl && !webUrl(data.banner.linkUrl))
  )
    return;

  const navigation =
    link('/portfolio', 'All', !selected) +
    offered
      .map((category) =>
        link(
          '/portfolio?category=' + category.id,
          escapeHtml(category.name),
          category === selected,
        ),
      )
      .join('');
  let actions = '';
  if (selected) {
    const name = escapeHtml(selected.name);
    const pricing = selected.serviceKey
      ? link('/' + selected.serviceKey + '#pricing', name + '<!-- --> sessions and pricing')
      : '';
    const inquiry = selected.offerForInquiries
      ? link('/contact?sessionTypeId=' + selected.id, 'Inquire about <!-- -->' + name)
      : '';
    actions = `<div class="portfolio-actions">${pricing}${inquiry}</div>`;
  }
  const { preloads, gallery } = portfolioGallery(images);
  const allPhotos = selected && !images.length ? link('/portfolio', 'View all photos') : '';
  return (
    preloads +
    announcement(data.banner) +
    shell
      .replace(filters, (_, open: string) => open + navigation + '</nav>')
      .replace(loading, () => actions + gallery + allPhotos)
      .replace('</footer>', () => socialNavigation(data.socialLinks) + '</footer>')
  );
}
