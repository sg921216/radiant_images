// @vitest-environment node
import { expect, test } from 'vitest';
import { discovery } from './helpers/discovery';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { PublicBody } from '../app/components/PublicBody';
import Portfolio from '../app/routes/public/portfolio';
import { portfolioBody } from '../portfolioDocument';
import { renderReactBody } from '../marketingReact';
import type { V1Bootstrap } from '@radiant/shared';
const origin = 'https://web.example.invalid';
test('the published Portfolio matches the React shell byte for byte for every category and banner state', () => {
  const path = '/portfolio';
  const shell =
    '</header>' +
    renderToString(
      createElement(
        StaticRouter,
        { location: path },
        createElement(PublicBody, { children: createElement(Portfolio) }),
      ),
    );
  const category = discovery.categories[0]!;
  const gallery = [0, 1, 2].map((i) => ({
    id: '01K0000000000000000000007' + i,
    categoryId: category.id,
    altText: 'Family <portrait> & "light" ' + i,
    sortOrder: 2 - i,
    width: 800 + i * 100,
    height: 650,
    urls: {
      thumb: origin + '/thumb?i=' + i + '&w=s',
      card: origin + '/card?i=' + i + '&w=m',
      full: origin + '/full?i=' + i + '&w=l',
    },
  }));
  const now = Date.now();
  const banner = {
    id: gallery[0]!.id,
    message: 'Studio & family',
    linkUrl: origin + '/studio?a=1&b=2',
    startsAt: new Date(now - 86400000).toISOString(),
    endsAt: new Date(now + 86400000).toISOString(),
  };
  const custom = {
    ...category,
    id: '01K00000000000000000000092',
    name: 'School & friends',
    serviceKey: null,
  };
  const data: V1Bootstrap = {
    ...discovery,
    gallery,
    categories: [...discovery.categories, custom],
    socialLinks: [
      { id: gallery[1]!.id, label: 'Studio & family', url: origin + '/social?a=1&b=2' },
    ],
  };
  // A narrow, script-enabled browser can start several lazy requests while
  // the leading portrait is still loading. Only later images may use previews.
  const html = portfolioBody(shell, data, '')!;
  const figures = html.split('<figure ').slice(1);
  expect(figures).toHaveLength(3);
  expect(figures[0]).not.toContain('<source');
  for (const [index, figure] of figures.entries()) {
    const id = 2 - index;
    expect(figure).toContain('src="' + origin + '/card?i=' + id + '&amp;w=m"');
    if (index > 0) {
      expect(figure).toContain('media="(max-width: 700px) and (scripting: enabled)"');
      expect(figure).toContain('srcSet="' + origin + '/thumb?i=' + id + '&amp;w=s"');
      expect(figure).toContain('loading="lazy"');
    }
  }
  for (const notice of [
    null,
    banner,
    { ...banner, linkUrl: null },
    { ...banner, endsAt: new Date(now - 1000).toISOString() },
  ]) {
    for (const query of [
      '',
      '?category=' + category.id,
      '?category=' + custom.id,
      '?category=unknown',
    ]) {
      const snapshot = { ...data, banner: notice };
      expect(portfolioBody(shell, snapshot, query)).toBe(
        renderReactBody(new URL(path + query, origin), snapshot),
      );
    }
  }
  expect(portfolioBody(shell, { ...discovery, gallery: [] }, '')).toBe(
    renderReactBody(new URL(path, origin), discovery),
  );
  expect(
    portfolioBody(
      shell,
      { ...data, banner: { ...banner, linkUrl: 'mailto:test@example.invalid' } },
      '',
    ),
  ).toBeUndefined();
});
