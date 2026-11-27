import { DurableObject } from 'cloudflare:workers';
import type { Env } from '../env';
import { createApp } from '../index';
import { publicReadPolicy } from '../routes/public';
import { restoreStatus } from './backup';

export function bulkReadKey(method: string, path: string) {
  if (method !== 'GET' && method !== 'HEAD') return;
  if (['/public/bootstrap', '/public/001/bootstrap', '/public/v1/bootstrap'].includes(path))
    return 'public';
  if (path === '/admin/gallery') return 'gallery';
  if (path === '/admin/clients') return 'clients';
}

// One coordinator per read model. Only the three validated public representations are reusable.
export class BulkReads extends DurableObject<Env> {
  private active = 0;
  private readonly app = createApp();
  private readonly publications = new Map<string, { started: number; json: string }>();

  protected async execute(request: Request): Promise<Response> {
    return this.app.fetch(request, this.env);
  }

  async fetch(request: Request): Promise<Response> {
    if (!bulkReadKey(request.method, new URL(request.url).pathname))
      return new Response(null, { status: 404 });
    return this.admit(request);
  }

  async publicBootstrap(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (bulkReadKey(request.method, url.pathname) !== 'public')
      return new Response(null, { status: 404 });
    const bypass =
      url.search ||
      [
        'Authorization',
        'Cookie',
        'Cache-Control',
        'Pragma',
        'Range',
        'If-None-Match',
        'If-Modified-Since',
      ].some((h) => request.headers.has(h));
    return this.admit(request, bypass ? undefined : url.pathname);
  }

  private async admit(request: Request, publication?: string): Promise<Response> {
    if (this.active >= 8)
      return Response.json(
        {
          error: {
            code: 'temporarily_unavailable',
            message: 'The website is busy. Try again shortly.',
          },
        },
        { status: 503, headers: { 'Retry-After': '2', 'Cache-Control': 'no-store' } },
      );
    this.active++;
    try {
      return await (publication
        ? this.readPublication(request, publication)
        : this.execute(request));
    } finally {
      this.active--;
    }
  }

  private async readPublication(request: Request, path: string): Promise<Response> {
    const started = Date.now();
    const entry = this.publications.get(path);
    if (entry && started - entry.started < 20_000 && !(await restoreStatus(this.env))) {
      const age = Date.now() - entry.started;
      if (age >= 0 && age < 20_000) {
        return new Response(request.method === 'HEAD' ? null : entry.json, {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': publicReadPolicy,
            'Cache-Status': 'Radiant; hit',
            Age: String(Math.ceil(age / 1000)),
          },
        });
      }
    }
    const response = await this.execute(request);
    if (
      request.method !== 'GET' ||
      response.status !== 200 ||
      response.headers.get('Cache-Control') !== publicReadPolicy
    )
      return response;
    const json = await response.text();
    if (started >= (this.publications.get(path)?.started ?? 0))
      this.publications.set(path, { started, json });
    const fresh = new Response(json, response);
    fresh.headers.set('Age', String(Math.ceil((Date.now() - started) / 1000)));
    fresh.headers.set('Cache-Status', 'Radiant; fwd=uri-miss');
    return fresh;
  }
}
