import { defineConfig, devices } from '@playwright/test';
import config from './playwright.config';
export default defineConfig({
  ...config,
  testIgnore: [],
  testMatch: '**/worker-isolation.spec.ts',
  workers: 1,
  projects: [{ name: 'worker-isolation', use: { ...devices['Desktop Chrome'] } }],
});
