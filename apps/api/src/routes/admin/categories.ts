import { Hono } from 'hono';
import { categoryListInputSchema } from '@radiant/shared';
import type { AppEnv } from '../../env';
import { jsonBody, validate } from '../../middleware/validate';
import { ownerCategories, saveCategories } from '../../services/categories';
import { publicationActions, reviewedTag } from '../../services/publication';

export function isCategorySave(method: string, path: string) {
  return method === 'PUT' && /^\/admin\/categories\/?$/.test(path);
}
export const categoryRoutes = new Hono<AppEnv>();
categoryRoutes.get('/', async (c) => {
  const { categories, revision } = await ownerCategories(c.env.DB);
  c.header('ETag', `"${revision}"`);
  return c.json(categories);
});
categoryRoutes.put('/', async (c) => {
  const expected = reviewedTag('categories', c.req.header('If-Match'));
  const rows = validate(categoryListInputSchema, await jsonBody(c.req.raw));
  const { categories, revision } = await saveCategories(c.env.DB, rows, expected, {
    actor: c.get('owner').email,
    action: publicationActions.categories,
    outcome: 'ok',
    requestId: c.get('requestId'),
    detail: { count: rows.length },
  });
  c.header('ETag', `"${revision}"`);
  return c.json(categories);
});
