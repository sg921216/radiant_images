import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { clientInputSchema } from '@radiant/shared';
import { verificationEmailCases } from '../../../e2e/fixtures/client-validation';
import { createBackup, reopenAfterRestore, restoreBackup } from '../src/services/backup';
import { sha256 } from '../src/services/crypto';
import { ownerHeaders } from './helpers/owner';
import {
  clientInput,
  disable,
  enable,
  sharingFixture,
  type OwnerShare,
} from './helpers/session-sharing';

let f: Awaited<ReturnType<typeof sharingFixture>>;
let id: string;
beforeEach(async () => {
  f = await sharingFixture();
  id = await f.client();
});

async function saved(response: Response, closed: boolean) {
  expect(response.status).toBe(200);
  const value = await response.json<{ share: OwnerShare; linkClosed: boolean }>();
  expect(value.linkClosed).toBe(closed);
  return value.share;
}
async function conflict(response: Response, code = 'session_share_changed') {
  expect(response.status).toBe(409);
  expect((await response.json<{ error: { code: string } }>()).error.code).toBe(code);
}
async function activeUrl(owner: OwnerShare) {
  const url = URL.parse(owner.shareUrl ?? '');
  expect(url?.origin === f.bindings.WEB_ORIGIN && /^\/s\/[a-f0-9]{64}$/.test(url.pathname)).toBe(
    true,
  );
  expect(url?.href === f.bindings.WEB_ORIGIN + url?.pathname).toBe(true);
  const stored = await env.DB.prepare(
    'SELECT token_hash FROM client_session_links WHERE client_id=? AND retired_at IS NULL',
  )
    .bind(id)
    .first<string>('token_hash');
  expect((await sha256(url!.pathname.slice(3))) === stored).toBe(true);
}
async function record() {
  return (await f.request(f.path(id))).json<{
    notes: string;
    email: string;
    sharingRevision: string;
  }>();
}

test('owner reads the private state, shares the configured origin and revokes once', async () => {
  const initial = await f.read(id);
  expect(initial.linkState).toBe('private');
  expect(initial.shareUrl === null && !initial.usesSeparateAddress && initial.sharingEnabled).toBe(
    true,
  );
  const count = await f.audits(id);
  const shared = await f.share(id, initial);
  await activeUrl(shared);
  const repeated = await f.share(id, shared);
  expect(
    repeated.shareUrl === shared.shareUrl && repeated.sharingRevision === shared.sharingRevision,
  ).toBe(true);
  expect(await f.audits(id)).toBe(count! + 1);
  const edited = await saved(await f.details(id, shared, 'A'.repeat(2000), null), false);
  await activeUrl(edited);
  expect(edited.shareUrl === shared.shareUrl && edited.message.length === 2000).toBe(true);
  expect((await f.details(id, edited, 'A'.repeat(2001), null)).status).toBe(400);
  expect((await f.read(id)).sharingRevision === edited.sharingRevision).toBe(true);
  expect((await f.set(id, disable(edited))).status).toBe(200);
  const revoked = await f.read(id);
  expect(
    revoked.shareUrl === null &&
      revoked.linkState === 'private' &&
      revoked.sharingRevision !== edited.sharingRevision,
  ).toBe(true);
  const after = await f.audits(id);
  expect((await f.set(id, disable(revoked))).status).toBe(200);
  expect((await f.read(id)).sharingRevision === revoked.sharingRevision).toBe(true);
  expect(await f.audits(id)).toBe(after);
});

test.each(['true', 'TRUE', '1', 'yes', '', undefined])('release switch case %#', async (value) => {
  const initiallyShared = await f.share(id, await f.read(id));
  if (value === undefined) delete f.bindings.SESSION_SHARING_ENABLED;
  else f.bindings.SESSION_SHARING_ENABLED = value;
  const read = await f.read(id);
  expect(read.sharingEnabled).toBe(value === 'true');
  expect(read.linkState).toBe('shared');
  expect(read.shareUrl === (value === 'true' ? initiallyShared.shareUrl : null)).toBe(true);
  const closed = await saved(
    await f.details(id, read, 'Updated', 'alternative@example.invalid'),
    true,
  );
  expect(closed.linkState).toBe('private');
  if (value === 'true') await activeUrl(await f.share(id, closed));
  else {
    await conflict(await f.set(id, enable(closed)), 'session_sharing_off');
    expect(await f.links(id)).toBe(0);
  }
});

