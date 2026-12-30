import { createApp } from '../../apps/api/src';
import { withWriteAdmission } from '../../apps/api/src/services/writeAdmission';
export { ReleaseOperations } from '../../apps/api/src/releaseOperations';
import type { Env } from '../../apps/api/src/env';
import { productionRuntime, type Runtime } from '../../apps/api/src/services/runtime';
import type { EmailOutcome } from '../../apps/api/src/services/email';
import { participantOrigins, scopeKey, type Scope } from './rehearsal-state';
import { rehearsalWriteDatabase } from './write-barrier';
export { JpegValidator, GalleryMutations, BulkReads } from '../../apps/api/src';

import { ScheduledOperations as BaseScheduledOperations } from '../../apps/api/src/services/scheduledOperations';
import { scheduled, runScheduled, type StepJournal } from '../../apps/api/src/scheduled';
export class ScheduledOperations extends BaseScheduledOperations {
  protected override async execute(cron: string, step: StepJournal, runId: string) {
    await runScheduled(cron, this.env, rehearsalRuntime(this.env as Bindings), step, runId);
  }
}
type Bindings = Env & {
  REHEARSAL_TARGET: string;
  REHEARSAL_RUN: string;
  REHEARSAL_MAILBOX: Fetcher;
  REHEARSAL_TURNSTILE?: string;
};
function rehearsalRuntime(bindings: Bindings): Runtime {
  const scope: Scope = { target: bindings.REHEARSAL_TARGET, run: bindings.REHEARSAL_RUN };
  scopeKey(scope);
  if (typeof bindings.REHEARSAL_MAILBOX?.fetch !== 'function')
    throw new Error('Missing rehearsal mailbox.');
  const simulated = bindings.REHEARSAL_TURNSTILE === 'simulated';
  if (
    bindings.REHEARSAL_TURNSTILE !== undefined &&
    (!simulated ||
      bindings.TRIAL_TARGET !== undefined ||
      bindings.RELEASE_TARGET !== undefined ||
      !participantOrigins(
        scope.target,
        bindings.WEB_ORIGIN,
        bindings.API_ORIGIN,
        bindings.SESSION_SHARING_ENABLED === 'true',
      ))
  )
    throw new Error('Invalid verification fixture.');
  function call(path: string, body?: unknown) {
    return bindings.REHEARSAL_MAILBOX.fetch('https://fixture.invalid/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Rehearsal-Run': scope.run,
        'X-Rehearsal-Target': scope.target,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  return {
    ...productionRuntime,
    // Only this private Worker supplies the test provider. The API still checks
    // success, the exact hostname and the inquiry action before any delivery.
    fetch(input, init) {
      if (!simulated || input !== 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
        return productionRuntime.fetch(input, init);
      const accepted =
        init?.method === 'POST' &&
        init.body instanceof URLSearchParams &&
        init.body.get('response') === 'XXXX.DUMMY.TOKEN.XXXX';
      return Promise.resolve(
        Response.json(
          accepted
            ? { success: true, hostname: new URL(bindings.WEB_ORIGIN).hostname, action: 'inquiry' }
            : { success: false },
        ),
      );
    },
    async proofTime() {
      const response = await call('clock');
      if (!response.ok) throw new Error('Missing rehearsal clock.');
      const value = await response.json<{ at: string }>();
      const at = new Date(value.at);
      if (!Number.isFinite(at.getTime()) || at.toISOString() !== value.at)
        throw new Error('Invalid rehearsal clock.');
      return at;
    },
    async deliverEmail(mail) {
      try {
        const response = await call('deliver', mail);
        if (!response.ok) return { kind: response.status === 403 ? 'not_sent' : 'unknown' };
        const result = await response.json<EmailOutcome>();
        if (result.kind === 'accepted' && typeof result.providerId === 'string') return result;
        return { kind: result.kind === 'not_sent' ? 'not_sent' : 'unknown' };
      } catch {
        return { kind: 'unknown' };
      }
    },
  };
}
export default {
  scheduled,
  async fetch(request: Request, env: Bindings) {
    let runtime: Runtime;
    try {
      runtime = rehearsalRuntime(env);
    } catch {
      return new Response(null, { status: 503 });
    }
    const DB = rehearsalWriteDatabase(request, env.DB, (operationId) =>
      env.REHEARSAL_MAILBOX.fetch('https://fixture.invalid/write-barrier/arrive', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Rehearsal-Run': env.REHEARSAL_RUN,
          'X-Rehearsal-Target': env.REHEARSAL_TARGET,
        },
        body: JSON.stringify({ operationId }),
      }),
    );
    return withWriteAdmission(request, { ...env, DB }, (admitted) =>
      createApp(runtime, true).fetch(request, admitted),
    );
  },
};
