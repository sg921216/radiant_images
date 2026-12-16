import { defineConfig, devices } from '@playwright/test';
// Suppress the automatic page snapshot on a failed private step.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: process.env.CI ? 1 : 0,
  failOnFlakyTests: true,
  // The Actions defaults embed author email, source diffs and free-form PR
  // titles in the HTML report. Keep only the revision for identification.
  captureGitInfo: { commit: false, diff: false },
  metadata: process.env.GITHUB_ACTIONS ? { ci: { commitHash: process.env.GITHUB_SHA } } : {},
  reporter: [
    ['./scripts/private-test-reporter.ts'],
    ['list'],
    ['html', { open: 'never', noSnippets: true }],
  ],
  use: {
    // The private reporter records the runner timeline on retry. Browser traces capture request data.
    trace: 'off',
    screenshot: 'off',
  },
  projects: [
    {
      name: 'chromium-desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
    },
    { name: 'chromium-mobile', use: { ...devices['Pixel 7'] } },
    {
      name: 'firefox-desktop',
      use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 900 } },
    },
    {
      name: 'webkit-desktop',
      use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 900 } },
    },
    { name: 'webkit-mobile', use: { ...devices['iPhone 13'] } },
  ],
  testIgnore: '**/worker-isolation.spec.ts',
});
