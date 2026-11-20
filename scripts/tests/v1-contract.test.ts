import { readFileSync } from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { expect, test } from 'vitest';
import { parse } from 'yaml';

type Reference = { $ref: string };
type WriteOperation = {
  requestBody: { content: { 'application/json': { schema: Reference } } };
  parameters?: Reference[];
  responses: Record<string, Reference>;
};
const contract = parse(
  readFileSync('specs/002-radiant-images-v1-intent/contracts/openapi.yaml', 'utf8'),
) as {
  components: { schemas: Record<string, object> };
  paths: Record<string, Record<string, WriteOperation>>;
};
const schemaId = 'urn:radiant:feature-contract';
const validator = new Ajv2020({ strict: false });
addFormats(validator);
validator.addSchema({ components: contract.components, paths: contract.paths }, schemaId);

function accepts(reference: string, value: unknown) {
  return validator.validate(schemaId + reference, value);
}

const inquiry = {
  firstName: 'Test',
  lastName: 'Client',
  email: 'client@example.invalid',
  contactMethod: 'email',
  sessionTypeId: '0'.repeat(26),
  turnstileToken: 'test-challenge',
};
const wire =
  contract.paths['/inquiries']!.post!.requestBody.content['application/json'].schema.$ref;
const normalized = '#/components/schemas/NormalizedInquiry';

test.each([
  ['SessionShareInput', { shared: true, addressConfirmed: true, confirmedAddress: inquiry.email }],
  ['SessionShareInput', { shared: false }],
  ['SessionDetailsInput', { message: 'Meet at the studio.', recipientEmail: null }],
] as const)('%s binds the owner action to the reviewed revision', (schema, action) => {
  const reference = '#/components/schemas/' + schema;
  expect(accepts(reference, action)).toBe(false);
  expect(accepts(reference, { ...action, expectedRevision: '' })).toBe(false);
  expect(accepts(reference, { ...action, expectedRevision: 'a'.repeat(32) })).toBe(true);
});

test('owner reads supply a revision even when sharing is private', () => {
  const share = {
    message: '',
    verificationAddress: inquiry.email,
    usesSeparateAddress: false,
    otherClientCount: 0,
    sharingEnabled: true,
    linkState: 'private',
    shareUrl: null,
  };
  const reference = '#/components/schemas/OwnerSessionShare';
  expect(accepts(reference, share)).toBe(false);
  expect(accepts(reference, { ...share, sharingRevision: 'b'.repeat(32) })).toBe(true);
});

test.each(['session-share', 'session-details'])('%s declares the stale owner response', (route) => {
  const schema = `#/paths/~1admin~1clients~1%7Bid%7D~1${route}/put/responses/409/content/application~1json/schema`;
  const error = { code: 'session_share_changed', message: 'Review the current sharing status.' };
  expect(accepts(schema, { error })).toBe(true);
  expect(accepts(schema, { error: { ...error, shareUrl: 'unexpected' } })).toBe(false);
});

test.each([{ dueDate: 'invalid-date' }, { childrenDetails: 'a'.repeat(2001) }])(
  'conditional fields can reach applicability checks and must be valid if retained',
  (conditional) => {
    const input = { ...inquiry, ...conditional };
    expect(accepts(wire, input)).toBe(true);
    expect(accepts(normalized, input)).toBe(false);
    expect(accepts(normalized, inquiry)).toBe(true);
  },
);

test('category input counts trimmed characters and published names are canonical', () => {
  const input = '#/components/schemas/CategoryInput';
  const label = 'a'.repeat(40);
  const category = {
    id: '0'.repeat(26),
    name: ` ${label} `,
    sortOrder: 3,
    showInPortfolio: true,
    offerForInquiries: true,
  };
  expect(accepts(input, category)).toBe(true);
  for (const name of ['   ', ' GENERAL ', 'a'.repeat(41)]) {
    expect(accepts(input, { ...category, name })).toBe(false);
  }
  const published = { ...category, serviceKey: null };
  expect(accepts('#/components/schemas/Category', published)).toBe(false);
  expect(accepts('#/components/schemas/Category', { ...published, name: label })).toBe(true);
});

test.each(['categories', 'testimonials', 'home', 'page-descriptions', 'social-links'])(
  'the %s editor declares stale and missing version handling',
  (section) => {
    const write = contract.paths[`/admin/${section}`]!.put!;
    expect(write.parameters).toContainEqual({ $ref: '#/components/parameters/EditorIfMatch' });
    expect(write.responses['412']?.$ref).toBe('#/components/responses/StaleEditor');
    expect(write.responses['428']?.$ref).toBe('#/components/responses/EditorPreconditionRequired');
  },
);
