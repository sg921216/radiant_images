import { expect, test } from 'vitest';
import { sanitizeTestOutput } from '../sanitize-test-output';
test('test diagnostics remove token paths, exchange fragments and bearer values while retaining useful route context', () => {
  const secret = 'a'.repeat(43);
  const source = `Failed GET https://example.invalid/q/${secret}\nPOST /questionnaire/${secret}\n/admin/callback#code=${secret}\nAuthorization: Bearer ${secret}\nExpected 201, received 500`;
  const output = sanitizeTestOutput(source);
  expect(output.includes(secret)).toBe(false);
  expect(output).toContain('/q/[redacted]');
  expect(output).toContain('Expected 201, received 500');
});

const privateFields = {
  token: 'ab'.repeat(32),
  code: ['Q8XR', 'B7PJ'].join('-'),
  rememberedAccess: 'grant'.repeat(8) + 'ABC',
  email: ['diagnostic.contact', 'example.invalid'].join('@'),
  phone: ['202', '555', '0147'].join('-'),
  message: ['Unique private', 'inquiry fixture'].join(' '),
};

test.each(Object.entries(privateFields).map(([field, value]) => ({ field, value })))(
  'keeps the failure and request context without the private $field value',
  ({ field, value }) => {
    const output = sanitizeTestOutput(
      'Session request failed (422) request-id=fixture-12\n' + JSON.stringify({ [field]: value }),
    );
    expect(output.includes(value)).toBe(false);
    expect(output).toContain('Session request failed (422) request-id=fixture-12');
  },
);

test('redacts a session navigation from a failed assertion while retaining its step', () => {
  const output = sanitizeTestOutput(
    'Open private summary: https://example.invalid/s/' + privateFields.token,
  );
  expect(output.includes(privateFields.token)).toBe(false);
  expect(output).toContain('Open private summary');
});
