import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { expect, test } from 'vitest';
import {
  assertContract,
  checkProtectedDeclarations,
  type ContractDocument,
} from '../../apps/api/tests/helpers/contracts';
import { assertLocalTarget } from '../local-target';
const document = parse(
  readFileSync('specs/002-radiant-images-v1-intent/contracts/openapi.yaml', 'utf8'),
) as ContractDocument;
const privacyHeaders = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
};

const codeResponses = [
  { status: 202, body: { status: 'code_requested' } },
  {
    status: 404,
    body: { error: { code: 'not_available', message: 'This page is not available.' } },
  },
  { status: 429, body: { error: { code: 'rate_limited', message: 'Please wait.' } } },
  {
    status: 502,
    body: {
      error: { code: 'email_not_sent', message: 'The message could not be sent.', retryable: true },
    },
  },
  {
    status: 504,
    body: {
      error: { code: 'email_outcome_unknown', message: 'Check for the message.', retryable: false },
    },
  },
];
test('a successful code request validates the submitted JSON against its request declaration', async () => {
  const check = (body: unknown) =>
    assertContract(
      document,
      '/client-session/request-code',
      'post',
      Response.json({ status: 'code_requested' }, { status: 202, headers: privacyHeaders }),
      new Request('https://fixture.invalid/client-session/request-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    );
  await check({ token: 'ab'.repeat(32) });
  await expect(check({ token: 'wrong-shape' })).rejects.toThrow(/request/i);
});
test('a successful conditional write requires its declared request header', async () => {
  const check = (tag?: string) =>
    assertContract(
      document,
      '/admin/faq',
      'put',
      new Response(null, { status: 200 }),
      new Request('https://fixture.invalid/admin/faq', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(tag ? { 'If-Match': tag } : {}) },
        body: '[]',
      }),
    );
  await expect(check()).rejects.toThrow(/request header/i);
  await expect(check('W/"' + 'a'.repeat(32) + '"')).rejects.toThrow(/request header/i);
});
test.each(codeResponses)(
  'the code-request $status contract requires private headers and its own response shape',
  async ({ status, body }) => {
    const headers = new Headers(privacyHeaders);
    if (status === 429) headers.set('Retry-After', '60');
    const check = (value: unknown, fields: Headers) =>
      assertContract(
        document,
        '/client-session/request-code',
        'post',
        Response.json(value, { status, headers: fields }),
      );
    await check(body, headers);
    for (const name of headers.keys()) {
      const missing = new Headers(headers);
      missing.delete(name);
      await expect(check(body, missing)).rejects.toThrow(/Missing contract header/i);
    }
    if (status === 429) {
      for (const value of ['0', '1.5', 'later']) {
        const invalid = new Headers(headers);
        invalid.set('Retry-After', value);
        await expect(check(body, invalid)).rejects.toThrow(/Invalid contract header/i);
      }
    }
    for (const other of codeResponses.filter((r) => r.status !== status))
      await expect(check(other.body, headers)).rejects.toThrow(/schema mismatch/i);
  },
);
test('declared errors validate, undeclared status and wrong schemas fail', async () => {
  await expect(
    assertContract(
      document,
      '/inquiries',
      'post',
      Response.json(
        { error: { code: 'email_not_sent', message: 'Not sent', retryable: true } },
        { status: 502 },
      ),
    ),
  ).resolves.toBeUndefined();
  await expect(
    assertContract(
      document,
      '/inquiries',
      'post',
      Response.json(
        { error: { code: 'email_not_sent', message: 'Not sent', retryable: false } },
        { status: 502 },
      ),
    ),
  ).rejects.toThrow();
  await expect(
    assertContract(document, '/inquiries', 'post', Response.json({}, { status: 418 })),
  ).rejects.toThrow();
  await expect(
    assertContract(document, '/inquiries', 'post', Response.json({}, { status: 202 })),
  ).rejects.toThrow();
  await expect(
    assertContract(
      document,
      '/inquiries',
      'post',
      Response.json({ error: { code: 'rate_limited', message: 'Wait' } }, { status: 429 }),
    ),
  ).rejects.toThrow();
});
test.each(['401', '403'])('protected operations must declare %s', (status) => {
  const broken = structuredClone(document);
  const operation = broken.paths['/admin/gallery']?.get as { responses: Record<string, unknown> };
  delete operation.responses[status];
  expect(() => checkProtectedDeclarations(broken)).toThrow();
  expect(() => checkProtectedDeclarations(document)).not.toThrow();
});
test.each([
  ['Application/JSON; charset=utf-8', true],
  ['application/jsonp', false],
  ['text/plain; comment="application/json"', false],
] as const)(
  'the contract checker recognizes the declared JSON media type for %s',
  async (type, valid) => {
    const response = Response.json(
      { error: { code: 'email_not_sent', message: 'Not sent', retryable: true } },
      { status: 502, headers: { 'Content-Type': type } },
    );
    const result = assertContract(document, '/inquiries', 'post', response);
    if (valid) await expect(result).resolves.toBeUndefined();
    else await expect(result).rejects.toThrow('Expected JSON contract response');
  },
);
test.each([
  'https://production.example',
  'http://127.0.0.1.evil.invalid:8787',
  'http://localhost@evil.invalid',
  'file:///tmp/db',
])('test setup refuses nonlocal target %s', (target) => {
  expect(() => assertLocalTarget(target)).toThrow();
});
test.each(['http://127.0.0.1:8787', 'http://localhost:8787'])(
  'test setup permits explicit loopback %s',
  (target) => {
    expect(() => assertLocalTarget(target)).not.toThrow();
  },
);
