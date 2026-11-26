import type { V1Bootstrap } from '@radiant/shared';
import { Link } from 'react-router';

export function portfolioSelection(categories: V1Bootstrap['categories'], search: string) {
  const offered = categories.filter((category) => category.showInPortfolio);
  const requested = new URLSearchParams(search).get('category');
  return { offered, selected: offered.find((category) => category.id === requested) };
}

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
