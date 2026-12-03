// Test entry points share this fixture. Only a tagged client PUT wraps its D1 binding.
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const lifetimeMs = 60_000;
export const barrierControls = [
  'POST /write-barrier/hold',
  'POST /write-barrier/held',
  'POST /write-barrier/release',
];
const response = (status: number) =>
  new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

export class WriteBarrier {
  private selected?: { id: string; expires: number; finish?: (status: number) => void } | undefined;

  async fetch(action: string, request: Request) {
    const body = await request.json<{ operationId?: unknown }>().catch(() => null);
    const id = body?.operationId;
    if (typeof id !== 'string' || !uuid.test(id)) return response(400);
    const selected = this.selected;
    if (action === 'hold') {
      if (selected && selected.expires > Date.now()) return response(409);
      selected?.finish?.(503);
      this.selected = { id, expires: Date.now() + lifetimeMs };
      return response(204);
    }
    if (!selected || selected.id !== id || selected.expires <= Date.now()) return response(409);
    if (action === 'held') return response(selected.finish ? 204 : 409);
    if (action === 'release' && selected.finish) {
      selected.finish(204);
      return response(204);
    }
    if (action !== 'arrive' || selected.finish) return response(409);
    // Loss of this instance or expiry of the tester's hold must never release a write.
    return new Promise<Response>((resolve) => {
      const timer = setTimeout(() => finish(503), selected.expires - Date.now());
      const finish = (status: number) => {
        clearTimeout(timer);
        this.selected = undefined;
        resolve(response(status));
      };
      selected.finish = finish;
    });
  }
}

export function rehearsalWriteDatabase(
  request: Request,
  db: D1Database,
  arrive: (id: string) => Promise<Response>,
): D1Database {
  const id = request.headers.get('X-Rehearsal-Operation');
  if (
    id === null ||
    request.method !== 'PUT' ||
    !/^\/admin\/clients\/[0-9A-HJKMNP-TV-Z]{26}\/?$/.test(new URL(request.url).pathname)
  )
    return db;
  // Both application versions commit the date and its success audit in this batch,
  // after authenticating the owner and validating the edit. Other requests keep their own DB.
  return {
    prepare: (query) => db.prepare(query),
    exec: (query) => db.exec(query),
    withSession: (bookmark) => db.withSession(bookmark),
    dump: () => db.dump(),
    async batch<T>(statements: D1PreparedStatement[]) {
      if (!uuid.test(id) || (await arrive(id)).status !== 204)
        throw new Error('Rehearsal write hold unavailable.');
      return db.batch<T>(statements);
    },
  };
}
