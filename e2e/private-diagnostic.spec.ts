import { apiOrigin } from './providers';
import { expect, test } from './fixtures';
import { writeFile } from 'node:fs/promises';

// A fixture for the diagnostic evidence gate. The parent run expects both attempts to fail.
test.use({ screenshot: 'off', video: 'off' });
test('controlled questionnaire diagnostic', async ({ page, request }) => {
  test.skip(
    process.env.RI_DIAGNOSTIC_TRIAL !== '1',
    'Runs only in the controlled diagnostic trial',
  );
  const api = apiOrigin();
  const response = await request.post(api + '/__test/performance', {
    headers: { 'X-Synthetic-Test': 'local-only' },
  });
  expect(response.ok()).toBe(true);
  const { questionnaireToken } = await response.json();
  await page.goto('/');
  await page.evaluate((token) => window.location.assign('/q/' + token), questionnaireToken);
  const field = page.getByLabel('Session preference 1', { exact: true });
  await expect(field).toBeVisible();
  await field.fill(['private-diagnostic', 'answer-fixture'].join('-'));
  const bounds = await field.boundingBox();
  expect(bounds).toBeTruthy();
  const boundsPath = test.info().outputPath('diagnostic-mask-bounds.json');
  await writeFile(boundsPath, JSON.stringify(bounds));
  await test
    .info()
    .attach('diagnostic-mask-bounds', { path: boundsPath, contentType: 'application/json' });
  await test.step('Review questionnaire delivery status', async () => {
    const submitted = await page
      .getByText('Your answers have been submitted.', { exact: true })
      .count();
    // Synthetic source-only marker for the HTML report check: trace-source@example.invalid
    expect(submitted, 'Controlled questionnaire submission check').toBe(1);
  });
});