test.each(verificationEmailCases)(
  'details and confirmed address use the contracted email rule, case %#',
  async (email) => {
    const before = await f.read(id);
    const accepted = clientInputSchema.safeParse({ ...clientInput, email }).success;
    const response = await f.details(id, before, 'Reviewed', email);
    if (!accepted) {
      expect(response.status).toBe(400);
      expect((await f.set(id, { ...enable(before), confirmedAddress: email })).status).toBe(400);
      expect(JSON.stringify(await f.read(id)) === JSON.stringify(before)).toBe(true);
      return;
    }
    const edited = await saved(response, false);
    expect(edited.usesSeparateAddress && edited.verificationAddress === email.trim()).toBe(true);
    const confirmed = await f.set(id, { ...enable(edited), confirmedAddress: email });
    expect(confirmed.status).toBe(200);
    const shared = await confirmed.json<OwnerShare>();
    const cleared = await saved(await f.details(id, shared, shared.message, null), true);
    expect(!cleared.usesSeparateAddress && cleared.verificationAddress === clientInput.email).toBe(
      true,
    );
  },
);

test('fresh address confirmation and override transitions close links even for an equal effective address', async () => {
  let owner = await f.read(id);
  const count = await f.audits(id);
  const { confirmedAddress: _address, ...missing } = enable(owner);
  expect((await f.set(id, missing)).status).toBe(400);
  await conflict(
    await f.set(id, { ...enable(owner), confirmedAddress: 'old@example.invalid' }),
    'verification_address_changed',
  );
  expect(await f.audits(id)).toBe(count);
  for (const address of [clientInput.email, 'other@example.invalid', null]) {
    const shared = await f.share(id, owner);
    owner = await saved(await f.details(id, shared, '', address), true);
    expect(await f.links(id)).toBe(0);
    expect(owner.shareUrl === null && owner.usesSeparateAddress === (address !== null)).toBe(true);
  }
});

test('lost share reply, concurrent revoke and stale drafts cannot create another link', async () => {
  const before = await f.read(id);
  const lost = await f.set(id, enable(before));
  expect(lost.status).toBe(200);
  const inOtherTab = await f.read(id);
  const notes = await record();
  expect((await f.set(id, disable(inOtherTab))).status).toBe(200);
  const current = await f.read(id);
  expect(
    (await record()).sharingRevision === current.sharingRevision &&
      current.sharingRevision !== notes.sharingRevision,
  ).toBe(true);
  const after = await f.audits(id);
  await conflict(await f.set(id, enable(before)));
  await conflict(await f.details(id, inOtherTab, 'Obsolete', null));
  await conflict(
    await f.request(f.path(id), 'PUT', {
      ...clientInput,
      notes: 'Old draft',
      expectedRevision: notes.sharingRevision,
    }),
  );
  expect(await f.links(id)).toBe(0);
  expect(await f.audits(id)).toBe(after);
  expect((await record()).notes === notes.notes).toBe(true);
  const replacement = await f.share(id, current);
  expect(replacement.shareUrl !== inOtherTab.shareUrl).toBe(true);
  await conflict(await f.set(id, disable(inOtherTab)));
  expect((await f.read(id)).shareUrl === replacement.shareUrl).toBe(true);
  expect(await f.audits(id)).toBe(after! + 1);
});

test('the duplicate advisory counts distinct other families and preserves address punctuation', async () => {
  const address = 's.tudio+family@example.invalid';
  const owner = await saved(await f.details(id, await f.read(id), '', address), false);
  const other = await f.client(address.toUpperCase());
  await saved(await f.details(other, await f.read(other), '', 'unrelated@example.invalid'), false);
  const second = await f.client('unshared@example.invalid');
  await saved(await f.details(second, await f.read(second), '', '  ' + address + ' '), false);
  const third = await f.client(address);
  await saved(await f.details(third, await f.read(third), '', address), false);
  await f.client(address.replace('.', ''));
  await f.client(address.replace('+family', ''));
  const refreshed = await f.read(id);
  expect(refreshed.otherClientCount).toBe(3);
  expect(refreshed.sharingRevision === owner.sharingRevision).toBe(true);
  expect((await f.set(id, { ...enable(refreshed), addressConfirmed: false })).status).toBe(400);
  expect((await f.share(id, refreshed)).otherClientCount).toBe(3);
});

