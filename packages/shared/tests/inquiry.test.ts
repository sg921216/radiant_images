import { expect, test } from 'vitest';
import { inquirySchema, v1InquirySchema } from '../src/schemas/inquiry';
import { SERVICE_CATEGORY_IDS } from '../src';
const config = {
  timezone: 'America/New_York',
  shootLocations: ['Studio'],
  referralSources: ['Business Card'],
  publicContactEmail: 'hello@example.invalid',
};
const valid = {
  firstName: 'Avery',
  lastName: 'Example',
  email: 'avery@example.invalid',
  contactMethod: 'email',
  shootType: 'family',
  turnstileToken: 'synthetic',
};
const schema = inquirySchema(config, new Date('2026-11-14T02:00:00Z'));
const choices = Object.entries(SERVICE_CATEGORY_IDS).map(([serviceKey, id]) => ({
  id,
  serviceKey,
  name: 'Renamed ' + serviceKey,
  offerForInquiries: true,
}));
const current = v1InquirySchema(config, new Date('2026-11-14T02:00:00Z'), choices);
const { shootType, ...identity } = valid;
const family = { ...identity, sessionTypeId: SERVICE_CATEGORY_IDS[shootType as 'family'] };
test('hidden conditional answers normalize to omission before validation', () => {
  const newborn = { ...family, sessionTypeId: SERVICE_CATEGORY_IDS.newborn };
  expect(current.parse({ ...family, dueDate: 'impossible' })).toEqual(current.parse(family));
  expect(current.parse({ ...newborn, childrenDetails: 'x'.repeat(2001) })).toEqual(
    current.parse(newborn),
  );
  for (const value of [
    { ...newborn, dueDate: '2027-02-30' },
    { ...newborn, dueDate: '2028-05-14' },
    { ...family, childrenDetails: 'x'.repeat(2001) },
    { ...newborn, childrenParticipating: true, childrenDetails: 'x'.repeat(2001) },
  ]) {
    expect(current.safeParse(value).success).toBe(false);
  }
  for (const dueDate of ['2024-12-01', '2028-05-13']) {
    expect(current.parse({ ...newborn, dueDate })).toHaveProperty('dueDate', dueDate);
  }
  expect(current.parse({ ...newborn, dueDate: ' ', phone: ' ', preferredTimeframe: ' ' })).toEqual(
    current.parse(newborn),
  );
  expect(current.parse({ ...family, childrenDetails: ' ' })).toEqual(current.parse(family));
});
test.each(['preferredTimeframe', 'childrenDetails'])(
  'normalizes the visible %s length independently of preferred day',
  (field) => {
    const padded = ' ' + 'x'.repeat(2000) + ' ';
    expect(current.parse({ ...family, [field]: padded, phone: ' 1234567 ' })).toMatchObject({
      [field]: padded.trim(),
      phone: '1234567',
    });
    expect(current.safeParse({ ...family, [field]: 'x'.repeat(2001) }).success).toBe(false);
  },
);
test('call/text require a phone; blank optional values normalize away', () => {
  for (const contactMethod of ['call', 'text'])
    expect(schema.safeParse({ ...valid, contactMethod, phone: '' }).success).toBe(false);
  const parsed = schema.parse({
    ...valid,
    phone: '',
    postalCode: '',
    preferredDay: '',
    sessionLengthHours: '',
    numberOfPeople: '',
  });
  expect(parsed).not.toHaveProperty('phone');
});
test('bounds use calendar months and configured timezone, including invalid dates', () => {
  for (const preferredDay of ['2026-11-12', '2028-05-14', '2027-02-30'])
    expect(schema.safeParse({ ...valid, preferredDay }).success).toBe(false);
  for (const preferredDay of ['2026-11-13', '2028-05-13'])
    expect(schema.safeParse({ ...valid, preferredDay }).success).toBe(true);
});
test('stale options, forged delivery fields, header injection and numeric bounds fail', () => {
  for (const value of [
    { shootLocation: 'Old studio' },
    { referralSource: 'Old source' },
    { senderAddress: 'forged@example.invalid' },
    { email: 'x@example.invalid\r\nBcc:x@y.invalid' },
    { sessionLengthHours: 0 },
    { sessionLengthHours: 5 },
    { numberOfPeople: 13 },
    { numberOfPeople: 1.5 },
    { message: 'x'.repeat(2001) },
  ])
    expect(schema.safeParse({ ...valid, ...value }).success).toBe(false);
});
