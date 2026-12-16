import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

export default defineConfig({
  ...base,
  testDir: './scripts/cloudflare-recovery-rehearsal',
  testMatch: 'predecessor-browser.spec.ts',
  projects: [
    {
      name: 'packaged-chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.RI_SYSTEM_CHROME === '1' && { channel: 'chrome' }),
      },
    },
  ],
  use: { ...base.use, serviceWorkers: 'block' },
});
