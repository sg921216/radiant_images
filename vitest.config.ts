import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    allowOnly: false,
    // Large local runs start jsdom, Worker runtimes and Wrangler together.
    // Limit contention without relaxing the per-test deadlines.
    ...(availableParallelism() > 4 && { maxWorkers: 4 }),
    projects: [
      'packages/shared/vitest.config.ts',
      'apps/web/vitest.config.ts',
      'apps/api/vitest.config.ts',
      {
        test: {
          name: 'tooling',
          allowOnly: false,
          include: ['scripts/tests/**/*.test.ts'],
          environment: 'node',
        },
      },
    ],
  },
});
