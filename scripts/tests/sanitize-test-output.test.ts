import { expect, test } from 'vitest';
import { sanitizeAttachmentText, sanitizeTestOutput } from '../sanitize-test-output';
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

test.each([
  ['Verification code: ', ['Q8XR', 'B7PJ'].join('-')],
  ['Verification code: ', ['q8xr', 'b7pj'].join('-')],
  ['Verification code: ', ['Q8XR', 'B7PJ'].join('')],
  ['Verification code: ', ['q8xr', 'b7pj'].join('')],
  ['Your access code is ', ['aBcD', 'eFgH'].join('')],
  ['Verification code\n', ['aBcD', 'eFgH'].join('')],
  ['Code = ', ['2345', '6789'].join('')],
])('removes a labeled proof and preserves its diagnostic context, case %#', (label, proof) => {
  const safe = label + '[redacted]. Expected 201, received 500.';
  const result = sanitizeTestOutput(label + proof + '. Expected 201, received 500.');
  expect(result === safe).toBe(true);
  expect(sanitizeTestOutput(result) === safe).toBe(true);
});

test('retains ordinary eight-letter words, report identifiers and numeric statuses', () => {
  const context = 'Expected response. Snapshot captured for test-case. Status code: 429.';
  expect(sanitizeTestOutput(context)).toBe(context);
});

test('a JSON string attachment containing only a proof remains readable JSON after redaction', () => {
  const input = JSON.stringify(['aBcD', 'eFgH'].join(''));
  const sanitized = sanitizeAttachmentText(input);
  expect(JSON.parse(sanitized) === '[redacted]').toBe(true);
  expect(sanitizeAttachmentText(sanitized) === sanitized).toBe(true);
});
