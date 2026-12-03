import type { V1Bootstrap } from '@radiant/shared';

export function portfolioSelection(categories: V1Bootstrap['categories'], search: string) {
  const offered = categories.filter((category) => category.showInPortfolio);
  const requested = new URLSearchParams(search).get('category');
  return { offered, selected: offered.find((category) => category.id === requested) };
}
