import { Hono } from 'hono';
import { pricingDraftSchema } from '@radiant/shared';
import type { AppEnv } from '../../env';
import type { Runtime } from '../../services/runtime';
import { validate, jsonBody } from '../../middleware/validate';
import { publishPricing } from '../../services/pricing';
import { decodePricing, pricingSql } from '../../services/publicContent';
import { readPublication, reviewedTag } from '../../services/publication';
export function pricingRoutes(runtime: Runtime) {
  const app = new Hono<AppEnv>();
  app.get('/', async (c) => {
    const result = await readPublication(c.env.DB, 'pricing', c.env.DB.prepare(pricingSql));
    c.header('ETag', result.etag);
    return c.json(decodePricing(result.rows));
  });
  app.put('/', async (c) => {
    const expected = reviewedTag('pricing', c.req.header('If-Match'));
    const draft = validate(pricingDraftSchema, await jsonBody(c.req.raw));
    const result = await publishPricing(
      c.env.DB,
      draft,
      c.get('owner').email,
      c.get('requestId'),
      runtime.now(),
      expected,
    );
    c.header('ETag', result.etag);
    return c.json(result.value);
  });
  return app;
}
