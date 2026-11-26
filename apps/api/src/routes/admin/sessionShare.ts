import { Hono, type Context } from 'hono';
import { idSchema, sessionDetailsInputSchema, sessionShareInputSchema } from '@radiant/shared';
import type { AppEnv } from '../../env';
import { jsonBody, validate } from '../../middleware/validate';
import { ownerShare, saveSessionDetails, setSessionShare } from '../../services/sessionShare';
import type { Runtime } from '../../services/runtime';

export function sessionShareRoutes(runtime: Runtime) {
  const routes = new Hono<AppEnv>();
  const actor = (c: Context<AppEnv>) => ({
    actor: c.get('owner').email,
    requestId: c.get('requestId'),
  });
  routes.get('/:id/session-share', async (c) =>
    c.json(await ownerShare(c.env, validate(idSchema, c.req.param('id')))),
  );
  routes.put('/:id/session-share', async (c) => {
    const input = validate(sessionShareInputSchema, await jsonBody(c.req.raw));
    return c.json(
      await setSessionShare(
        c.env,
        validate(idSchema, c.req.param('id')),
        input,
        actor(c),
        runtime.now(),
      ),
    );
  });
  routes.put('/:id/session-details', async (c) => {
    const input = validate(sessionDetailsInputSchema, await jsonBody(c.req.raw));
    return c.json(
      await saveSessionDetails(
        c.env,
        validate(idSchema, c.req.param('id')),
        input,
        actor(c),
        runtime.now(),
      ),
    );
  });
  return routes;
}
