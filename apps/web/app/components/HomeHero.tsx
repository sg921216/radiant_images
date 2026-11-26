import type { V1Bootstrap, V1GalleryImage } from '@radiant/shared';
import { Link } from 'react-router';
import { gallerySources } from '../lib/galleryImage';
import { BookNow } from './BookNow';
import { SafeMarkdown } from './SafeMarkdown';
import { HomeIntro } from './HomeIntro';

export function HomeHero({
  home,
  photo,
}: {
  home: V1Bootstrap['home'] | undefined;
  photo: V1GalleryImage | undefined;
}) {
  return (
    <HomeIntro
      introduction={home && <SafeMarkdown>{home.homeIntroMd}</SafeMarkdown>}
      image={
        photo && (
          <img
            className="intro-still-life"
            src={photo.urls.full}
            srcSet={gallerySources(photo)}
            sizes="(max-width: 700px) 92vw, (max-width: 1440px) 45vw, 650px"
            alt={photo.altText}
            width={photo.width}
            height={photo.height}
            loading="eager"
            fetchPriority="high"
          />
        )
      }
    >
      {home && <p>{home.serviceArea}</p>}
      <div className="hero-actions">
        <Link className="button secondary" to="/portfolio">
          View portfolio
        </Link>
        <BookNow />
      </div>
    </HomeIntro>
  );
}
