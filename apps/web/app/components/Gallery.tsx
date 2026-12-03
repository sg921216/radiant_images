import type { V1GalleryImage as GalleryImage } from '@radiant/shared';
import { useState } from 'react';
import { emptyGallery, gallerySizes, gallerySources, visibleImages } from '../lib/galleryImage';
function Picture({ image, index }: { image: GalleryImage; index: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <figure style={{ aspectRatio: `${image.width}/${image.height}` }}>
      {failed ? (
        <div className="image-failure" role="img" aria-label={image.altText}>
          <p>Image unavailable</p>
          <p>{image.altText}</p>
        </div>
      ) : (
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
      )}
    </figure>
  );
}
export function Gallery({
  images,
  categoryId,
  loading,
}: {
  images: GalleryImage[];
  categoryId?: string;
  loading?: boolean;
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
        <Picture key={image.id} image={image} index={index} />
      ))}
    </div>
  ) : (
    <p className="gallery-empty">{emptyGallery}</p>
  );
}
