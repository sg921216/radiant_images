import { discovery as data } from './helpers/discovery';
import { afterEach, expect, test, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { v1BootstrapSchema } from '@radiant/shared';
import { PublicLayout } from '../app/components/PublicLayout';
import Home from '../app/routes/public/home';
import { ServicePage } from '../app/components/ServicePage';
import { PublicContentProvider, usePublicContent } from '../app/lib/publicContent';
import { routeMetadata } from '../app/lib/metadata';
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
test('layout provides main landmark, skip navigation and a visible brand link', () => {
  render(
    <MemoryRouter>
      <PublicLayout>
        <h1>Test content</h1>
      </PublicLayout>
    </MemoryRouter>,
  );
  expect(screen.getByRole('main')).toHaveTextContent('Test content');
  expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main');
  expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveAttribute('tabindex', '0');
  const brand = screen.getByRole('link', { name: /Radiant Images.*Photography by Rebekah/ });
  expect(brand).toHaveAttribute('href', '/');
  const logo = within(brand).getByRole('img', {
    name: 'Radiant Images Photography by Rebekah Galarza',
  });
  expect(logo).toBeVisible();
  expect(Number(logo.getAttribute('width')) / Number(logo.getAttribute('height'))).toBe(2);
  expect(logo).not.toHaveAttribute('loading', 'lazy');
});

test('withdrawing the final approved quotation and social profile removes both sections from the open page', async () => {
  const testimonials = [
    {
      id: '01K00000000000000000000071',
      quote: 'An unhurried afternoon.',
      attribution: 'Studio fixture',
      sortOrder: 0,
    },
    {
      id: '01K00000000000000000000073',
      quote: 'Printed <em>as written</em>.',
      attribution: 'Second family',
      sortOrder: 1,
    },
  ];
  const profile = {
    id: '01K00000000000000000000072',
    label: 'Studio profile',
    url: 'https://social.example.invalid/studio',
  };
  let next = v1BootstrapSchema.parse({ ...data, testimonials, socialLinks: [profile] });
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(next)),
  );
  render(
    <MemoryRouter>
      <PublicContentProvider>
        <PublicLayout>
          <Home />
        </PublicLayout>
      </PublicContentProvider>
    </MemoryRouter>,
  );
  const first = await screen.findByText(testimonials[0]!.quote);
  const second = screen.getByText(testimonials[1]!.quote);
  expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  for (const entry of testimonials) expect(screen.getByText(entry.attribution)).toBeVisible();
  const footer = within(screen.getByRole('contentinfo'));
  const link = footer.getByRole('link', { name: profile.label });
  expect(link).toHaveAttribute('href', profile.url);
  const quotesSection = first.closest('section');
  const profilesSection = link.closest('section,nav,ul,aside');
  expect(quotesSection).toBeTruthy();
  expect(profilesSection).toBeTruthy();
  next = { ...next, testimonials: [], socialLinks: [] };
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  await waitFor(() => expect(screen.queryByText(testimonials[0]!.quote)).toBeNull());
  expect(screen.queryByText(testimonials[1]!.quote)).toBeNull();
  expect(footer.queryByRole('link', { name: profile.label })).toBeNull();
  expect(quotesSection).not.toBeInTheDocument();
  expect(profilesSection).not.toBeInTheDocument();
});

test.each(['newborn', 'family'] as const)(
  'the %s service page displays the published service area',
  async (type) => {
    const local = { ...data, home: { ...data.home, serviceArea: 'Connecticut River Valley' } };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json(local)),
    );
    render(
      <MemoryRouter>
        <PublicContentProvider>
          <ServicePage type={type} />
        </PublicContentProvider>
      </MemoryRouter>,
    );
    expect(await screen.findByText(/Connecticut River Valley/)).toBeVisible();
  },
);
test('public data refreshes by 25 seconds and retains only the studio address during an outage', async () => {
  function Probe() {
    const state = usePublicContent();
    return (
      <p>
        {state.data?.config.publicContactEmail ?? 'Waiting'}
        {state.error}
        {!state.data && state.lastEmail && <span>{state.lastEmail}</span>}
      </p>
    );
  }
  const fetcher = vi.fn(async () => Response.json(data, { headers: { Age: '19' } }));
  vi.stubGlobal('fetch', fetcher);
  vi.useFakeTimers();
  render(
    <PublicContentProvider>
      <Probe />
    </PublicContentProvider>,
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(screen.getByText('hello@example.invalid')).toBeVisible();
  fetcher.mockRejectedValue(new Error('offline'));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(25000);
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/Waiting/)).toBeVisible();
  expect(screen.getByText(/hello@example.invalid/)).toBeVisible();
});
test('private and tokenized routes are noindex without canonicals and public routes have distinct metadata', async () => {
  expect(routeMetadata('/admin/callback').robots).toBe('noindex, nofollow');
  expect(routeMetadata('/q/secret').canonical).toBeNull();
  expect(routeMetadata('/newborn').title).toContain('Newborn');
  expect(routeMetadata('/newborn').canonical).toMatch(/\/newborn$/);
  await waitFor(() =>
    expect(routeMetadata('/family').title).not.toBe(routeMetadata('/newborn').title),
  );
});
test('initial public hydration consumes the already-started request once before periodic refresh', async () => {
  function Probe() {
    return <p>{usePublicContent().data?.config.publicContactEmail ?? 'Waiting'}</p>;
  }
  vi.stubGlobal('__radiantBootstrap', Promise.resolve(data));
  const fetcher = vi.fn(async () => Response.json(data));
  vi.stubGlobal('fetch', fetcher);
  render(
    <PublicContentProvider>
      <Probe />
    </PublicContentProvider>,
  );
  await screen.findByText('hello@example.invalid');
  expect(fetcher).not.toHaveBeenCalled();
});
