import { Link } from 'react-router';
import type { portfolioSelection } from '../lib/portfolioSelection';

export function PortfolioFilter({ offered, selected }: ReturnType<typeof portfolioSelection>) {
  return (
    <nav className="portfolio-filters" aria-label="Portfolio categories">
      <Link to="/portfolio" aria-current={!selected ? 'page' : undefined}>
        All
      </Link>
      {offered.map((category) => (
        <Link
          key={category.id}
          to={'/portfolio?category=' + category.id}
          aria-current={selected?.id === category.id ? 'page' : undefined}
        >
          {category.name}
        </Link>
      ))}
    </nav>
  );
}
