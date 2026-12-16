import { test, expect } from 'vitest';
import { cloudflareIngress } from '../release-routing';

const zone = '1'.repeat(32),
  account = '2'.repeat(32);
const environment = {
  WEB_ORIGIN: 'https://app.radiantimagesct.com',
  API_ORIGIN: 'https://api.radiantimagesct.com',
  WEB_WORKER_NAME: 'radiant-images-web',
  API_WORKER_NAME: 'radiant-images-api',
  CLOUDFLARE_ACCOUNT_ID: account,
  CLOUDFLARE_API_TOKEN: crypto.randomUUID(),
};
function edge() {
  const domains = [
    { hostname: 'app.radiantimagesct.com', service: 'radiant-images-web', zone_id: zone },
    { hostname: 'api.radiantimagesct.com', service: 'radiant-images-api', zone_id: zone },
    { hostname: 'radiantimagesct.com', service: 'radiant-images-branding', zone_id: zone },
  ];
  const state = {
    domains,
    routes: [] as { pattern: string; script?: string }[],
    enabled: false,
    previews_enabled: false,
    denyApi: true,
    incomplete: false,
    ruleDrift: false,
  };
  const changes: { path: string; method: string; body: Record<string, unknown> }[] = [];
  const probes: string[] = [];
  const rulesetId = '3'.repeat(32),
    ruleId = '4'.repeat(32);
  const unrelated = { id: '5'.repeat(32), action: 'block', expression: 'false', enabled: true };
  let rules: Record<string, unknown>[] = [unrelated];
  const call: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    expect(request.redirect).toBe('manual');
    if (url.hostname !== 'api.cloudflare.com') {
      expect(request.headers.has('Authorization')).toBe(false);
      probes.push(request.url);
      return new Response(null, {
        status: state.denyApi || request.url === environment.WEB_ORIGIN + '/' ? 403 : 200,
        headers: { 'cf-ray': 'local' },
      });
    }
    expect(request.headers.get('Authorization')).toBe('Bearer ' + environment.CLOUDFLARE_API_TOKEN);
    const path = url.pathname.replace('/client/v4', '');
    const result = (data: unknown) =>
      Response.json({
        success: true,
        result: data,
        ...(state.incomplete && { result_info: { page: 1, total_pages: 2 } }),
      });
    if (path === '/zones')
      return result([
        { id: zone, name: 'radiantimagesct.com', account: { id: account }, status: 'active' },
      ]);
    if (path === '/accounts/' + account + '/workers/domains') return result(domains);
    if (path === '/zones/' + zone + '/workers/routes') return result(state.routes);
    if (path.endsWith('/subdomain'))
      return result({ enabled: state.enabled, previews_enabled: state.previews_enabled });
    if (path.endsWith('/entrypoint'))
      return result({
        phase: 'http_request_firewall_custom',
        id: rulesetId,
        rules: rules.map((r) =>
          state.ruleDrift && r.id === ruleId ? { ...r, expression: 'true' } : r,
        ),
      });
    const base = '/zones/' + zone + '/rulesets/' + rulesetId + '/rules';
    const body = (await request.json()) as Record<string, unknown>;
    changes.push({ path, method: request.method, body });
    if (path === '/zones/' + zone + '/purge_cache') return result({ id: zone });
    if (path !== base && path !== base + '/' + ruleId) throw Error('Unexpected rule URL');
    rules = [{ ...body, id: ruleId }, unrelated];
    return result({ id: rulesetId, rules });
  };
  return { state, changes, probes, ingress: cloudflareIngress(environment, call) };
}

test('V1 checks the actual versioned feed is denied on both sides of internal resume', async () => {
  const { ingress, probes, changes } = edge();
  await ingress.block();
  await ingress.verifyBlock('v1');
  expect(probes).toContain(environment.API_ORIGIN + '/public/v1/bootstrap');
  await ingress.purgeBootstrap('v1');
  expect(changes.at(-1)?.body.prefixes).toContain('api.radiantimagesct.com/public/v1/bootstrap');
});

test('rejects the live tester bindings, aliases and unverifiable routing before changing the zone', async () => {
  for (const change of [
    (s: ReturnType<typeof edge>['state']) => {
      s.domains[0]!.service = s.domains[1]!.service = 'ri-t071-tester';
    },
    (s) => {
      s.domains.pop();
      s.domains.pop();
    },
    (s) => s.domains.push({ ...s.domains[0]!, hostname: 'alias.radiantimagesct.com' }),
    (s) => s.routes.push({ pattern: '*.radiantimagesct.com/*', script: 'other' }),
    (s) =>
      s.routes.push({
        pattern: 'elsewhere.radiantimagesct.com/*',
        script: environment.API_WORKER_NAME,
      }),
    (s) => {
      s.enabled = true;
    },
    (s) => {
      s.previews_enabled = true;
    },
    (s) => {
      s.incomplete = true;
    },
  ] as ((state: ReturnType<typeof edge>['state']) => unknown)[]) {
    const { state, changes, ingress } = edge();
    change(state);
    await expect(ingress.block()).rejects.toThrow();
    expect(changes).toEqual([]);
  }
});

test('a predecessor purge requires both denials, targets both feed prefixes and verifies reopening', async () => {
  const { ingress, changes, state } = edge();
  await expect(ingress.purgeBootstrap()).rejects.toThrow();
  await ingress.block();
  state.denyApi = false;
  await expect(ingress.purgeBootstrap()).rejects.toThrow();
  state.denyApi = true;
  await ingress.purgeBootstrap();
  expect(changes.slice(1)).toEqual([
    {
      path: '/zones/' + zone + '/purge_cache',
      method: 'POST',
      body: {
        prefixes: [
          'api.radiantimagesct.com/public/bootstrap',
          'api.radiantimagesct.com/public/001/bootstrap',
        ],
      },
    },
  ]);
  await expect(ingress.verifyOpen()).rejects.toThrow();
  await ingress.open();
  await ingress.verifyOpen();
});

test('blocks both exact hosts with one rule and opens only after two independent external denials', async () => {
  const { ingress, changes, state, probes } = edge();
  await ingress.verifyRoutes();
  expect(changes).toHaveLength(0);
  await ingress.block();
  expect(changes).toHaveLength(1);
  expect(changes[0]).toMatchObject({
    method: 'POST',
    body: {
      action: 'block',
      enabled: true,
      expression: 'http.host in {"app.radiantimagesct.com" "api.radiantimagesct.com"}',
    },
  });
  expect(probes).toEqual([
    environment.WEB_ORIGIN + '/',
    environment.API_ORIGIN + '/public/bootstrap',
  ]);
  await ingress.block();
  state.denyApi = false;
  await expect(ingress.open()).rejects.toThrow();
  state.denyApi = true;
  state.ruleDrift = true;
  await expect(ingress.open()).rejects.toThrow();
  state.ruleDrift = false;
  state.previews_enabled = true;
  await expect(ingress.open()).rejects.toThrow();
  expect(changes).toHaveLength(1);
  state.previews_enabled = false;
  await ingress.open();
  expect(changes).toHaveLength(2);
  expect(changes[1]).toMatchObject({
    method: 'PATCH',
    body: { enabled: false, expression: changes[0]!.body.expression },
  });
  expect(changes[1]!.path).toBe(changes[0]!.path + '/' + '4'.repeat(32));
  await expect(ingress.verifyBlock()).rejects.toThrow();
});
