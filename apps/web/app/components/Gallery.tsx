import type { V1GalleryImage as GalleryImage } from '@radiant/shared';
import { useState } from 'react';
import { gallerySources } from '../lib/galleryImage';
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
          sizes="(max-width: 600px) 90vw, (max-width: 1000px) 45vw, 30vw"
          width={image.width}
          height={image.height}
          alt={image.altText}
          loading={index < 2 ? 'eager' : 'lazy'}
          fetchPriority={index === 0 ? 'high' : 'auto'}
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
  const visible = images
    .filter((image) => categoryId === undefined || image.categoryId === categoryId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  return visible.length ? (
    <div className="gallery">
      {visible.map((image, index) => (
        <Picture key={image.id} image={image} index={index} />
      ))}
    </div>
  ) : (
    <p className="gallery-empty">Photographs will appear here as the collection is published.</p>
  );
}
