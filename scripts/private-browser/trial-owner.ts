import type { Env } from '../../apps/api/src/env';
import { createApp } from '../../apps/api/src';
import { apiOrigin, gateway, webOrigin } from './gateway';

// Run the normal Google sign-in and owner approval on the registered loopback
// origins while the candidate serves Contact on its pinned HTTPS origins.
const app = createApp();
const reads = new Set([
  '/auth/google/start',
  '/auth/google/callback',
  '/auth/session',
  '/admin/config',
]);
const writes = new Set(['/auth/exchange', '/auth/logout']);

export default {
  fetch(request: Request, env: Env & { TRIAL_RUN_ID: string }, ctx: ExecutionContext) {
    return gateway(request, apiOrigin, async (forwarded) => {
      const path = new URL(forwarded.url).pathname;
      if (
        env.WEB_ORIGIN !== webOrigin ||
        env.API_ORIGIN !== apiOrigin ||
        env.TRIAL_TARGET !== 'live-mail-trial' ||
        env.TRIAL_LIVE_SENDING !== 'disabled' ||
        !env.TRIAL_RUN_ID
      )
        return new Response(null, { status: 503 });
      const approval = path === '/admin/trial-read/' + env.TRIAL_RUN_ID;
      const allowed =
        (forwarded.method === 'GET' && (reads.has(path) || approval)) ||
        (forwarded.method === 'POST' && (writes.has(path) || approval)) ||
        (forwarded.method === 'OPTIONS' && (reads.has(path) || writes.has(path) || approval));
      if (!allowed) return new Response(null, { status: 404 });
      return app.fetch(forwarded, env, ctx);
    });
  },
} satisfies ExportedHandler<Env & { TRIAL_RUN_ID: string }>;
