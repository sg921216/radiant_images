import { env } from 'cloudflare:workers';
import { createExecutionContext } from 'cloudflare:test';
import { expect } from 'vitest';
import { ReleaseOperations } from '../../src';
import { sha256 } from '../../src/services/crypto';
export async function controlFixture(
  deployment: { version: string; enabled: string; auth?: string } = {
    version: 'deployed-api',
    enabled: 'true',
  },
) {
  const operator = crypto.randomUUID(),
    reader = crypto.randomUUID();
  const bindings = {
    ...env,
    AUTH_KEY: deployment.auth ?? env.AUTH_KEY,
    RELEASE_TARGET: 'studio',
    RELEASE_VERSION: { id: deployment.version, tag: 'test', timestamp: new Date().toISOString() },
    SESSION_SHARING_ENABLED: deployment.enabled,
    RELEASE_CREDENTIALS: JSON.stringify({
      [await sha256(operator)]: 'release-operator',
      [await sha256(reader)]: 'status-only',
    }),
  };
  const control = new ReleaseOperations(createExecutionContext(), bindings);
  const stub = () => env.SCHEDULED_OPERATIONS.getByName('recovery');
  const call = (operation: string, body?: object, token: string = operator) =>
    control.fetch(
      new Request('https://control.invalid/v1/' + operation, {
        method: body ? 'POST' : 'GET',
        headers: token ? { Authorization: 'Bearer ' + token } : {},
        ...(body && { body: JSON.stringify(body) }),
      }),
    );
  const key = 'release/studio/owner';
  const writeOwner = async (
    releaseId: string,
    pauseId?: string,
    sharingMode: 'on' | 'off' = 'on',
  ) => {
    const previous = await stub().readRelease(key);
    const value = JSON.stringify({
      intent: {
        releaseId,
        target: 'studio',
        intended: { apiVersion: 'deployed-api', sharingMode },
      },
      phase: 'block',
      ...(pauseId && { writeResume: { releaseId, pauseId } }),
    });
    expect(await stub().writeRelease(key, previous?.version ?? null, value)).toBe(true);
  };
  const status = async (token = operator) =>
    (await call('schedules/status', undefined, token)).json<{
      pauseId: string;
      state: string;
      queued: number;
      active: number;
      writes: {
        state: string;
        active: number;
        outstanding?: { operationId: string; kind: string }[];
      };
    }>();
  return { reader, call, status, stub, writeOwner };
}
