import { z } from '../packages/shared/src/validation';

const zoneName = 'radiantimagesct.com';
const phase = 'http_request_firewall_custom';
const ref = 'radiant_release_closure';
const id = z.string().regex(/^[a-f0-9]{32}$/);
const worker = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/);
const envelope = z.object({
  success: z.literal(true),
  result: z.unknown(),
  result_info: z
    .object({
      total_pages: z.number().max(1).optional(),
      total_count: z.number().optional(),
      cursors: z.object({ after: z.string().nullish() }).optional(),
    })
    .optional(),
});
const ruleset = z.object({
  id,
  phase: z.literal(phase),
  rules: z
    .array(
      z.object({
        id,
        ref: z.string().optional(),
        action: z.string(),
        expression: z.string(),
        enabled: z.boolean().optional(),
      }),
    )
    .default([]),
});

function applicationHost(origin: string | undefined) {
  const url = new URL(origin ?? '');
  if (
    url.origin !== origin ||
    url.protocol !== 'https:' ||
    url.port ||
    !url.hostname.endsWith('.' + zoneName) ||
    !/^[a-z0-9.-]+$/.test(url.hostname)
  )
    throw Error('Expected a distinct HTTPS application host in the production zone');
  return url.hostname;
}

function matchesHost(pattern: string, host: string) {
  const domain = pattern
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]!;
  if (!domain || !/^[a-z0-9.*-]+$/.test(domain)) throw Error('Unknown Worker route pattern');
  return new RegExp('^' + domain.replaceAll('.', '\\.').replaceAll('*', '.*') + '$').test(host);
}

