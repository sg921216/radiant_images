import { afterEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  SERVICE_CATEGORY_IDS,
  SHOOT_TYPES,
  v1BootstrapSchema,
  type V1Bootstrap,
} from '@radiant/shared';
import Home from '../app/routes/public/home';
import Portfolio from '../app/routes/public/portfolio';
import { PublicLayout } from '../app/components/PublicLayout';
import { ServicePage } from '../app/components/ServicePage';
import * as content from '../app/lib/publicContent';
import { discovery } from './helpers/discovery';

const school = '01K00000000000000000000078';
const events = '01K00000000000000000000079';
const retired = '01K00000000000000000000080';
const photoCategories = [
  null,
  school,
  SERVICE_CATEGORY_IDS.family,
  events,
  SERVICE_CATEGORY_IDS.newborn,
  school,
  retired,
  SERVICE_CATEGORY_IDS.maternity,
];
const photos = photoCategories.map((categoryId, sortOrder) => {
  const id = '01K0000000000000000000010' + sortOrder;
  const prefix = 'https://photo.example.invalid/images/' + id + '/';
  return {
    id,
    categoryId,
    altText: 'Studio sample ' + sortOrder,
    sortOrder,
    width: 960,
    height: 640,
    urls: { full: prefix + 'full', card: prefix + 'card', thumb: prefix + 'thumb' },
  };
});
const additionalCategories = [
  { id: school, name: 'School', showInPortfolio: true, offerForInquiries: true },
  { id: events, name: 'Events', showInPortfolio: true, offerForInquiries: false },
  { id: retired, name: 'Spring', showInPortfolio: false, offerForInquiries: true },
];
const base = v1BootstrapSchema.parse({
  ...discovery,
  gallery: photos,
  home: { heroImageId: null, homeIntroMd: 'Studio **introduction**.', serviceArea: 'River Valley' },
  categories: [
    ...discovery.categories,
    ...additionalCategories.map((category, index) => ({
      ...category,
      serviceKey: null,
      sortOrder: 3 + index,
    })),
  ],
});

function published(data: V1Bootstrap = base) {
  return { data, error: '', refresh: async () => {} };
}
function photoNames(container: HTMLElement) {
  return Array.from(container.querySelectorAll('.gallery img'), (image) =>
    image.getAttribute('alt'),
  );
}
function renderPortfolio(id = '') {
  return render(
    <MemoryRouter initialEntries={['/portfolio' + (id ? '?category=' + id : '')]}>
      <Portfolio />
    </MemoryRouter>,
  );
}
const allFilter = /^all(?: photos)?$/i;
afterEach(() => vi.restoreAllMocks());

test.each(SHOOT_TYPES)('%s prioritizes the first portrait and upgrades mobile previews', (type) => {
  const gallery = photos.slice(0, 3).map((photo) => ({
    ...photo,
    categoryId: SERVICE_CATEGORY_IDS[type],
  }));
  vi.spyOn(content, 'usePublicContent').mockReturnValue(published({ ...base, gallery }));
  const page = (
    <MemoryRouter>
      <ServicePage type={type} />
    </MemoryRouter>
  );
  const initial = document.createElement('div');
  initial.innerHTML = renderToStaticMarkup(page);
  const figures = initial.querySelectorAll('.gallery figure');
  expect(figures).toHaveLength(3);
  expect(figures[0]!.querySelector('source')).toBeNull();
  expect(figures[0]!.querySelector('img')).toHaveAttribute('fetchpriority', 'high');
  for (const index of [1, 2]) {
    const preview = figures[index]!.querySelector('source');
    expect(preview).toHaveAttribute('media', '(max-width: 700px) and (scripting: enabled)');
    expect(preview).toHaveAttribute('srcset', gallery[index]!.urls.thumb);
    expect(figures[index]!.querySelector('img')?.srcset).toContain(gallery[index]!.urls.full);
  }
  const { container } = render(page);
  expect(container.querySelector('.gallery source')).toBeNull();
  expect(photoNames(container)).toEqual(gallery.map((photo) => photo.altText));
});

