import { env } from 'cloudflare:workers';
import { expect } from 'vitest';
import { seedLocalDatabase } from '../../src/db/seedData';
import type { Runtime } from '../../src/services/runtime';
import type { Env } from '../../src/env';
import { createApp } from './app';
import { ownerHeaders } from './owner';

export type OwnerShare = {
  sharingRevision: string;
  verificationAddress: string;
  otherClientCount: number;
  usesSeparateAddress: boolean;
  sharingEnabled: boolean;
  linkState: 'private' | 'shared' | 'replacement_required';
  shareUrl: string | null;
  message: string;
};
export const clientInput = {
  firstName: 'Studio',
  lastName: 'Fixture',
  email: 'reviewed@example.invalid',
  sessionTypeId: '01K00000000000000000000003',
  sessionDate: null,
  phone: null,
  notes: 'Original draft',
};
export function enable(owner: OwnerShare) {
  return {
    shared: true,
    addressConfirmed: true,
    confirmedAddress: owner.verificationAddress,
    reviewedOtherClientCount: owner.otherClientCount,
    expectedRevision: owner.sharingRevision,
  };
}
export const disable = (owner: OwnerShare) => ({
  shared: false,
  expectedRevision: owner.sharingRevision,
});
export async function sharingFixture(runtime: Partial<Runtime> = {}) {
  const now = new Date('2026-11-13T12:00:00Z');
  await seedLocalDatabase(env.DB, true);
  const headers = await ownerHeaders(env, now);
  const app = createApp({
    now: () => now,
    fetch: async () => new Response(null, { status: 503 }),
    ...runtime,
  });
  const bindings: Env = {
    ...env,
    WEB_ORIGIN: 'https://web.example.invalid',
    SESSION_SHARING_ENABLED: 'true',
  };
  const request = (
    path: string,
    method = 'GET',
    body?: unknown,
    auth: HeadersInit = headers,
    db = bindings.DB,
  ) =>
    app.request(
      'https://api.example.invalid' + path,
      {
        method,
        headers: auth,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      { ...bindings, DB: db },
    );
  async function client(email = clientInput.email) {
    const res = await request('/admin/clients', 'POST', { ...clientInput, email });
    expect(res.status).toBe(201);
    return (await res.json<{ id: string }>()).id;
  }
  const path = (id: string) => '/admin/clients/' + id;
  async function read(id: string) {
    const res = await request(path(id) + '/session-share');
    expect(res.status).toBe(200);
    return res.json<OwnerShare>();
  }
  const set = (id: string, body: unknown) => request(path(id) + '/session-share', 'PUT', body);
  const details = (id: string, owner: OwnerShare, message: string, recipientEmail: string | null) =>
    request(path(id) + '/session-details', 'PUT', {
      expectedRevision: owner.sharingRevision,
      message,
      recipientEmail,
    });
  async function share(id: string, owner: OwnerShare) {
    const res = await set(id, enable(owner));
    expect(res.status).toBe(200);
    return res.json<OwnerShare>();
  }
  const audits = (id: string) =>
    env.DB.prepare("SELECT count(*) AS n FROM audit_events WHERE entity_id=? AND outcome='ok'")
      .bind(id)
      .first<number>('n');
  const links = (id: string) =>
    env.DB.prepare(
      'SELECT count(*) AS n FROM client_session_links WHERE client_id=? AND retired_at IS NULL',
    )
      .bind(id)
      .first<number>('n');
  return {
    now,
    bindings,
    headers,
    request,
    path,
    client,
    read,
    set,
    details,
    share,
    audits,
    links,
  };
}
