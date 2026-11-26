import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Dashboard from '../app/routes/admin/dashboard';
import Site from '../app/routes/admin/site';
afterEach(() => vi.unstubAllGlobals());

test.each(['lost reply', 'unavailable readback', 'expired session', 'sign-out'] as const)(
  'social draft recovery after a %s',
  async (mode) => {
    const start = '"' + '1'.repeat(32) + '"',
      next = '"' + '2'.repeat(32) + '"';
    const profile = {
      id: '0'.repeat(26),
      label: 'Studio link',
      url: 'https://social.example.invalid/studio',
    };
    const saved = {
      home: { homeIntroMd: 'Current Home', serviceArea: 'Studio area', heroImageId: null },
      socialLinks: [profile],
      pageDescriptions: Object.fromEntries(
        ['home', 'maternity', 'newborn', 'family', 'about', 'faq', 'contact', 'portfolio'].map(
          (k) => [k, ''],
        ),
      ),
      editTags: { home: start, socialLinks: start, pageDescriptions: start },
    };
    let writes = 0;
    let readbackFailed = false;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path === '/admin/social-links' && init?.method === 'PUT') {
        writes++;
        expect(new Headers(init.headers).get('if-match')).toBe(start);
        if (mode === 'expired session')
          return Response.json(
            { error: { code: 'unauthorized', message: 'Sign in again.' } },
            { status: 401 },
          );
        saved.socialLinks[0]!.url = 'https://social.example.invalid/changed';
        saved.editTags.socialLinks = next;
        if (mode === 'unavailable readback') return Response.json(saved.socialLinks);
        throw new TypeError('reply lost');
      }
      if (path === '/admin/site-content') {
        if (mode === 'unavailable readback' && writes && !readbackFailed) {
          readbackFailed = true;
          return Response.json(
            { error: { code: 'maintenance', message: 'Temporarily unavailable.' } },
            { status: 503 },
          );
        }
        return Response.json(saved);
      }
      if (path === '/admin/gallery') return Response.json([]);
      return Response.json({});
    });
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<Dashboard />} />
          <Route path="/admin/site" element={<Site />} />
          <Route path="/admin/login" element={<h1>Owner sign-in</h1>} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole('link', { name: 'Site content' }));
    const address = await screen.findByLabelText('Profile address');
    await user.clear(address);
    await user.type(address, 'https://social.example.invalid/changed');
    if (mode === 'sign-out') {
      await user.click(screen.getByRole('button', { name: 'Sign out' }));
      await screen.findByRole('heading', { name: 'Owner sign-in' });
      expect(screen.queryByLabelText('Profile address')).toBeNull();
      expect(writes).toBe(0);
      return;
    }
    const save = screen.getByRole('button', { name: 'Save social links' });
    await user.click(save);
    if (mode === 'expired session') {
      await screen.findByRole('heading', { name: 'Owner sign-in' });
      expect(screen.queryByLabelText('Profile address')).toBeNull();
    } else {
      await screen.findByText('https://social.example.invalid/changed', { exact: true });
      expect(address).toHaveValue('https://social.example.invalid/changed');
      expect(save).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Use published content' }));
      await waitFor(() => expect(save).toBeEnabled());
    }
    expect(writes).toBe(1);
  },
);

test('Home announces the requested correction and focuses the incomplete introduction', async () => {
  const tag = '"' + 'a'.repeat(32) + '"';
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    return Response.json(
      path === '/admin/site-content'
        ? {
            home: {
              homeIntroMd: 'Previous introduction',
              heroImageId: null,
              serviceArea: 'Studio',
            },
            editTags: { home: tag, socialLinks: tag, pageDescriptions: tag },
            socialLinks: [],
            pageDescriptions: {
              home: '',
              about: '',
              maternity: '',
              newborn: '',
              family: '',
              portfolio: '',
              faq: '',
              contact: '',
            },
          }
        : path === '/admin/gallery'
          ? []
          : {},
    );
  });
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/admin/site']}>
      <Site />
    </MemoryRouter>,
  );
  const input = await screen.findByLabelText('Home introduction');
  await user.clear(input);
  await user.type(input, '   ');
  await user.click(screen.getByRole('button', { name: 'Save Home' }));
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Enter a Home introduction before saving.',
  );
  expect(input).toHaveFocus();
  expect(input).toHaveValue('   ');
});