test('interactive Portfolio upgrades mobile previews to the responsive photographs', () => {
  vi.spyOn(content, 'usePublicContent').mockReturnValue(published());
  const { container } = renderPortfolio();
  expect(container.querySelectorAll('.gallery picture img')).toHaveLength(photos.length - 1);
  expect(container.querySelector('.gallery source')).toBeNull();
  expect(container.querySelector('.gallery picture img')?.getAttribute('srcset')).toContain(
    photos[1]!.urls.full,
  );
});

test('mobile Portfolio prioritizes visible cards then resumes native lazy loading on scroll', () => {
  vi.spyOn(content, 'usePublicContent').mockReturnValue(published());
  const observed = new Map<Element, () => void>();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private callback: IntersectionObserverCallback) {}
      targets = new Set<Element>();
      observe(target: Element) {
        this.targets.add(target);
        observed.set(target, () =>
          this.callback(
            [{ target, isIntersecting: true } as IntersectionObserverEntry],
            this as unknown as IntersectionObserver,
          ),
        );
      }
      disconnect() {
        for (const el of this.targets) observed.delete(el);
      }
    },
  );
  try {
    const { container, unmount } = renderPortfolio();
    const figures = container.querySelectorAll('.gallery figure');
    expect(figures[0]!.querySelector('source')).toBeNull();
    expect(figures[1]!.querySelector('source')).toHaveAttribute('srcset', photos[1]!.urls.thumb);
    act(() => observed.get(figures[1]!)!());
    expect(figures[1]!.querySelector('source')).toBeNull();
    expect(figures[2]!.querySelector('source')).toHaveAttribute('srcset', photos[2]!.urls.thumb);
    expect(observed.has(figures[1]!)).toBe(false);
    fireEvent.scroll(window);
    expect(container.querySelectorAll('.gallery source')).toHaveLength(0);
    expect(figures[2]!.querySelector('img')).toHaveAttribute('loading', 'lazy');
    expect(observed.size).toBe(0);
    unmount();
    expect(observed.size).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('Home shows its artwork, published introduction, area and both actions on first load and after clearing a hero', () => {
  const read = vi.spyOn(content, 'usePublicContent').mockReturnValue(published());
  const home = () => (
    <MemoryRouter>
      <Home />
    </MemoryRouter>
  );
  const { container, rerender } = render(home());
  for (const heroImageId of [null, photos[0]!.id, null]) {
    read.mockReturnValue(published({ ...base, home: { ...base.home, heroImageId } }));
    rerender(home());
    const artwork = container.querySelector('img[src*="stationery"]');
    if (heroImageId === null) {
      expect(artwork).toBeVisible();
      expect(artwork).toHaveAttribute('alt', '');
    } else {
      expect(artwork).toBeNull();
    }
    expect(screen.getByText('introduction', { selector: 'strong' })).toBeVisible();
    expect(screen.getByText(/River Valley/)).toBeVisible();
    expect(
      screen.getAllByRole('link', { name: /portfolio/i }).map((a) => a.getAttribute('href')),
    ).toContain('/portfolio');
    expect(
      screen.getAllByRole('link', { name: /book|inquir/i }).map((a) => a.getAttribute('href')),
    ).toContain('/contact');
  }
});

test('selecting, replacing and clearing a hero preserves the Home gallery order and Portfolio All', () => {
  const read = vi.spyOn(content, 'usePublicContent').mockReturnValue(published());
  const view = (route: 'home' | 'portfolio') => (
    <MemoryRouter>{route === 'home' ? <Home /> : <Portfolio />}</MemoryRouter>
  );
  const { container, rerender } = render(view('home'));
  for (const heroImageId of [photos[0]!.id, photos[3]!.id, null]) {
    read.mockReturnValue(published({ ...base, home: { ...base.home, heroImageId } }));
    rerender(view('home'));
    expect(photoNames(container)).toEqual(
      photos.filter((p) => p.id !== heroImageId).map((p) => p.altText),
    );
    if (heroImageId) {
      const selected = photos.find((p) => p.id === heroImageId)!;
      const hero = screen.getByRole('img', { name: selected.altText });
      expect(hero).toBeVisible();
      expect(hero).toHaveAttribute('loading', 'eager');
    }
    rerender(view('portfolio'));
    expect(photoNames(container)).toEqual(photos.map((p) => p.altText));
  }
});

test.each([school, events, SERVICE_CATEGORY_IDS.family, retired, 'unknown', ''])(
  'the Portfolio URL %j selects the published photos and applicable actions',
  (id) => {
    vi.spyOn(content, 'usePublicContent').mockReturnValue(published());
    const { container } = renderPortfolio(id);
    const offered = base.categories.filter((c) => c.showInPortfolio);
    const selected = offered.find((c) => c.id === id);
    const expected = selected ? photos.filter((p) => p.categoryId === id) : photos;
    expect(photoNames(container)).toEqual(expected.map((photo) => photo.altText));
    expect(screen.getByRole('link', { name: allFilter })).toHaveAttribute('href', '/portfolio');
    for (const category of offered) {
      expect(screen.getByRole('link', { name: category.name })).toHaveAttribute(
        'href',
        '/portfolio?category=' + category.id,
      );
    }
    expect(screen.queryByRole('link', { name: 'Spring' })).toBeNull();
    if (selected?.offerForInquiries) {
      expect(screen.getByRole('link', { name: /book|inquir/i })).toHaveAttribute(
        'href',
        '/contact?sessionTypeId=' + id,
      );
    }
    if (id === events) expect(screen.queryByRole('link', { name: /book|inquir/i })).toBeNull();
    if (id === SERVICE_CATEGORY_IDS.family)
      expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toContain(
        '/family#pricing',
      );
  },
);

test.each(SHOOT_TYPES)(
  'the %s gallery keeps its fixed heading and shows only matching portraits',
  (type) => {
    const renamed = {
      ...base,
      categories: base.categories.map((c) =>
        c.serviceKey === type ? { ...c, name: 'Seasonal portraits' } : c,
      ),
    };
    vi.spyOn(content, 'usePublicContent').mockReturnValue(published(renamed));
    const { container } = render(
      <MemoryRouter>
        <ServicePage type={type} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      new RegExp(type + ' photography', 'i'),
    );
    expect(photoNames(container)).toEqual(
      photos.filter((p) => p.categoryId === SERVICE_CATEGORY_IDS[type]).map((p) => p.altText),
    );
  },
);

test('an unavailable image preserves its alternative, the remaining photos and the six header links in order', () => {
  vi.spyOn(content, 'usePublicContent').mockReturnValue(published());
  render(
    <MemoryRouter>
      <PublicLayout>
        <Portfolio />
      </PublicLayout>
    </MemoryRouter>,
  );
  const first = photos[0]!;
  fireEvent.error(screen.getByRole('img', { name: first.altText }));
  expect(screen.getByText(first.altText)).toBeVisible();
  expect(screen.getByRole('img', { name: first.altText })).toBeVisible();
  for (const photo of photos.slice(1))
    expect(screen.getByRole('img', { name: photo.altText })).toHaveAttribute(
      'src',
      photo.urls.card,
    );
  const header = within(screen.getByRole('navigation', { name: 'Main navigation' }));
  expect(
    header.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
  ).toEqual([
    ['Maternity', '/maternity'],
    ['Newborn', '/newborn'],
    ['Family', '/family'],
    ['About', '/about'],
    ['Contact', '/contact'],
    ['FAQ', '/faq'],
  ]);
});
