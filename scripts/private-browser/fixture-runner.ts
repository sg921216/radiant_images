import { scopeKey } from './rehearsal-state';
import { barrierControls } from './write-barrier';
// Private fixture-runner entry. Its service binding selects the tester facet.
type Bindings = { REHEARSAL_TARGET: string; REHEARSAL_RUN: string; REHEARSAL_FIXTURES: Fetcher };
export default {
  async fetch(request: Request, env: Bindings) {
    const path = new URL(request.url).pathname;
    if (
      ![
        'POST /clock',
        'GET /clock',
        'POST /subscribe',
        'POST /unsubscribe',
        ...barrierControls,
      ].includes(request.method + ' ' + path)
    )
      return new Response(null, { status: 404 });
    const scope = { target: env.REHEARSAL_TARGET, run: env.REHEARSAL_RUN };
    try {
      scopeKey(scope);
    } catch {
      return new Response(null, { status: 503 });
    }
    if (!env.REHEARSAL_FIXTURES) return new Response(null, { status: 503 });
    const forwarded = new Request(request);
    forwarded.headers.set('X-Rehearsal-Target', scope.target);
    forwarded.headers.set('X-Rehearsal-Run', scope.run);
    return env.REHEARSAL_FIXTURES.fetch(forwarded);
  },
};
