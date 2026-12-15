import type { Env } from '../apps/api/src/env';
import { sessionGeneration } from '../apps/api/src/services/sessionShare';
import { ReleaseOwner, type ReleaseIntent, type ReleaseStore } from '../scripts/release-owner';
import { probeSharing } from '../scripts/release-probe';
import { defaultDescriptions } from '../packages/shared/src/schemas/siteContent';

// Loopback only. Simulate deployment, ingress and trial identities while the
// release record, write admission, owner session and original grants stay live.
export async function transitionSharing(
  env: Env,
  operation: 'promote' | 'activate-sharing',
  clientId: string,
  fixture: {
    enabled: boolean;
    deploy: (enabled: boolean) => Promise<void>;
    send: Parameters<typeof probeSharing>[0]['send'];
    attempts: () => number;
  },
) {
  if (env.RELEASE_TARGET !== 'local') return new Response(null, { status: 403 });
  const stub = env.SCHEDULED_OPERATIONS.getByName('recovery');
  const store: ReleaseStore = {
    read: (key) => stub.readRelease(key),
    write: (key, version, value) => stub.writeRelease(key, version, value),
  };
  const target = 'local';
  const key = 'release/local/owner';
  const signingGeneration = await sessionGeneration(env);
  const initial = {
    api: 'a'.repeat(64),
    web: 'b'.repeat(64),
    assets: 'c'.repeat(64),
    apiVersion: 'initial-api',
    webVersion: 'local-web',
    sharingMode: 'on' as const,
  };
  const prior = await store.read(key);
  const startingPair: ReleaseIntent['intended'] = prior
    ? JSON.parse(prior.value).intent.intended
    : initial;
  if ((startingPair.sharingMode === 'on') !== fixture.enabled)
    return new Response(null, { status: 409 });
  const enabled = operation === 'activate-sharing';
  const releaseId = crypto.randomUUID();
  const starting = { apiVersion: startingPair.apiVersion, webVersion: startingPair.webVersion };
  const plan: ReleaseIntent = {
    target,
    releaseId,
    operation,
    schema: '0004',
    signingGeneration,
    starting,
    intended: {
      ...startingPair,
      apiVersion: crypto.randomUUID(),
      sharingMode: enabled ? 'on' : 'off',
    },
  };
  if (!prior) {
    const at = new Date().toISOString();
    const record = {
      intent: { ...plan, releaseId: 'initial', operation: 'promote', intended: initial },
      phase: 'finished',
      pending: null,
      openedAt: at,
      signing: { approved: signingGeneration, retired: [] },
      finished: { at, result: { api: true, web: true, ...starting } },
    };
    if (!(await store.write(key, null, JSON.stringify(record))))
      return new Response(null, { status: 409 });
  }
  const owner = new ReleaseOwner(
    {
      read: async () => ({
        version: 'local',
        value: JSON.stringify({ coordinator: true, target, releaseId: 'initial' }),
      }),
      write: async () => false,
    },
    store,
    plan,
    async () => ({
      defaults: defaultDescriptions,
      overrides: JSON.parse(
        String(
          await env.DB.withSession('first-primary')
            .prepare('SELECT description_overrides FROM site_content WHERE id=1')
            .first('description_overrides'),
        ),
      ),
    }),
  );
  try {
    await owner.claim(false);
  } catch {
    return new Response(null, { status: 409 });
  }
  const pair = plan.intended;
  const mode = () => ({
    apiVersion: pair.apiVersion,
    sharingMode: fixture.enabled ? ('on' as const) : ('off' as const),
  });
  const control = async (route: string, body?: object) => {
    const reply = await stub.control(target, route, true, body, {
      ...(route.startsWith('recovery/capture/') ? startingPair : mode()),
      generation: signingGeneration,
    });
    if (reply.status !== 200) throw Error('Transition refused at ' + route);
    return reply.body;
  };
  let blocked = false;
  await owner.perform('block', async () => {
    blocked = true;
  });
  const { pauseId } = (await control('schedules/pause', { releaseId })) as { pauseId: string };
  const closure = { releaseId, pauseId };
  await owner.perform(
    'capture',
    async () => {
      await control('recovery/capture/begin', closure);
      const { backup } = (await control('recovery/capture/copy', closure)) as { backup: string };
      await control('recovery/capture/verify', {
        ...closure,
        backup,
        bookmark: crypto.randomUUID(),
      });
      await control('recovery/capture/finish', closure);
    },
    closure,
  );
  await owner.perform('deploy-api', () => fixture.deploy(enabled));
  await owner.resumeDeployment(
    pauseId,
    async (route, body) =>
      Response.json(route === 'release/mode' ? mode() : await control(route, body)),
    async () => ({
      ...startingPair,
      ...mode(),
      target,
      releaseId,
      signingGeneration,
      apiBlocked: blocked,
      webBlocked: blocked,
    }),
  );
  const proof = await probeSharing({
    mode: pair.sharingMode,
    clientId,
    webOrigin: env.WEB_ORIGIN,
    send: fixture.send,
    measure: async () => {
      const lastSeen = await env.DB.prepare(
        'SELECT max(last_seen_at) AS seen FROM sessions',
      ).first<string>('seen');
      const issued = await env.DB.prepare(
        'SELECT count(*) AS n FROM client_session_codes',
      ).first<number>('n');
      return { lastSeen, issued, sent: fixture.attempts() };
    },
  });
  const attempt = await owner.beginOpening();
  await control('release/settings/hold', attempt);
  const observed = { ...pair, releaseId, apiBlocked: blocked, webBlocked: blocked };
  await owner.perform(
    'open',
    async () => {
      blocked = false;
    },
    {
      ...attempt,
      probe: {
        ...observed,
        ...proof,
        signingGeneration,
        target,
        pauseId,
        checkedAt: new Date().toISOString(),
      },
      delivery: {
        ...observed,
        inquiryRunId: 'local-inquiry',
        senderProfileId: 'd'.repeat(64),
        destinationProfileId: 'e'.repeat(64),
        ...(enabled && { verificationRunId: 'local-verification', deliveryDigest: 'a'.repeat(64) }),
      },
    },
  );
  const checks = {
    api: !blocked,
    web: !blocked,
    apiVersion: pair.apiVersion,
    webVersion: pair.webVersion,
  };
  await owner.confirmOpening(attempt.openingId, checks);
  await control('release/settings/release', attempt);
  await owner.finish(checks);
  return Response.json(proof);
}
