import type { V1GalleryImage as GalleryImage } from '@radiant/shared';
import { useEffect, useRef, useState } from 'react';
import {
  emptyGallery,
  gallerySizes,
  gallerySources,
  mobilePreviewMedia,
  visibleImages,
} from '../lib/galleryImage';
import { useHydrated } from '../lib/useHydrated';

// Upgrading every lazy preview at hydration competes with visible photos.
// Once scrolling starts, native lazy loading can choose the remaining responsive
// sources directly, without also downloading a thumbnail for every photograph.
function MobilePreview({ url }: { url: string }) {
  const source = useRef<HTMLSourceElement>(null);
  const [upgraded, setUpgraded] = useState(false);
  const hydrated = useHydrated();
  const defer =
    hydrated &&
    !upgraded &&
    typeof IntersectionObserver !== 'undefined' &&
    window.matchMedia(mobilePreviewMedia).matches;
  useEffect(() => {
    const figure = source.current?.closest('figure');
    if (!defer || !figure) return;
    const upgrade = () => setUpgraded(true);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) upgrade();
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(figure);
    window.addEventListener('scroll', upgrade, { once: true, passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', upgrade);
    };
  }, [defer]);
  return hydrated && !defer ? null : (
    <source ref={source} media={mobilePreviewMedia} srcSet={url} />
  );
}

function Picture({
  image,
  index,
  preview,
}: {
  image: GalleryImage;
  index: number;
  preview: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const photo = (
    <img
      src={image.urls.card}
      srcSet={gallerySources(image)}
      sizes={gallerySizes}
      width={image.width}
      height={image.height}
      alt={image.altText}
      loading={index === 0 ? 'eager' : 'lazy'}
      fetchPriority={index === 0 ? 'high' : 'low'}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
  return (
    <figure style={{ aspectRatio: `${image.width}/${image.height}` }}>
      {failed ? (
        <div className="image-failure" role="img" aria-label={image.altText}>
          <p>Image unavailable</p>
          <p>{image.altText}</p>
        </div>
      ) : preview ? (
        <picture>
          <MobilePreview url={image.urls.thumb} />
          {photo}
        </picture>
      ) : (
        photo
      )}
    </figure>
  );
}
export function Gallery({
  images,
  categoryId,
  loading,
  mobilePreviews = false,
}: {
  images: GalleryImage[];
  categoryId?: string;
  loading?: boolean;
  mobilePreviews?: boolean;
}) {
  if (loading)
    return (
      <div className="gallery-loading" role="status">
        Loading photographs…
      </div>
    );
  const visible = visibleImages(images, categoryId);
  return visible.length ? (
    <div className="gallery">
      {visible.map((image, index) => (
        <Picture key={image.id} image={image} index={index} preview={mobilePreviews && index > 0} />
      ))}
    </div>
  ) : (
    <p className="gallery-empty">{emptyGallery}</p>
  );
}
