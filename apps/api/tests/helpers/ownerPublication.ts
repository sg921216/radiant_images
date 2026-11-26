import { env } from 'cloudflare:workers';
import { expect } from 'vitest';
import type { V1Bootstrap } from '@radiant/shared';
import { createApp } from './app';
import { ownerHeaders } from './owner';
import { seedLocalDatabase } from '../../src/db/seedData';

export const app = createApp({ now: () => new Date('2026-11-13T12:00:00Z'), fetch });
export const id = (n: number) => String(n).padStart(26, '0');
export async function setup() {
  await seedLocalDatabase(env.DB, true);
  return ownerHeaders(env);
}
export function put(
  path: string,
  body: unknown,
  tag: string | null,
  headers: Record<string, string>,
) {
  return app.request(
    '/admin/' + path,
    {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json', ...(tag && { 'If-Match': tag }) },
      body: JSON.stringify(body),
    },
    env,
  );
}
export async function refused(response: Response, status: number, action: string) {
  expect(response.status).toBe(status);
  const events = (
    await env.DB.prepare('SELECT action,outcome,detail FROM audit_events WHERE request_id=?')
      .bind(response.headers.get('X-Request-Id'))
      .all()
  ).results;
  const { error } = await response.json<{
    error: { code: string; fields?: Record<string, string> };
  }>();
  expect(events).toEqual([
    {
      action,
      outcome: 'error',
      detail: JSON.stringify({ code: status === 500 ? 'mutation_failed' : error.code }),
    },
  ]);
  return error.fields ?? {};
}
export async function visible() {
  const response = await app.request('/public/v1/bootstrap', {}, env);
  expect(response.status).toBe(200);
  return response.json<V1Bootstrap>();
}