// Supply the read-only routing credential for the workflow check. A release
// runner can use the mutation callbacks only inside its durable owner transitions.
export function cloudflareIngress(
  values: Record<string, string | undefined>,
  call: typeof fetch = fetch,
) {
  const account = id.parse(values.CLOUDFLARE_ACCOUNT_ID);
  const token = values.CLOUDFLARE_API_TOKEN;
  const hosts = [applicationHost(values.WEB_ORIGIN), applicationHost(values.API_ORIGIN)];
  const services = [worker.parse(values.WEB_WORKER_NAME), worker.parse(values.API_WORKER_NAME)];
  if (
    !token ||
    new Set(hosts).size !== 2 ||
    new Set(services).size !== 2 ||
    services.includes('radiant-images-branding')
  )
    throw Error('Incomplete production routing settings');
  const expression = 'http.host in {"' + hosts.join('" "') + '"}';
  const prefix = '/accounts/' + account + '/workers';
  async function request(path: string, method = 'GET', body?: object, allowMissing = false) {
    const response = await call('https://api.cloudflare.com/client/v4' + path, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      ...(body && { body: JSON.stringify(body) }),
    });
    if (allowMissing && response.status === 404) return undefined;
    if (!response.ok) throw Error('Cloudflare routing request failed (' + response.status + ')');
    const data = envelope.safeParse(await response.json());
    if (!data.success) throw Error('Cloudflare routing response incomplete');
    const { result, result_info: info } = data.data;
    if (
      info?.cursors?.after ||
      (Array.isArray(result) &&
        info?.total_count !== undefined &&
        info.total_count !== result.length)
    )
      throw Error('Incomplete Cloudflare routing inventory');
    return result;
  }
  async function verifyRoutes() {
    const [zone] = z
      .tuple([
        z.object({
          id,
          name: z.literal(zoneName),
          status: z.literal('active'),
          account: z.object({ id: z.literal(account) }),
        }),
      ])
      .parse(await request('/zones?name=' + zoneName));
    const domains = z
      .array(
        z.object({
          hostname: z.string(),
          service: z.string(),
          zone_id: id,
          environment: z.string().optional(),
        }),
      )
      .parse(await request(prefix + '/domains'));
    const routes = z
      .array(z.object({ pattern: z.string(), script: z.string().nullish() }))
      .parse(await request('/zones/' + zone.id + '/workers/routes'));
    for (const [i, service] of services.entries()) {
      const bound = domains.filter((d) => d.service === service || d.hostname === hosts[i]);
      const binding = bound[0];
      if (
        bound.length !== 1 ||
        !binding ||
        binding.hostname !== hosts[i] ||
        binding.service !== service ||
        binding.zone_id !== zone.id ||
        (binding.environment && binding.environment !== 'production') ||
        routes.some((r) => r.script === service || matchesHost(r.pattern, hosts[i]!))
      )
        throw Error('Unexpected Worker mapping for ' + hosts[i]);
      const aliases = await request(prefix + '/scripts/' + service + '/subdomain');
      if (
        !z
          .object({ enabled: z.literal(false), previews_enabled: z.literal(false) })
          .safeParse(aliases).success
      )
        throw Error('Public Worker aliases are enabled or unverified');
    }
    return '/zones/' + zone.id + '/rulesets';
  }

  async function readRule() {
    const base = await verifyRoutes();
    const data = await request(base + '/phases/' + phase + '/entrypoint', 'GET', undefined, true);
    const set = data === undefined ? undefined : ruleset.parse(data);
    const matches = set?.rules.filter((r) => r.ref === ref) ?? [];
    const rule = matches[0];
    if (
      matches.length > 1 ||
      (rule &&
        (rule.action !== 'block' ||
          rule.expression !== expression ||
          rule.enabled === undefined ||
          set?.rules[0] !== rule))
    )
      throw Error('Release rule identity, scope or priority changed');
    return { base, set, rule };
  }
  async function verifyBlock(profile?: 'v1') {
    const current = await readRule();
    if (!current.rule?.enabled || !current.set) throw Error('Both hosts must remain blocked');
    for (const url of [
      values.WEB_ORIGIN + '/',
      values.API_ORIGIN + (profile === 'v1' ? '/public/v1/bootstrap' : '/public/bootstrap'),
    ]) {
      const response = await call(url, {
        redirect: 'manual',
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      });
      await response.body?.cancel();
      if (response.status !== 403 || !response.headers.get('cf-ray'))
        throw Error('Public denial could not be verified on both hosts');
    }
    return { ...current, rule: current.rule, set: current.set };
  }
  const definition = {
    ref,
    description: 'Radiant Images application release',
    expression,
    action: 'block',
    enabled: true,
  };
  async function block() {
    const { base, set, rule } = await readRule();
    if (!set)
      await request(base, 'POST', {
        name: 'Zone custom rules',
        kind: 'zone',
        phase,
        rules: [definition],
      });
    else if (!rule)
      await request(base + '/' + set.id + '/rules', 'POST', {
        ...definition,
        position: { index: 1 },
      });
    else if (!rule.enabled)
      await request(base + '/' + set.id + '/rules/' + rule.id, 'PATCH', definition);
    await verifyBlock();
  }
  async function open() {
    const { base, set, rule } = await verifyBlock();
    await request(base + '/' + set.id + '/rules/' + rule.id, 'PATCH', {
      ...definition,
      enabled: false,
    });
    const after = await readRule();
    if (after.set?.id !== set.id || after.rule?.id !== rule.id || after.rule.enabled !== false)
      throw Error('Public opening has not been confirmed');
  }
  return {
    verifyRoutes,
    block,
    open,
    async verifyOpen() {
      const { rule } = await readRule();
      if (rule?.enabled !== false) throw Error('Release rule is not verified open');
    },
    async purgeBootstrap(profile?: 'v1') {
      const { base } = await verifyBlock(profile);
      const zone = base.slice(0, -'/rulesets'.length);
      const response = await request(zone + '/purge_cache', 'POST', {
        prefixes: [
          hosts[1] + '/public/bootstrap',
          hosts[1] + '/public/001/bootstrap',
          ...(profile === 'v1' ? [hosts[1] + '/public/v1/bootstrap'] : []),
        ],
      });
      z.object({ id }).parse(response);
      await verifyBlock(profile);
    },
    verifyBlock: async (profile?: 'v1') => {
      await verifyBlock(profile);
    },
  };
}
