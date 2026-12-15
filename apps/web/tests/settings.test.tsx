import { expect, test, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import Settings, { SettingsEditor } from '../app/routes/admin/settings';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test.each([
  ['true', '/admin/settings', 'registered-run'],
  ['true', '/admin/settings?trialRun=explicit-run', 'explicit-run'],
  ['false', '/admin/settings', null],
  ['false', '/admin/settings?trialRun=explicit-run', null],
])(
  'trial approval flag %s at %s reads only the selected run and never grants on load',
  async (flag, path, expected) => {
    vi.stubEnv('VITE_TRIAL_OWNER_APPROVAL', flag);
    vi.stubEnv('VITE_TRIAL_OWNER_RUN_ID', 'registered-run');
    const requests: string[] = [];
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      requests.push((init.method ?? 'GET') + ' ' + new URL(input).pathname);
      return Response.json(
        input.endsWith('/admin/config')
          ? {
              shootLocations: [],
              referralSources: [],
              inquiryRecipient: '',
              senderAddress: '',
              publicContactEmail: '',
            }
          : { runId: expected, candidateId: 'demo', probeClient: 'test', apiVersion: 'fixture' },
      );
    });
    render(
      <MemoryRouter initialEntries={[path]}>
        <Settings />
      </MemoryRouter>,
    );
    await screen.findByRole('button', { name: 'Save settings' });
    if (expected) await screen.findByRole('button', { name: 'Approve read-only access' });
    else expect(screen.queryByRole('button', { name: 'Approve read-only access' })).toBeNull();
    expect(requests.filter((r) => r.includes('/trial-read/'))).toEqual(
      expected ? ['GET /admin/trial-read/' + expected] : [],
    );
  },
);
test('settings label the public recovery address explicitly, reject empty options and preserve failed-save edits', async () => {
  const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
    init?.method === 'PUT'
      ? Response.json(
          {
            error: {
              code: 'sender_verification_unavailable',
              message: 'Verification is unavailable. No settings were changed.',
            },
          },
          { status: 502 },
        )
      : Response.json({
          inquiryRecipient: 'private@example.invalid',
          senderAddress: 'owner@example.invalid',
          publicContactEmail: 'public@example.invalid',
          shootLocations: ['Studio'],
          referralSources: ['Friend'],
          timezone: 'America/New_York',
        }),
  );
  vi.stubGlobal('fetch', fetcher);
  render(<SettingsEditor />);
  const contact = await screen.findByLabelText('Public contact email (displayed on the website)');
  const user = userEvent.setup();
  await user.clear(contact);
  await user.type(contact, 'updated@example.invalid');
  await user.click(screen.getByRole('button', { name: 'Save settings' }));
  await screen.findByText(/Verification is unavailable/);
  expect(contact).toHaveValue('updated@example.invalid');
  await user.clear(screen.getByLabelText('Shoot locations (one per line, in display order)'));
  await user.click(screen.getByRole('button', { name: 'Save settings' }));
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.getByLabelText('Private inquiry recipient')).toHaveValue('private@example.invalid');
});
