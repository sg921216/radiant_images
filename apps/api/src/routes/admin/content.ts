import { Hono } from 'hono';
import { pageEditSchema, faqEditSchema, pageSchema, faqSchema } from '@radiant/shared';
import type { AppEnv } from '../../env';
import type { Runtime } from '../../services/runtime';
import { validate, jsonBody, ApiFault } from '../../middleware/validate';
import { readPublication, publishSection, reviewedTag } from '../../services/publication';
import { audit, fallbackAudit } from '../../services/audit';
import { ownerCategories } from '../../services/categories';
function copyPage(key: string) {
  const result = pageSchema.shape.page.safeParse(key);
  if (!result.success)
    throw new ApiFault(400, 'validation_failed', 'Choose a current page.', {
      page: 'Choose About, Maternity, Newborn or Family.',
    });
  return result.data;
}
export function contentRoutes(runtime: Runtime) {
  const app = new Hono<AppEnv>();
  app.get('/categories', async (c) => {
    const { categories, revision } = await ownerCategories(c.env.DB);
    c.header('ETag', `"${revision}"`);
    return c.json(categories);
  });
  for (const path of ['/pages/:page', '/faq'])
    app.use(path, async (c, next) => {
      await next();
      if (c.res.status === 400) {
        const event = {
          actor: c.get('owner').email,
          action: 'content.validation',
          outcome: 'error' as const,
          requestId: c.get('requestId'),
        };
        try {
          await audit(c.env.DB, event);
        } catch {
          fallbackAudit(event, 'audit_write_failed');
        }
      }
    });
  app.get('/pages/:page', async (c) => {
    const section = copyPage(c.req.param('page'));
    const { rows, etag } = await readPublication(
      c.env.DB,
      section,
      c.env.DB.prepare(
        'SELECT page,intro_md AS introMd,how_it_works FROM page_content WHERE page=?',
      ).bind(section),
    );
    const row = rows[0];
    if (!row) throw new ApiFault(500, 'content_unavailable', 'The published page is unavailable.');
    c.header('ETag', etag);
    return c.json(
      pageSchema.parse({
        page: row.page,
        introMd: row.introMd,
        howItWorks: JSON.parse(String(row.how_it_works)),
      }),
    );
  });
  app.get('/faq', async (c) => {
    const { rows, etag } = await readPublication(
      c.env.DB,
      'faq',
      c.env.DB.prepare(
        'SELECT id,question,answer,sort_order AS sortOrder FROM faq_entries ORDER BY sort_order',
      ),
    );
    c.header('ETag', etag);
    return c.json(faqSchema.array().parse(rows));
  });
  app.put('/pages/:page', async (c) => {
    const section = copyPage(c.req.param('page'));
    const expected = reviewedTag(section, c.req.header('If-Match'));
    const page = validate(pageEditSchema, await jsonBody(c.req.raw));
    if (page.page !== c.req.param('page'))
      throw new ApiFault(400, 'validation_failed', 'The page does not match the selected section.');
    const etag = await publishSection(
      c.env.DB,
      section,
      expected,
      {
        actor: c.get('owner').email,
        action: 'content.page_saved',
        entityType: 'page',
        entityId: page.page,
        outcome: 'ok',
        requestId: c.get('requestId'),
      },
      (guard) => [
        c.env.DB.prepare(
          `UPDATE page_content SET intro_md=?,how_it_works=?,updated_at=? WHERE page=? AND ${guard}`,
        ).bind(
          page.introMd,
          JSON.stringify(page.howItWorks),
          runtime.now().toISOString(),
          page.page,
        ),
      ],
    );
    c.header('ETag', etag);
    return c.json(page);
  });
  app.put('/faq', async (c) => {
    const expected = reviewedTag('faq', c.req.header('If-Match'));
    const entries = validate(faqEditSchema, await jsonBody(c.req.raw));
    const etag = await publishSection(
      c.env.DB,
      'faq',
      expected,
      {
        actor: c.get('owner').email,
        action: 'content.faq_saved',
        entityType: 'faq',
        outcome: 'ok',
        requestId: c.get('requestId'),
        detail: { count: entries.length },
      },
      (guard) => [
        c.env.DB.prepare(`DELETE FROM faq_entries WHERE ${guard}`),
        ...entries.map((entry, index) =>
          c.env.DB.prepare(
            `INSERT INTO faq_entries (id,question,answer,sort_order,created_at,updated_at) SELECT ?,?,?,?,?,? WHERE ${guard}`,
          ).bind(
            entry.id,
            entry.question,
            entry.answer,
            index,
            runtime.now().toISOString(),
            runtime.now().toISOString(),
          ),
        ),
      ],
    );
    c.header('ETag', etag);
    return c.json(entries.map((entry, index) => ({ ...entry, sortOrder: index })));
  });
  return app;
}