test.each(['increase', 'decrease', 'exchange'] as const)(
  'a reviewed duplicate count permits only the current count, case %s',
  async (direction) => {
    const other = await f.client(
      direction === 'increase' ? 'other@example.invalid' : clientInput.email,
    );
    const owner = await f.read(id);
    const audits = await f.audits(id);
    const otherState = await f.read(other);
    expect(
      (
        await f.request(f.path(other), 'PUT', {
          ...clientInput,
          email: direction === 'increase' ? clientInput.email : 'different@example.invalid',
          expectedRevision: otherState.sharingRevision,
        })
      ).status,
    ).toBe(200);
    if (direction === 'exchange') await f.client(clientInput.email);
    const current = await f.read(id);
    expect(current.sharingRevision === owner.sharingRevision).toBe(true);
    expect(owner.otherClientCount).toBe(direction === 'increase' ? 0 : 1);
    expect(current.otherClientCount).toBe(direction === 'decrease' ? 0 : 1);
    if (direction !== 'exchange') {
      const response = await f.set(id, enable(owner));
      expect({
        status: response.status,
        links: await f.links(id),
        auditsAdded: (await f.audits(id))! - audits!,
      }).toEqual({ status: 409, links: 0, auditsAdded: 0 });
      await conflict(response);
      expect(await f.links(id)).toBe(0);
      expect(await f.audits(id)).toBe(audits);
      expect((await f.read(id)).sharingRevision === owner.sharingRevision).toBe(true);
    }
    const share = await f.share(id, direction === 'exchange' ? owner : current);
    expect(share.linkState).toBe('shared');
    expect(await f.audits(id)).toBe(audits! + 1);
    await f.client(clientInput.email);
    expect((await f.set(id, disable(share))).status).toBe(200);
  },
);

test.each(['primary', 'override'] as const)(
  'correcting the ordinary address preserves only independently addressed access, case %s',
  async (mode) => {
    const initial = await f.read(id);
    const separate = mode === 'override';
    const reviewed = separate
      ? await saved(await f.details(id, initial, '', 'separate@example.invalid'), false)
      : initial;
    const shared = await f.share(id, reviewed);
    const row = await env.DB.prepare('SELECT id FROM client_session_links WHERE client_id=?')
      .bind(id)
      .first<string>('id');
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO client_session_codes (link_id,issuance_id,code_hash,requested_at,expires_at) VALUES (?,?,?,?,'2026-11-13T12:15:00.000Z')",
      ).bind(row, crypto.randomUUID(), 'a'.repeat(64), f.now.toISOString()),
      env.DB.prepare(
        "INSERT INTO client_session_grants (link_id,grant_hash,created_at,expires_at) VALUES (?,?,?,'2026-12-13T12:00:00.000Z')",
      ).bind(row, 'b'.repeat(64), f.now.toISOString()),
    ]);
    const draft = await record();
    const corrected = 'corrected@example.invalid';
    expect(
      (
        await f.request(f.path(id), 'PUT', {
          ...clientInput,
          expectedRevision: draft.sharingRevision,
          email: corrected,
        })
      ).status,
    ).toBe(200);
    const changed = await f.read(id);
    expect(changed.sharingRevision !== draft.sharingRevision).toBe(true);
    expect(changed.linkState).toBe(separate ? 'shared' : 'private');
    const current = separate ? changed : await f.share(id, changed);
    expect((current.shareUrl === shared.shareUrl) === separate).toBe(true);
    await activeUrl(current);
    const count = await f.audits(id);
    await conflict(
      await f.request(f.path(id), 'PUT', {
        ...clientInput,
        notes: 'Stale notes',
        expectedRevision: draft.sharingRevision,
      }),
    );
    expect(await f.audits(id)).toBe(count);
    const recordNow = await record();
    expect(recordNow.notes === draft.notes && recordNow.email === corrected).toBe(true);
    expect((await f.read(id)).shareUrl === current.shareUrl).toBe(true);
    for (const table of ['client_session_codes', 'client_session_grants']) {
      expect(
        await env.DB.prepare('SELECT count(*) AS n FROM ' + table + ' WHERE link_id=?')
          .bind(row)
          .first('n'),
      ).toBe(separate ? 1 : 0);
    }
  },
);

test.each(['share', 'details', 'revoke'])(
  'a failing success audit rolls back %s and its revision',
  async (action) => {
    let reviewed = await f.read(id);
    if (action === 'revoke') reviewed = await f.share(id, reviewed);
    const count = await f.audits(id);
    await env.DB.exec(
      "CREATE TRIGGER fail_share_audit BEFORE INSERT ON audit_events WHEN NEW.outcome='ok' BEGIN SELECT RAISE(ABORT,'fixture interruption'); END;",
    );
    const response =
      action === 'details'
        ? await f.details(id, reviewed, 'Draft', null)
        : await f.set(id, action === 'revoke' ? disable(reviewed) : enable(reviewed));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await f.read(id)) === JSON.stringify(reviewed)).toBe(true);
    expect(await f.audits(id)).toBe(count);
  },
);

