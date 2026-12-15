import { test, expect } from './fixtures';
import { control, sentCount, signInOwner, syntheticCaptcha, apiOrigin } from './providers';
test('@smoke settings update public recovery details and inquiry delivery independently within 60 seconds', async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(70000);
  const visitor = await context.newPage();
  await syntheticCaptcha(visitor);
  await visitor.goto('/contact');
  await expect(visitor.getByRole('link', { name: 'hello@example.invalid' })).toBeVisible();
  await visitor.getByLabel('First name', { exact: true }).fill('Avery');
  await visitor.getByLabel('Last name', { exact: true }).fill('Example');
  await visitor.getByLabel('Email address', { exact: true }).fill('avery@example.invalid');
  await visitor.getByLabel('Session type', { exact: true }).selectOption({ label: 'Family' });
  await visitor.getByLabel('Shoot location', { exact: true }).selectOption('Outdoors');
  await signInOwner(page, request);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Private inquiry recipient').fill('changed-inquiries@example.invalid');
  await page
    .getByLabel('Public contact email (displayed on the website)')
    .fill('recovery@example.invalid');
  await page.getByLabel('Shoot locations (one per line, in display order)').fill('Garden\nStudio');
  const start = Date.now();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('status')).toContainText('Settings saved');
  await expect(visitor.getByRole('link', { name: 'recovery@example.invalid' })).toBeVisible({
    timeout: 60000,
  });
  expect(Date.now() - start).toBeLessThan(60000);
  await expect(visitor.getByLabel('Shoot location', { exact: true }).locator('option')).toHaveText([
    'Choose an option',
    'Garden',
    'Studio',
    'Outdoors (no longer available)',
  ]);
  await visitor.getByRole('button', { name: 'Complete test verification' }).click();
  await visitor.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(visitor.getByRole('alert')).toContainText('current location');
  await expect(visitor.getByLabel('First name', { exact: true })).toHaveValue('Avery');
  await visitor.getByLabel('Shoot location', { exact: true }).selectOption('Garden');
  await visitor.getByRole('button', { name: 'Send inquiry' }).click();
  await expect(visitor.getByRole('status')).toContainText('accepted for delivery');
  const sent = await request.get(apiOrigin() + '/__test/messages', {
    headers: { 'X-Synthetic-Test': 'local-only' },
  });
  const messages = ((await sent.json()) as { messages: string[] }).messages;
  expect(messages).toHaveLength(1);
  const mime = Buffer.from(JSON.parse(messages[0]!).raw, 'base64url').toString('utf-8');
  expect(mime).toContain('To: changed-inquiries@example.invalid');
  expect(mime).toContain('From: owner@example.invalid');
  expect(mime).not.toContain('recovery@example.invalid');
  await expect(visitor.locator('body')).not.toContainText('changed-inquiries@example.invalid');
  await page.getByLabel('Gmail sender address').fill('unverified@example.invalid');
  await page
    .getByLabel('Public contact email (displayed on the website)')
    .fill('never-published@example.invalid');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('status')).toContainText('accepted send-as alias');
  await page.reload();
  await expect(page.getByLabel('Public contact email (displayed on the website)')).toHaveValue(
    'recovery@example.invalid',
  );
  await visitor.close();
});

test('@smoke changing a verified sender while sharing is on requires matching delivery evidence', async ({
  page,
  context,
  request,
}) => {
  await control(request, { sharingEnabled: true });
  await signInOwner(page, request);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  const sender = page.getByLabel('Gmail sender address');
  const contact = page.getByLabel('Public contact email (displayed on the website)');
  const save = page.getByRole('button', { name: 'Save settings' });
  const originalContact = 'booking@example.invalid';
  await contact.fill(originalContact);
  await save.click();
  await expect(page.getByRole('status')).toContainText('Settings saved');
  const alias = 'portraits@example.invalid';
  await sender.fill(alias);
  await contact.fill('studio-contact@example.invalid');
  const attempt = page.waitForResponse(
    (response) => response.url().endsWith('/admin/config') && response.request().method() === 'PUT',
  );
  await save.click();
  expect((await attempt).status()).toBe(400);
  await expect(sender).toHaveAttribute('aria-invalid', 'true');
  await expect(sender).toHaveAccessibleDescription(
    /suspend sharing.*change the sender.*delivery trial/i,
  );
  await expect(sender).toHaveValue(alias);
  await expect(contact).toHaveValue('studio-contact@example.invalid');

  const inspector = await context.newPage();
  await signInOwner(inspector, request);
  await inspector.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(inspector.getByLabel('Gmail sender address')).toHaveValue('owner@example.invalid');
  await expect(inspector.getByLabel('Public contact email (displayed on the website)')).toHaveValue(
    originalContact,
  );

  await control(request, { qualifyPortraitSender: true });
  await save.click();
  await expect(page.getByRole('status')).toContainText('Settings saved');
  await expect(sender).toHaveAttribute('aria-invalid', 'false');
  await inspector.reload();
  await expect(inspector.getByLabel('Gmail sender address')).toHaveValue(alias);
  await expect(inspector.getByLabel('Public contact email (displayed on the website)')).toHaveValue(
    'studio-contact@example.invalid',
  );
  expect(await sentCount(request)).toBe(0);
});

test('a Settings hold preserves a refused draft for one explicit retry', async ({
  page,
  request,
}) => {
  await signInOwner(page, request);
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  const input = page.getByLabel('Private inquiry recipient');
  const save = page.getByRole('button', { name: 'Save settings' });
  const recipient = 'retry@example.invalid';
  const replies: number[] = [];
  page.on('response', (res) => {
    if (res.url().endsWith('/admin/config') && res.request().method() === 'PUT')
      replies.push(res.status());
  });
  await input.fill(recipient);
  await control(request, { settingsHold: true });
  try {
    await save.click();
    await expect.poll(() => replies).toEqual([503]);
    await expect(page.getByRole('status')).toContainText(/try again/i);
    await expect(input).toHaveValue(recipient);
  } finally {
    await control(request, { settingsHold: false });
  }
  await save.click();
  await expect(page.getByRole('status')).toContainText('Settings saved');
  await page.reload();
  await expect(input).toHaveValue(recipient);
  expect(replies).toEqual([503, 200]);
  expect(await sentCount(request)).toBe(0);
});
