import { expect, test, vi, afterEach } from 'vitest';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ClientsEditor } from '../app/routes/admin/clients';
import { ClientDetailEditor } from '../app/routes/admin/clients.$id';
const id = '01K00000000000000000000001';
const categories = [
  {
    id: '01K00000000000000000000003',
    name: 'Family',
    serviceKey: 'family',
    sortOrder: 0,
    offerForInquiries: true,
    showInPortfolio: true,
  },
];
const client = {
  id,
  firstName: 'Avery',
  lastName: 'Example',
  email: 'avery@example.invalid',
  phone: null,
  sessionTypeId: '01K00000000000000000000003',
  sessionTypeName: 'Family',
  sharingRevision: '1'.repeat(32),
  sessionDate: null,
  notes: 'Manual details',
  createdAt: '2026-11-13T12:00:00.000Z',
  emails: [],
  checklist: [],
  questionnaires: [],
};
afterEach(() => vi.unstubAllGlobals());
test('a background client refresh cannot rebase a dirty draft onto an unseen revision', async () => {
  const familyId = '01K00000000000000000000003';
  const item = { itemId: id, label: 'Fixture checklist item', completedAt: null };
  const old = {
    ...client,
    sessionTypeName: 'Family',
    sessionTypeId: familyId,
    sharingRevision: '1'.repeat(32),
    checklist: [item],
  };
  const newer = {
    ...old,
    lastName: 'Reviewed elsewhere',
    sharingRevision: '2'.repeat(32),
    checklist: [{ ...item, completedAt: old.createdAt }],
  };
  let latest = old as typeof old | typeof newer;
  const drafts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith('/templates')) return Response.json([]);
      if (path.endsWith('/categories'))
        return Response.json([
          {
            id: familyId,
            name: 'Family',
            serviceKey: 'family',
            sortOrder: 0,
            showInPortfolio: true,
            offerForInquiries: true,
          },
        ]);
      if (path.includes('/checklist/')) {
        latest = newer;
        return new Response(null, { status: 204 });
      }
      if (init?.method === 'PUT') {
        drafts.push(JSON.parse(String(init.body)));
        return Response.json(
          {
            error: { code: 'session_share_changed', message: 'Review the current client details.' },
          },
          { status: 409 },
        );
      }
      return Response.json(latest);
    }),
  );
  render(
    <MemoryRouter>
      <ClientDetailEditor id={id} />
    </MemoryRouter>,
  );
  const notes = await screen.findByLabelText('Client notes');
  const user = userEvent.setup();
  await user.type(notes, ' draft');
  await user.click(screen.getByRole('checkbox', { name: item.label }));
  await screen.findByText('Checklist progress saved.');
  expect(notes).toHaveValue('Manual details draft');
  await user.click(screen.getByRole('button', { name: 'Save client' }));
  await waitFor(() => expect(drafts).toHaveLength(1));
  expect.soft(drafts[0]?.expectedRevision === old.sharingRevision).toBe(true);
  expect(drafts[0]?.lastName).toBe(old.lastName);
  expect(notes).toHaveValue('Manual details draft');
  await waitFor(() =>
    expect(
      [...screen.queryAllByRole('alert'), ...screen.queryAllByRole('status')].some((node) =>
        /review|changed/i.test(node.textContent ?? ''),
      ),
    ).toBe(true),
  );
  await waitFor(() =>
    expect(
      screen
        .queryAllByText(newer.lastName, { exact: false })
        .some((node) => node.textContent?.includes(newer.lastName)) ||
        screen.queryAllByDisplayValue(newer.lastName).length > 0,
    ).toBe(true),
  );
  const ordinarySave = screen.queryByRole('button', { name: 'Save client' });
  if (ordinarySave) await user.click(ordinarySave);
  expect(drafts).toHaveLength(1);
});
test('consecutive client input events preserve every entered field', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json([])),
  );
  render(
    <MemoryRouter>
      <ClientsEditor />
    </MemoryRouter>,
  );
  await screen.findByText('No clients found.');
  act(() => {
    fireEvent.input(screen.getByLabelText('Client first name'), { target: { value: 'Avery' } });
    fireEvent.input(screen.getByLabelText('Client last name'), { target: { value: 'Example' } });
    fireEvent.input(screen.getByLabelText('Client email'), {
      target: { value: 'avery@example.invalid' },
    });
  });
  expect(screen.getByLabelText('Client first name')).toHaveValue('Avery');
  expect(screen.getByLabelText('Client last name')).toHaveValue('Example');
  expect(screen.getByLabelText('Client email')).toHaveValue('avery@example.invalid');
});
test.each(['before email', 'after email'] as const)(
  'a client list arriving %s preserves the draft through blur and submission',
  async (arrival) => {
    let finishList!: (response: Response) => void;
    const listResponse = new Promise<Response>((resolve) => {
      finishList = resolve;
    });
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'POST'
        ? Response.json(
            { error: { code: 'internal_error', message: 'Save failed.' } },
            { status: 500 },
          )
        : String(_input).endsWith('/categories')
          ? Response.json(categories)
          : listResponse,
    );
    vi.stubGlobal('fetch', fetcher);
    render(
      <MemoryRouter>
        <ClientsEditor />
      </MemoryRouter>,
    );
    const firstName = screen.getByLabelText('Client first name'),
      lastName = screen.getByLabelText('Client last name'),
      email = screen.getByLabelText('Client email'),
      user = userEvent.setup();
    // Keep the real list-loading render pending while the owner starts a new draft.
    await user.click(firstName);
    fireEvent.input(firstName, { target: { value: 'Avery' } });
    await user.click(lastName);
    fireEvent.input(lastName, { target: { value: 'Example' } });
    if (arrival === 'before email') {
      finishList(Response.json([]));
      await screen.findByText('No clients found.');
    }
    await user.click(email);
    fireEvent.input(email, { target: { value: 'avery@example.invalid' } });
    if (arrival === 'after email') {
      finishList(Response.json([]));
      await screen.findByText('No clients found.');
    }
    await user.tab();
    expect(firstName).toHaveValue('Avery');
    expect(lastName).toHaveValue('Example');
    expect(email).toHaveValue('avery@example.invalid');
    await user.click(screen.getByRole('button', { name: 'Create client' }));
    await screen.findByText('Save failed.');
    const submissions = fetcher.mock.calls.filter((call) => call[1]?.method === 'POST');
    expect(submissions).toHaveLength(1);
    expect(JSON.parse(String(submissions[0]![1]!.body))).toMatchObject({
      firstName: 'Avery',
      lastName: 'Example',
      email: 'avery@example.invalid',
    });
    expect(firstName).toHaveValue('Avery');
    expect(lastName).toHaveValue('Example');
    expect(email).toHaveValue('avery@example.invalid');
  },
);
test('checklist responds immediately and rolls back a failed update without losing client edits', async () => {
  let finish: (response: Response) => void = () => {};
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'PUT'
        ? new Promise<Response>((resolve) => {
            finish = resolve;
          })
        : String(input).endsWith('/categories')
          ? Response.json(categories)
          : String(input).endsWith('/templates')
            ? Response.json([])
            : Response.json({
                ...client,
                checklist: [{ itemId: id, label: 'Planning', completedAt: null }],
              }),
    ),
  );
  render(
    <MemoryRouter>
      <ClientDetailEditor id={id} />
    </MemoryRouter>,
  );
  const box = await screen.findByLabelText('Planning', { exact: true });
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Client notes'), ' unsaved');
  await user.click(box);
  expect(box).toBeChecked();
  finish(
    Response.json(
      { error: { code: 'internal_error', message: 'Progress update failed.' } },
      { status: 500 },
    ),
  );
  await screen.findByText('Progress update failed.');
  expect(box).not.toBeChecked();
  expect(screen.getByLabelText('Client notes')).toHaveValue('Manual details unsaved');
});
test('client creation preserves manual entry after failure', async () => {
  const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
    init?.method === 'POST'
      ? Response.json(
          { error: { code: 'internal_error', message: 'Save failed.' } },
          { status: 500 },
        )
      : Response.json(String(_input).endsWith('/categories') ? categories : []),
  );
  vi.stubGlobal('fetch', fetcher);
  render(
    <MemoryRouter>
      <ClientsEditor />
    </MemoryRouter>,
  );
  await screen.findByText('No clients found.');
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Client first name'), 'Avery');
  await user.type(screen.getByLabelText('Client last name'), 'Example');
  await user.type(screen.getByLabelText('Client email'), 'avery@example.invalid');
  await user.selectOptions(screen.getByLabelText('Session type'), '01K00000000000000000000003');
  await user.click(screen.getByRole('button', { name: 'Create client' }));
  await screen.findByText('Save failed.');
  expect(screen.getByLabelText('Client first name')).toHaveValue('Avery');
});
test.each([
  ['email_outcome_unknown', 504, 'The email may have been sent.'],
  ['email_history_failed', 500, 'Gmail accepted the email, but history could not be saved.'],
])('client messages suppress blind retry after %s', async (code, status, message) => {
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    init?.method === 'POST'
      ? Response.json({ error: { code, message, retryable: false } }, { status: Number(status) })
      : String(input).endsWith('/categories')
        ? Response.json(categories)
        : String(input).endsWith('/templates')
          ? Response.json([])
          : Response.json(client),
  );
  vi.stubGlobal('fetch', fetcher);
  render(
    <MemoryRouter>
      <ClientDetailEditor id={id} />
    </MemoryRouter>,
  );
  await screen.findByLabelText('Email subject');
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Email subject'), 'Session details');
  await user.type(screen.getByLabelText('Email message'), 'A synthetic message');
  await user.click(screen.getByRole('button', { name: 'Send email' }));
  await screen.findByText(message);
  expect(screen.getByRole('button', { name: 'Send email' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Send questionnaire invitation' })).toBeDisabled();
  expect(screen.getByLabelText('Email message')).toHaveValue('A synthetic message');
  expect(fetcher.mock.calls.filter((call) => call[1]?.method === 'POST')).toHaveLength(1);
});
test('owner responses use original snapshot prompts and safe invitation IDs in email history', async () => {
  const snapshot = {
    id,
    prompt: 'Original setting question',
    kind: 'single_choice',
    options: ['Original studio', 'Garden'],
    required: true,
    sortOrder: 0,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith('/categories')
        ? Response.json(categories)
        : String(input).endsWith('/templates')
          ? Response.json([])
          : Response.json({
              ...client,
              emails: [
                {
                  id,
                  templateId: null,
                  questionnaireInviteId: id,
                  subject: 'Your questions',
                  body: '[questionnaire link omitted]',
                  sentAt: '2026-11-13T12:00:00.000Z',
                },
              ],
              questionnaires: [
                {
                  id,
                  sentAt: '2026-11-13T12:00:00.000Z',
                  expiresAt: '2026-12-13T12:00:00.000Z',
                  submittedAt: '2026-11-14T12:00:00.000Z',
                  status: 'submitted',
                  questionsSnapshot: [snapshot],
                  answers: { [id]: 'Original studio' },
                },
              ],
            }),
    ),
  );
  render(
    <MemoryRouter>
      <ClientDetailEditor id={id} />
    </MemoryRouter>,
  );
  await screen.findByText('Original setting question');
  expect(screen.getByText('Original studio', { exact: true })).toBeVisible();
  expect(screen.getByRole('link', { name: 'View associated questionnaire' })).toHaveAttribute(
    'href',
    `#invitation-${id}`,
  );
  expect(screen.getByText('[questionnaire link omitted]')).toBeVisible();
});
