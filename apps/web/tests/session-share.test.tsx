import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { ClientDetailEditor } from '../app/routes/admin/clients.$id';

const id = '01K00000000000000000000001',
  first = '1'.repeat(32),
  second = '2'.repeat(32);
const email = 'panel@example.invalid';
const link = new URL('/s/' + 'a'.repeat(64), 'https://fixture.example.invalid').href;
const initial = {
  verificationAddress: email,
  usesSeparateAddress: false,
  otherClientCount: 0,
  sharingEnabled: true,
  linkState: 'private',
  shareUrl: null as string | null,
  sharingRevision: first,
  message: '',
};
const record = {
  id,
  firstName: 'Studio',
  lastName: 'Fixture',
  email,
  phone: null,
  sessionTypeId: '01K00000000000000000000003',
  sessionTypeName: 'Family',
  sessionDate: null,
  notes: '',
  createdAt: '2026-11-13T12:00:00Z',
  sharingRevision: first,
  checklist: [],
  questionnaires: [],
  emails: [
    {
      id,
      templateId: null,
      questionnaireInviteId: null,
      subject: 'Session verification',
      body: '[access code omitted]',
      sentAt: '2026-11-13T12:00:00Z',
    },
  ],
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function panel(overrides: Partial<typeof initial> = {}, fault?: 'lost' | 'count' | 'stale') {
  let state = { ...initial, ...overrides };
  let nextFault = fault;
  const writes: Record<string, unknown>[] = [];
  let reads = 0;
  const copy = vi.fn(async () => {});
  vi.stubGlobal(
    'navigator',
    Object.assign(Object.create(navigator), { clipboard: { writeText: copy } }),
  );
  vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/session-share') && init?.method !== 'PUT') {
      reads++;
      return Response.json(state);
    }
    if (path.endsWith('/session-share') || path.endsWith('/session-details')) {
      const input = JSON.parse(String(init?.body));
      writes.push(input);
      if (nextFault) {
        const reason = nextFault;
        nextFault = undefined;
        state = {
          ...state,
          sharingRevision: reason === 'count' ? first : second,
          otherClientCount: reason === 'count' ? 1 : 0,
        };
        if (reason === 'lost') throw new TypeError('Receipt unavailable');
        return Response.json(
          {
            error: {
              code: 'session_share_changed',
              message: 'Review the updated sharing details.',
            },
          },
          { status: 409 },
        );
      }
      state = {
        ...state,
        sharingRevision: second,
        linkState: input.shared ? 'shared' : state.linkState,
        shareUrl: input.shared ? link : state.shareUrl,
        message: input.message ?? state.message,
      };
      return Response.json(
        path.endsWith('/session-details') ? { share: state, linkClosed: false } : state,
      );
    }
    if (path.endsWith('/templates') || path.endsWith('/categories')) return Response.json([]);
    return Response.json(record);
  });
  render(
    <MemoryRouter>
      <ClientDetailEditor id={id} />
    </MemoryRouter>,
  );
  return { writes, copy, reads: () => reads };
}
async function loaded() {
  await waitFor(() =>
    expect(Boolean(screen.queryByLabelText('Session message for client'))).toBe(true),
  );
}
function required<T>(node: T | null): T {
  if (!node) throw new Error('Expected an accessible owner sharing control');
  return node;
}
const action = (name: RegExp) => required(screen.queryByRole('button', { name }));
const confirmation = () =>
  required(screen.queryByRole('checkbox', { name: /confirm|reviewed/i })) as HTMLInputElement;
const draft = () =>
  required(
    screen.queryByRole('textbox', { name: /client.*message|session.*message|message.*client/i }),
  ) as HTMLTextAreaElement;
function announce() {
  return [...screen.queryAllByRole('status'), ...screen.queryAllByRole('alert')].some((n) =>
    /review|changed|confirm/i.test(n.textContent ?? ''),
  );
}

test('accepted verification mail has the provider-acceptance label in ordinary client history', async () => {
  panel();
  await loaded();
  const history = required(screen.queryByRole('region', { name: 'Email history' }));
  expect(Boolean(within(history).queryByText(/accepted for sending/i))).toBe(true);
  expect(Boolean(within(history).queryByText('[access code omitted]'))).toBe(true);
});
test('a replacement requires fresh confirmation before the owner can copy a new active link', async () => {
  const f = panel({ linkState: 'replacement_required' });
  await loaded();
  expect(Boolean(screen.queryByText(/security update|signing key|security change/i))).toBe(true);
  expect(screen.queryByRole('button', { name: /copy.*link/i }) === null).toBe(true);
  const share = action(/share a new link/i);
  expect(share).toBeDisabled();
  fireEvent.click(confirmation());
  fireEvent.click(share);
  await waitFor(() => expect(f.writes.length).toBe(1));
  expect(
    f.writes[0]?.confirmedAddress === email && f.writes[0]?.reviewedOtherClientCount === 0,
  ).toBe(true);
  fireEvent.click(action(/copy.*link/i));
  await waitFor(() => expect(f.copy.mock.calls.length).toBe(1));
  expect((f.copy.mock.calls as unknown[][])[0]?.[0] === link).toBe(true);
});
test('off mode explains suspension and still permits a details draft', async () => {
  const f = panel({ sharingEnabled: false });
  await loaded();
  expect(Boolean(screen.queryByText(/sharing.*off|sharing.*paused|sharing.*disabled/i))).toBe(true);
  expect(screen.queryByRole('button', { name: /copy.*link/i }) === null).toBe(true);
  fireEvent.change(draft(), { target: { value: 'Studio draft' } });
  fireEvent.click(action(/save.*(details|summary|message)/i));
  await waitFor(() => expect(f.writes.length).toBe(1));
  expect(f.writes[0]?.message === 'Studio draft').toBe(true);
});
test.each(['lost', 'count', 'stale'] as const)(
  'an owner can review and explicitly retry after %s',
  async (kind) => {
    const f = panel({}, kind);
    await loaded();
    fireEvent.change(draft(), { target: { value: 'Draft to retain' } });
    fireEvent.click(confirmation());
    fireEvent.click(action(/^share( session| details| summary| a link| link)?$/i));
    await waitFor(() => expect(f.reads()).toBeGreaterThan(1));
    expect(announce()).toBe(true);
    expect(draft().value === 'Draft to retain' && !confirmation().checked).toBe(true);
    expect(f.writes.length).toBe(1);
    if (kind === 'count') expect(Boolean(screen.queryByText(/1 other|one other/i))).toBe(true);
    fireEvent.click(confirmation());
    fireEvent.click(action(/^share( session| details| summary| a link| link)?$/i));
    await waitFor(() => expect(f.writes.length).toBe(2));
    expect(f.writes[1]?.reviewedOtherClientCount).toBe(kind === 'count' ? 1 : 0);
    expect(f.writes[1]?.expectedRevision === (kind === 'count' ? first : second)).toBe(true);
  },
);
