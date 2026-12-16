import { WorkerEntrypoint } from 'cloudflare:workers';
import { sessionSharingEnabled, type Env } from './env';
import { sha256 } from './services/crypto';
import { sessionGeneration } from './services/sessionShare';
import { ownershipRequest } from './services/releaseOwnership';
import { deliveryProfiles } from './services/verificationDelivery';
import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/);
const profiles = z.strictObject({ releaseId: id, apiVersion: id, openingId: id.optional() });

// Named service binding only. This entry point is not mounted in the public Hono app.
export class ReleaseOperations extends WorkerEntrypoint<Env> {
  async fetch(request: Request): Promise<Response> {
    const respond = (status: number, data: unknown = { error: 'release_control_refused' }) =>
      Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
    const token = /^Bearer ([^\s]+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
    if (!token) return respond(401);
    try {
      const digest = await sha256(token);
      const registry = JSON.parse(this.env.RELEASE_CREDENTIALS ?? '{}');
      const role = registry[digest];
      if (role !== 'release-operator' && role !== 'status-only') return respond(401);
      const route = new URL(request.url).pathname.slice(1);
      const operator = role === 'release-operator';
      if (request.method !== 'GET' && !operator) return respond(403);
      const target = this.env.RELEASE_TARGET;
      if (!target) return respond(503);
      const apiVersion = this.env.RELEASE_VERSION?.id;
      const flag = this.env.SESSION_SHARING_ENABLED;
      const deployed =
        apiVersion && (flag === 'true' || flag === 'false')
          ? ({ apiVersion, sharingMode: sessionSharingEnabled(this.env) ? 'on' : 'off' } as const)
          : undefined;
      if (route === 'v1/release/mode' && request.method === 'GET') {
        return deployed ? respond(200, deployed) : respond(503);
      }
      if (route === 'v1/release/profiles' && request.method === 'POST') {
        const input = profiles.safeParse(await request.json().catch(() => null));
        if (!input.success) return respond(400);
        if (!deployed || this.env.TRIAL_TARGET || input.data.apiVersion !== apiVersion)
          return respond(409);
        const { releaseId, openingId } = input.data;
        const coordinator = this.env.SCHEDULED_OPERATIONS.getByName('recovery');
        const key = 'release/' + target + '/owner';
        const row = await coordinator.readRelease(key);
        if (!row) return respond(409);
        const state = JSON.parse(row.value);
        if (
          state.intent.target !== target ||
          (openingId
            ? state.intent.releaseId !== releaseId ||
              state.phase !== 'resume' ||
              state.opening?.openingId !== openingId ||
              state.opening.state !== 'held'
            : state.phase !== 'finished' && state.intent.releaseId !== releaseId)
        )
          return respond(409);
        const { sender, destination } = await deliveryProfiles(this.env);
        if ((await coordinator.readRelease(key))?.version !== row.version) return respond(409);
        return respond(200, {
          ...input.data,
          ...deployed,
          senderProfileId: sender,
          destinationProfileId: destination,
          ...(deployed.sharingMode === 'on' && {
            deliveryDigest: this.env.VERIFICATION_DELIVERY_DIGEST,
          }),
        });
      }
      if (
        request.method === 'POST' &&
        [
          'v1/release/handoff',
          'v1/release/capture',
          'v1/release/captured',
          'v1/release/predecessor',
          'v1/release/rotation',
          'v1/release/promotion',
        ].includes(route)
      ) {
        if (!deployed) return respond(503);
        const result = await ownershipRequest(
          this.env,
          target,
          deployed,
          route.slice('v1/release/'.length),
          await request.json().catch(() => null),
        );
        return respond(result.status, result.body);
      }
      const read = route === 'v1/schedules/status';
      if (
        read
          ? request.method !== 'GET'
          : request.method !== 'POST' ||
            ![
              'v1/schedules/pause',
              'v1/schedules/resume',
              'v1/schedules/reconcile',
              'v1/release/settings/hold',
              'v1/release/settings/release',
              'v1/release/retire',
              'v1/recovery/capture/begin',
              'v1/recovery/capture/copy',
              'v1/recovery/capture/verify',
              'v1/recovery/capture/finish',
              'v1/recovery/rollback',
              'v1/recovery/reconcile-write',
            ].includes(route)
      )
        return respond(404);
      const body = read ? null : await request.json().catch(() => null);
      const result = await this.env.SCHEDULED_OPERATIONS.getByName('recovery').control(
        target,
        route.slice(3),
        operator,
        body,
        deployed && (route === 'v1/schedules/resume' || route === 'v1/release/retire')
          ? { ...deployed, generation: await sessionGeneration(this.env) }
          : deployed,
      );
      return respond(result.status, result.body);
    } catch {
      return respond(503);
    }
  }
}
