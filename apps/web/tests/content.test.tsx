import { expect, test, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ContentEditor } from '../app/routes/admin/content';
afterEach(() => vi.unstubAllGlobals());
test.each(
  ['about', 'maternity', 'newborn', 'family', 'faq'].flatMap((section) =>
    ['stale tag', 'lost reply'].map((failure) => ({ section, failure })),
  ),
)(
  'the $section editor keeps the draft and reads the winner after a $failure',
  async ({ section, failure }) => {
    const pages = ['about', 'maternity', 'newborn', 'family'].map((page) => ({
      page,
      introMd: 'Original ' + page,
      howItWorks: [],
    }));
    const faq = ['expect', 'wear', 'payment', 'deposit'].map((topic, i) => ({
      id: String(i).padStart(26, '0'),
      question: 'What about ' + topic + '?',
      answer: 'Initial answer',
      sortOrder: i,
    }));
    const path = section === 'faq' ? '/admin/faq' : '/admin/pages/' + section;
    const tag = '"' + '1'.repeat(32) + '"';
    let changed = false,
      reviewedReads = 0;
    const writes: (string | null)[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input)).pathname;
        if (init?.method === 'PUT') {
          expect(url).toBe(path);
          writes.push(new Headers(init.headers).get('If-Match'));
          changed = true;
          if (failure === 'lost reply') throw new TypeError('Response lost');
          return Response.json(
            { error: { code: 'stale_edit', message: 'Review the latest content.' } },
            { status: 412 },
          );
        }
        if (url.startsWith('/public/')) return Response.json({ pages, faq });
        if (changed && url === path) reviewedReads++;
        const options = {
          headers: { ETag: changed && url === path ? '"' + '2'.repeat(32) + '"' : tag },
        };
        if (url === '/admin/faq')
          return Response.json(
            changed ? faq.map((f, i) => (i === 0 ? { ...f, answer: 'Winning answer' } : f)) : faq,
            options,
          );
        const page = pages.find((p) => url.endsWith('/' + p.page));
        return Response.json(
          changed && url === path ? { ...page, introMd: 'Winning introduction' } : (page ?? {}),
          options,
        );
      }),
    );
    render(<ContentEditor />);
    const user = userEvent.setup(),
      isFaq = section === 'faq';
    if (!isFaq) await user.selectOptions(await screen.findByLabelText('Page'), section);
    const input = isFaq
      ? (await screen.findAllByLabelText('Answer'))[0]!
      : await screen.findByLabelText('Introduction');
    await user.clear(input);
    await user.type(input, 'Local working draft');
    await user.click(screen.getByRole('button', { name: isFaq ? 'Save FAQ' : 'Save page' }));
    expect.soft(writes.length === 1 && writes[0] === tag).toBe(true);
    expect(input).toHaveValue('Local working draft');
    await waitFor(() => expect(reviewedReads).toBeGreaterThan(0));
    await screen.findByText(isFaq ? 'Winning answer' : 'Winning introduction', { exact: false });
    const ordinarySave = screen.queryByRole('button', { name: isFaq ? 'Save FAQ' : 'Save page' });
    if (ordinarySave) await user.click(ordinarySave);
    expect(writes).toHaveLength(1);
  },
);
test('page editor loads current copy and retains the draft after a failed save', async () => {
  const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
    init?.method === 'PUT'
      ? Response.json(
          { error: { code: 'internal_error', message: 'Save failed.' } },
          { status: 500 },
        )
      : Response.json(
          String(_input).endsWith('/faq')
            ? []
            : {
                page: new URL(String(_input)).pathname.split('/').pop(),
                introMd: 'Current introduction',
                howItWorks: [],
              },
          { headers: { ETag: '"' + '1'.repeat(32) + '"' } },
        ),
  );
  vi.stubGlobal('fetch', fetcher);
  render(<ContentEditor />);
  const input = await screen.findByLabelText('Introduction');
  const user = userEvent.setup();
  await user.clear(input);
  await user.type(input, 'Edited introduction');
  await user.click(screen.getByRole('button', { name: 'Save page' }));
  await screen.findByText('Save failed.');
  expect(input).toHaveValue('Edited introduction');
  expect(fetcher.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1);
});
