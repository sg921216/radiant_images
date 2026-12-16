import { Gallery } from '../../components/Gallery';
import { usePublicContent } from '../../lib/publicContent';
import { Link, useLocation } from 'react-router';
import { PortfolioFilter } from '../../components/PortfolioFilter';
import { portfolioSelection } from '../../lib/portfolioSelection';

export default function Portfolio() {
  const { data } = usePublicContent();
  const { search } = useLocation();
  const { offered, selected } = portfolioSelection(data?.categories ?? [], search);
  return (
    <section aria-labelledby="portfolio-title">
      <h1 id="portfolio-title">Portfolio</h1>
      <PortfolioFilter offered={offered} selected={selected} />
      {selected && (
        <div className="portfolio-actions">
          {selected.serviceKey && (
            <Link to={'/' + selected.serviceKey + '#pricing'}>
              {selected.name} sessions and pricing
            </Link>
          )}
          {selected.offerForInquiries && (
            <Link to={'/contact?sessionTypeId=' + selected.id}>Inquire about {selected.name}</Link>
          )}
        </div>
      )}
      <Gallery
        mobilePreviews
        images={data?.gallery ?? []}
        {...(selected && { categoryId: selected.id })}
        loading={!data}
      />
      {selected && !data?.gallery.some((photo) => photo.categoryId === selected.id) && (
        <Link to="/portfolio">View all photos</Link>
      )}
    </section>
  );
}
