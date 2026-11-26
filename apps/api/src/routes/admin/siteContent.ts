import { Hono, type Context } from 'hono';
import {
  homeInputSchema,
  pageDescriptionsInputSchema,
  socialLinksInputSchema,
} from '@radiant/shared';
import type { AppEnv } from '../../env';
import { jsonBody, validate } from '../../middleware/validate';
import type { Runtime } from '../../services/runtime';
import { publicationEvent, reviewedTag } from '../../services/publication';
import { ownerSiteContent, saveSiteSection } from '../../services/siteContent';
export function siteContentRoutes(runtime: Runtime) {
  const app = new Hono<AppEnv>();
  app.get('/site-content', async (c) => c.json(await ownerSiteContent(c.env.DB)));
  async function publish(
    c: Context<AppEnv>,
    edit: Parameters<typeof saveSiteSection>[1],
    expected: string,
  ) {
    const etag = await saveSiteSection(
      c.env.DB,
      edit,
      expected,
      publicationEvent(c, edit.section),
      runtime.now().toISOString(),
    );
    c.header('ETag', etag);
    return c.json(edit.value);
  }
  app.put('/home', async (c) => {
    const expected = reviewedTag('home', c.req.header('If-Match'));
    return publish(
      c,
      { section: 'home', value: validate(homeInputSchema, await jsonBody(c.req.raw)) },
      expected,
    );
  });
  app.put('/page-descriptions', async (c) => {
    const expected = reviewedTag('descriptions', c.req.header('If-Match'));
    return publish(
      c,
      {
        section: 'descriptions',
        value: validate(pageDescriptionsInputSchema, await jsonBody(c.req.raw)),
      },
      expected,
    );
  });
  app.put('/social-links', async (c) => {
    const expected = reviewedTag('social', c.req.header('If-Match'));
    return publish(
      c,
      { section: 'social', value: validate(socialLinksInputSchema, await jsonBody(c.req.raw)) },
      expected,
    );
  });
  return app;
}
