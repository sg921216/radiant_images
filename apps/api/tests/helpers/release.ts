import { env } from 'cloudflare:workers';
import { createExecutionContext } from 'cloudflare:test';
import { expect } from 'vitest';
import { ReleaseOperations } from '../../src';
import { sha256 } from '../../src/services/crypto';
import { captureDeployment } from '../../../../scripts/release-capture';
export async function controlFixture(
  deployment: {
    version: string;
    enabled: string;
    auth?: string;
    startClosed?: string;
    delivery?: string;
  } = {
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
    ...(deployment.startClosed && { RELEASE_START_CLOSED: deployment.startClosed }),
    RELEASE_VERSION: { id: deployment.version, tag: 'test', timestamp: new Date().toISOString() },
    SESSION_SHARING_ENABLED: deployment.enabled,
    ...(deployment.delivery && { VERIFICATION_DELIVERY_DIGEST: deployment.delivery }),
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
  async function planCapture(pauseId: string) {
    const prior = (await stub().readRelease(key))!;
    const owner = JSON.parse(prior.value);
    owner.intent.starting = { apiVersion: deployment.version };
    owner.pending = { action: 'capture', token: crypto.randomUUID() };
    owner.capture = { pauseId };
    expect(await stub().writeRelease(key, prior.version, JSON.stringify(owner))).toBe(true);
  }
  async function capture(closure: { releaseId: string; pauseId: string }) {
    const bookmark = crypto.randomUUID();
    return captureDeployment(
      closure,
      call,
      {
        CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
        D1_DATABASE_ID: crypto.randomUUID(),
        CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
      },
      async () => Response.json({ success: true, result: { bookmark } }),
    );
  }
  return { reader, call, status, stub, writeOwner, planCapture, capture };
}
