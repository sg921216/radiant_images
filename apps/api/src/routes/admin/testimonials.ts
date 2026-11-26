import { Hono } from 'hono';
import { testimonialListInputSchema } from '@radiant/shared';
import { jsonBody, validate } from '../../middleware/validate';
import { publicationEvent, reviewedTag } from '../../services/publication';
import { ownerTestimonials, saveTestimonials } from '../../services/testimonials';
import type { AppEnv } from '../../env';
import type { Runtime } from '../../services/runtime';
export function testimonialRoutes(runtime: Runtime) {
  const app = new Hono<AppEnv>();
  app.get('/', async (c) => {
    const { rows, etag } = await ownerTestimonials(c.env.DB);
    c.header('ETag', etag);
    return c.json(rows);
  });
  app.put('/', async (c) => {
    const expected = reviewedTag('testimonials', c.req.header('If-Match'));
    const draft = validate(testimonialListInputSchema, await jsonBody(c.req.raw));
    const { rows, etag } = await saveTestimonials(
      c.env.DB,
      draft,
      expected,
      publicationEvent(c, 'testimonials'),
      runtime.now().toISOString(),
    );
    c.header('ETag', etag);
    return c.json(rows);
  });
  return app;
}