test.each(['guest', 'expired', 'removed'] as const)(
  'all owner operations enforce authorization for %s',
  async (kind) => {
    const current = await record();
    const headers = kind === 'guest' ? { 'Content-Type': 'application/json' } : f.headers;
    const status = kind === 'removed' ? 403 : 401;
    for (const [suffix, method, body] of [
      ['session-share', 'GET', undefined],
      [
        'session-share',
        'PUT',
        {
          shared: true,
          expectedRevision: current.sharingRevision,
          addressConfirmed: true,
          confirmedAddress: current.email,
          reviewedOtherClientCount: 0,
        },
      ],
      [
        'session-details',
        'PUT',
        { message: 'Edited', recipientEmail: null, expectedRevision: current.sharingRevision },
      ],
    ] as const) {
      await ownerHeaders(env, f.now);
      if (kind === 'removed') f.bindings.OWNER_ALLOWLIST = 'another@example.invalid';
      if (kind === 'expired')
        await env.DB.prepare('UPDATE sessions SET absolute_expires_at=?')
          .bind(f.now.toISOString())
          .run();
      expect((await f.request(f.path(id) + '/' + suffix, method, body, headers)).status).toBe(
        status,
      );
    }
    expect(await f.links(id)).toBe(0);
  },
);

test('deletion removes the link and owner controls', async () => {
  const share = await f.share(id, await f.read(id));
  expect((await f.request(f.path(id), 'DELETE')).status).toBe(204);
  expect((await f.request(f.path(id) + '/session-share')).status).toBe(404);
  expect((await f.set(id, enable(share))).status).toBe(404);
  expect((await f.details(id, share, '', null)).status).toBe(404);
  expect(await f.links(id)).toBe(0);
});

test('a retired link needs a newly reviewed count and address before replacement', async () => {
  const active = await f.share(id, await f.read(id));
  const original = new URL(active.shareUrl!).pathname.slice(3);
  // T027 exercises the bulk retirement transaction. This fixture starts at its durable result.
  f.bindings.AUTH_KEY += '-replacement';
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE client_session_links SET token_hash=NULL,recipient_hash=NULL,retired_at=? WHERE client_id=?',
    ).bind(f.now.toISOString(), id),
    env.DB.prepare(
      'UPDATE clients SET sharing_revision=lower(hex(randomblob(16))) WHERE id=?',
    ).bind(id),
  ]);
  const retired = await f.read(id);
  expect(retired.linkState === 'replacement_required' && retired.shareUrl === null).toBe(true);
  await conflict(await f.details(id, active, 'Old draft', null));
  await conflict(await f.set(id, enable(active)));
  f.bindings.SESSION_SHARING_ENABLED = 'false';
  await conflict(await f.set(id, enable(retired)), 'session_sharing_off');
  f.bindings.SESSION_SHARING_ENABLED = 'true';
  const before = await f.audits(id);
  await f.client(retired.verificationAddress);
  await conflict(await f.set(id, enable(retired)));
  expect(await f.audits(id)).toBe(before);
  expect(await f.links(id)).toBe(0);
  const refreshed = await f.read(id);
  expect((await f.set(id, { ...enable(refreshed), addressConfirmed: false })).status).toBe(400);
  const replacement = await f.share(id, refreshed);
  await activeUrl(replacement);
  expect(await f.links(id)).toBe(1);
  const token = new URL(replacement.shareUrl!).pathname.slice(3);
  expect(token !== original).toBe(true);
  const view = (token: string) =>
    f.request('/client-session/view', 'POST', { token }, { 'Content-Type': 'application/json' });
  expect((await view(original)).status).toBe(404);
  const next = await view(token);
  expect(next.status).toBe(200);
  expect((await next.json<{ status: string }>()).status).toBe('verification_required');
});

test('restore requires a fresh revision for all owner writes', async () => {
  const prior = await f.read(id);
  const backup = await createBackup(env, f.now);
  await f.share(id, prior);
  await restoreBackup(env, backup, new Date(f.now.getTime() + 1000));
  await reopenAfterRestore(env);
  await ownerHeaders(env, f.now);
  const restored = await f.read(id);
  expect(
    restored.sharingRevision !== prior.sharingRevision && restored.linkState === 'private',
  ).toBe(true);
  await conflict(await f.set(id, enable(prior)));
  await conflict(await f.details(id, prior, 'Obsolete', null));
  await conflict(
    await f.request(f.path(id), 'PUT', { ...clientInput, expectedRevision: prior.sharingRevision }),
  );
  expect(await f.links(id)).toBe(0);
});
