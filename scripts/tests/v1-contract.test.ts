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
validator.addSchema({ components: contract.components }, schemaId);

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
