import { expect, test } from 'vitest';
import { expandTemplate, SHOOT_TYPES } from '../src';
import { v1InquirySchema } from '../src';

test('the inquiry selection accepts current offered IDs and preserves the immutable service key after a rename', () => {
  const studio = {
    id: '01K00000000000000000000071',
    serviceKey: null,
    name: 'Studio',
    sortOrder: 3,
    offerForInquiries: true,
    showInPortfolio: false,
  };
  const fixed = {
    ...studio,
    id: '01K00000000000000000000003',
    serviceKey: 'family' as const,
    name: 'Family and generations',
    sortOrder: 2,
  };
  const withdrawn = { ...studio, id: '01K00000000000000000000072', offerForInquiries: false };
  const input = {
    firstName: 'Test',
    lastName: 'Client',
    email: 'hello@example.invalid',
    contactMethod: 'email',
    turnstileToken: 'fixture',
  };
  const schema = v1InquirySchema(
    {
      shootLocations: ['Studio'],
      referralSources: ['Website'],
      timezone: 'UTC',
      publicContactEmail: 'studio@example.invalid',
    },
    new Date('2026-11-13T12:00:00Z'),
    [fixed, studio, withdrawn],
  );
  for (const id of [fixed.id, studio.id])
    expect.soft(schema.safeParse({ ...input, sessionTypeId: id }).success).toBe(true);
  for (const id of [withdrawn.id, '01K00000000000000000000073'])
    expect(schema.safeParse({ ...input, sessionTypeId: id }).success).toBe(false);
  expect(schema.safeParse({ ...input, shootType: 'family' }).success).toBe(false);
});

test('a client template uses the saved type display name after a rename', () => {
  const record = { sessionTypeId: '01K00000000000000000000003', sessionTypeName: 'Family' };
  expect(expandTemplate('Your {{shootType}} session', record)).toBe('Your Family session');
  expect(
    expandTemplate('Your {{shootType}} session', {
      ...record,
      sessionTypeName: 'Family & Generations',
    }),
  ).toBe('Your Family & Generations session');
  expect(SHOOT_TYPES).toEqual(['maternity', 'newborn', 'family']);
});
