import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { parse } from 'yaml';
import { createContractValidator } from '../../../apps/api/tests/helpers/contracts';
import * as shared from '../src';

const token = 'a'.repeat(64),
  rememberedAccess = 'x'.repeat(43),
  expectedRevision = 'b'.repeat(32);
const serverNow = '2026-11-13T12:00:00.000Z',
  expiresAt = '2026-12-13T12:00:00.000Z';
const summary = {
  firstName: 'Studio',
  sessionType: 'Family',
  sessionDate: null,
  message: 'Studio note',
};
const verified = { status: 'verified', summary, serverNow, expiresAt };
const grant = { ...verified, rememberedAccess };
const confirmed = {
  shared: true,
  addressConfirmed: true,
  confirmedAddress: ' studio@example.invalid ',
  reviewedOtherClientCount: 0,
  expectedRevision,
};
const details = { message: '', recipientEmail: null, expectedRevision };
const view = {
  message: '',
  verificationAddress: 'studio@example.invalid',
  usesSeparateAddress: false,
  otherClientCount: 0,
  sharingEnabled: true,
  linkState: 'private',
  shareUrl: null,
  sharingRevision: expectedRevision,
};
const link = new URL('/s/' + token, 'https://studio.example.invalid').href;
const active = { ...view, linkState: 'shared', shareUrl: link };
const code = 'ab' + 'cd-ef' + 'gh';
const named: Record<string, { good: object[]; bad: object[] }> = {
  SessionShareInput: {
    good: [confirmed, { shared: false, expectedRevision }],
    bad: [
      { ...confirmed, addressConfirmed: false },
      { ...confirmed, reviewedOtherClientCount: -1 },
      { ...confirmed, reviewedOtherClientCount: 0.5 },
      { shared: false, expectedRevision, confirmedAddress: confirmed.confirmedAddress },
      { ...confirmed, expectedRevision: 'old' },
    ],
  },
  SessionDetailsInput: {
    good: [
      details,
      { ...details, recipientEmail: ' studio@example.invalid ', message: 'a'.repeat(2000) },
    ],
    bad: [
      { ...details, recipientEmail: 'studio@invalid' },
      { ...details, message: 'a'.repeat(2001) },
    ],
  },
  OwnerSessionShare: {
    good: [
      view,
      active,
      { ...active, sharingEnabled: false, shareUrl: null },
      { ...view, linkState: 'replacement_required' },
    ],
    bad: [
      { ...active, shareUrl: null },
      { ...view, shareUrl: link },
      { ...active, sharingEnabled: false },
      { ...active, shareUrl: link + '?secret=1' },
      { ...view, verificationAddress: ' studio@example.invalid' },
    ],
  },
  DetailsSaved: {
    good: [{ share: view, linkClosed: false }],
    bad: [{ share: { ...view, recordEmail: 'studio@example.invalid' }, linkClosed: false }],
  },
  SessionViewInput: {
    good: [{ token }, { token, rememberedAccess }],
    bad: [{ token: token.toUpperCase() }, { token, rememberedAccess: 'x'.repeat(42) }],
  },
  CodeRequestInput: {
    good: [{ token }],
    bad: [{ token, rememberedAccess }, { token: '0'.repeat(63) }],
  },
  CodeVerificationInput: {
    good: [
      { token, code },
      { token, code: code.replace('-', '').toUpperCase() },
    ],
    bad: [
      { token, code: 'I'.repeat(8) },
      { token, code: '12345678' },
      { token, code: ' ' + code },
    ],
  },
  ForgetBrowserInput: {
    good: [{ token, rememberedAccess }],
    bad: [{ token }, { token, rememberedAccess: 'x'.repeat(42) }],
  },
  ClientSummary: {
    good: [summary, { ...summary, sessionDate: '2026-12-24', message: '' }],
    bad: [
      { ...summary, sessionDate: '2026-02-30' },
      { ...summary, sessionType: '' },
      { ...summary, message: 'x'.repeat(2001) },
    ],
  },
  SessionView: {
    good: [{ status: 'verification_required' }, verified],
    bad: [
      { status: 'verification_required', summary },
      { ...verified, rememberedAccess },
      { ...verified, summary: { ...summary, email: 'studio@example.invalid' } },
      { ...verified, expiresAt: '2026-12-13T12:00:00Z' },
    ],
  },
  CodeRequested: {
    good: [{ status: 'code_requested' }],
    bad: [{ status: 'sent' }, { status: 'code_requested', email: 'studio@example.invalid' }],
  },
  VerificationResult: {
    good: [grant],
    bad: [
      { ...grant, rememberedAccess: 'x'.repeat(44) },
      { ...grant, serverNow: '2026-11-13T12:00:00Z' },
      { ...grant, summary: { ...summary, notes: 'Fixture' } },
    ],
  },
  SharingConflict: {
    good: [{ error: { code: 'session_share_changed', message: 'Review changes.' } }],
    bad: [
      {
        error: {
          code: 'session_share_changed',
          message: 'Review changes.',
          email: 'studio@example.invalid',
        },
      },
    ],
  },
};

const document = parse(
  readFileSync(
    new URL('../../../specs/002-radiant-images-v1-intent/contracts/openapi.yaml', import.meta.url),
    'utf8',
  ),
);
const wire = createContractValidator();
const root = 'urn:radiant:session-contracts';
wire.addSchema({ components: document.components }, root);
type Reader = { safeParse: (value: unknown) => { success: boolean } };
function accepts(name: string, domain: 'wire' | 'shared', value: object) {
  if (domain === 'wire')
    return Boolean(wire.validate(root + '#/components/schemas/' + name, value));
  const key = name[0]!.toLowerCase() + name.slice(1) + 'Schema';
  const reader = (shared as unknown as Record<string, Reader>)[key];
  if (!reader) throw new Error('Shared schema is missing for ' + name);
  return reader.safeParse(value).success;
}
for (const domain of ['wire', 'shared'] as const) {
  for (const [name, { good, bad }] of Object.entries(named)) {
    test(
      domain +
        ' ' +
        name +
        ' accepts its public shape and rejects extra, missing and invalid fields',
      () => {
        for (const value of good) {
          expect(accepts(name, domain, value)).toBe(true);
          expect(accepts(name, domain, { ...value, unexpectedField: 1 })).toBe(false);
          for (const key of Object.keys(value)) {
            if (name === 'SessionViewInput' && key === 'rememberedAccess') continue;
            const partial = { ...value } as Record<string, unknown>;
            delete partial[key];
            expect(accepts(name, domain, partial), name + ' requires ' + key).toBe(false);
          }
        }
        for (const invalid of bad) expect(accepts(name, domain, invalid)).toBe(false);
      },
    );
  }
}
test('shared grant times preserve the fixed lifetime and a view must still be authorized', () => {
  expect(accepts('SessionView', 'shared', { ...verified, expiresAt: serverNow })).toBe(false);
  expect(accepts('SessionView', 'shared', { ...verified, serverNow: expiresAt })).toBe(false);
  expect(
    accepts('VerificationResult', 'shared', { ...grant, expiresAt: '2026-12-13T12:00:00.001Z' }),
  ).toBe(false);
});
