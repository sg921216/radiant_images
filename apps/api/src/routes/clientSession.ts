import { Hono, type Context } from 'hono';
import {
  codeRequestInputSchema,
  sessionViewInputSchema,
  forgetBrowserInputSchema,
  codeVerificationInputSchema,
} from '@radiant/shared';
import { sessionSharingEnabled, type AppEnv } from '../env';
import { consumeSessionQuota } from '../middleware/rateLimit';
import { ApiFault, jsonBody } from '../middleware/validate';
import {
  requestSessionCode,
  viewSession,
  verifySession,
  forgetSession,
  SessionLimit,
  unavailable,
} from '../services/clientSession';
import type { Runtime } from '../services/runtime';

function invalidEnvelope() {
  return new ApiFault(400, 'validation_failed', 'Send the required session fields.');
}
async function envelope(c: Context<AppEnv>) {
  const value: unknown = await jsonBody(c.req.raw);
  if (!value || typeof value !== 'object' || !('token' in value) || typeof value.token !== 'string')
    throw invalidEnvelope();
  if (!/^[0-9a-f]{64}$/.test(value.token)) throw unavailable();
  return value as Record<string, unknown> & { token: string };
}
export function clientSessionRoutes(runtime: Runtime) {
  const routes = new Hono<AppEnv>();
  const clock = () => runtime.proofTime?.() ?? runtime.now();
  const quota = (c: Context<AppEnv>, action: string, max: number, now: Date) =>
    consumeSessionQuota(
      c.env,
      action,
      c.req.header('CF-Connecting-IP') ?? 'missing-trusted-ip',
      max,
      now,
    );
  routes.post('/view', async (c) => {
    if (!sessionSharingEnabled(c.env)) throw unavailable();
    const input = sessionViewInputSchema.safeParse(await envelope(c));
    if (!input.success) throw invalidEnvelope();
    const now = await clock();
    const wait = await quota(c, 'view', 30, now);
    if (wait) throw new SessionLimit(wait);
    return c.json(await viewSession(c.env, input.data.token, input.data.rememberedAccess, now));
  });
  routes.post('/request-code', async (c) => {
    if (!sessionSharingEnabled(c.env)) throw unavailable();
    const input = codeRequestInputSchema.safeParse(await envelope(c));
    if (!input.success) throw invalidEnvelope();
    const now = await clock();
    const wait = await quota(c, 'request-code', 5, now);
    return c.json(await requestSessionCode(c.env, runtime, input.data.token, now, wait), 202);
  });
  routes.post('/verify', async (c) => {
    if (!sessionSharingEnabled(c.env)) throw unavailable();
    const value = await envelope(c);
    if (!('code' in value) || typeof value.code !== 'string' || Object.keys(value).length !== 2)
      throw invalidEnvelope();
    const now = await clock();
    const wait = await quota(c, 'verify', 10, now);
    if (wait) throw new SessionLimit(wait);
    const parsed = codeVerificationInputSchema.safeParse(value);
    return c.json(
      await verifySession(c.env, value.token, parsed.success ? parsed.data.code : '', now),
    );
  });
  routes.post('/forget', async (c) => {
    const enabled = sessionSharingEnabled(c.env);
    const input = forgetBrowserInputSchema.safeParse(
      await envelope(c).catch((e) => {
        if (!enabled) throw unavailable();
        throw e;
      }),
    );
    if (!input.success) throw enabled ? invalidEnvelope() : unavailable();
    await forgetSession(c.env, input.data.token, input.data.rememberedAccess);
    return c.body(null, 204);
  });
  return routes;
}
