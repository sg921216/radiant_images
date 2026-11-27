import { Hono } from 'hono';
import type { AppEnv } from '../env';
import type { Runtime } from '../services/runtime';
import { publicContent } from '../services/publicContent';
export const publicReadPolicy = 'public, max-age=0, s-maxage=20, must-revalidate';
export function publicRoutes(runtime: Runtime) {
  const app = new Hono<AppEnv>();
  for (const [path, version] of [
    ['/bootstrap', 'archived'],
    ['/001/bootstrap', '001'],
    ['/v1/bootstrap', 'v1'],
  ] as const)
    app.get(path, async (c) => {
      const body = await publicContent(c.env, runtime.now(), version);
      c.header('Cache-Control', publicReadPolicy);
      return c.json(body);
    });
  return app;
}
