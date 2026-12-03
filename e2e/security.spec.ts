import { test, expect } from './fixtures';
import { signInOwner, syntheticCaptcha, apiOrigin, control } from './providers';
import { sanitizeAttachmentText, sanitizeTestOutput } from '../scripts/sanitize-test-output';
import { privateText } from '../scripts/privacy-gates';
import { performanceSessionCode } from './performance-helpers';

test('verified session data is removed from diagnostic attachments before retention', async ({
  request,
}, info) => {
  const fixture = await request.post(apiOrigin() + '/__test/performance', {
    headers: { 'X-Synthetic-Test': 'local-only' },
  });
  expect(fixture.status()).toBe(200);
  const { ownerToken, clientId } = await fixture.json();
  await control(request, { sharingEnabled: true });
  const proof = await performanceSessionCode(request, ownerToken, clientId);
  const verified = await request.post(apiOrigin() + '/client-session/verify', { data: proof });
  expect(verified.status()).toBe(200);
  const reply = await verified.json();
  const original = JSON.stringify({ ...reply, url: '/s/' + proof.token, code: proof.code });
  expect(privateText(original)).toBe(true);
  const retained = sanitizeAttachmentText(original);
  const fields = [proof.token, proof.code, reply.rememberedAccess, ...Object.values(reply.summary)];
  expect(
    fields.some(
      (value) => typeof value === 'string' && value.length > 0 && retained.includes(value),
    ),
    'Retained diagnostics contain no session credential or summary value',
  ).toBe(false);
  expect(privateText(retained)).toBe(false);
  await info.attach('redacted-session-diagnostic', {
    body: retained,
    contentType: 'application/json',
  });
});
test('@smoke public, private and API responses enforce security headers while the application hydrates', async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (
      message.type() === 'error' &&
      /Content Security Policy|violates.*directive/.test(message.text())
    )
      errors.push(sanitizeTestOutput(message.text()));
  });
  for (const path of [
    '/',
    '/portfolio',
    '/contact',
    '/admin',
    '/admin/callback',
    '/q/invalid',
    '/s/invalid',
  ]) {
    const response = await request.get(path);
    expect(response.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(response.headers()['x-content-type-options']).toBe('nosniff');
    expect(response.headers()['referrer-policy']).toBe('no-referrer');
    if (path.startsWith('/admin') || path.startsWith('/q/') || path.startsWith('/s/'))
      expect(response.headers()['x-robots-tag']).toBe('noindex, nofollow');
    if (path.startsWith('/s/')) expect(response.headers()['cache-control']).toContain('no-store');
  }
  const api = await request.get(apiOrigin() + '/public/bootstrap');
  expect(api.headers()['content-security-policy']).toContain("default-src 'none'");
  await syntheticCaptcha(page);
  await page.goto('/contact');
  await expect(page.getByRole('heading', { name: 'Tell me your story.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Complete test verification' })).toBeVisible();
  await signInOwner(page, request);
  await expect(page.getByRole('link', { name: 'Clients', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
