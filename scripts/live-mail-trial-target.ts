import type { TrialApi } from '../apps/api/src';
import { sha256 } from '../apps/api/src/services/crypto';
import type { TrialKey, TrialPort, TargetState, Dispatch, TrialPlan } from './live-mail-trial';
import { TrialReadApprovalRequired } from './live-mail-trial';
import { TrialConfiguration } from './live-mail-trial-configuration';
import { trialStore } from './live-mail-trial-store';
import type { submitTrialContact } from './private-browser/live-trial-contact';

export const trialPrefix = 'live-mail-trials/live-mail-trial/';
export type TargetBindings = {
  RECOVERY: R2Bucket;
  TRIAL_TARGET: string;
  WEB: Pick<Fetcher, 'fetch'>;
  API: Pick<Fetcher, 'fetch'>;
  API_CONTROL: Pick<TrialApi, 'version' | 'profiles' | 'submit' | 'settled' | 'inquirySharingMode'>;
  WEB_ORIGIN: string;
  API_ORIGIN: string;
  TRIAL_PROBE_CLIENT: string;
  TRIAL_OWNER_TOKEN?: string;
};

// Only repeat an individual inspection read that returned no data. Never
// repeat an admission, email, acknowledgement, or a successful drift read.
async function inspectionRead<T>(read: () => Promise<T>) {
  try {
    return await read();
  } catch (error) {
    if (
      !(error instanceof Error) ||
      (!('retryable' in error && error.retryable === true) &&
        !/^(?:Network connection lost\.?|read ECONNRESET)$/.test(error.message))
    )
      throw error;
    return await read();
  }
}

export async function readTrialSharing(env: TargetBindings, key: TrialKey) {
  try {
    return await inspectionRead(() =>
      env.API_CONTROL.inquirySharingMode(key, env.TRIAL_PROBE_CLIENT),
    );
  } catch (error) {
    // The pinned API returns this message across RPC when its owner grant expires
    // or is revoked. A scope change or a different serving version is still drift.
    if (error instanceof Error && error.message.endsWith('Trial authorization is unavailable.'))
      throw new TrialReadApprovalRequired('Renew the read-only approval in trial Admin.');
    throw error;
  }
}

type Contact = (
  target: Parameters<typeof submitTrialContact>[1],
  candidate: string,
  caseId: string,
) => Promise<Dispatch | null>;
export function privateTrialPort(env: TargetBindings, contact: Contact): TrialPort {
  if (env.TRIAL_TARGET !== 'live-mail-trial') throw Error('Invalid trial environment');
  const store = trialStore(env.RECOVERY);
  const gate = new TrialConfiguration(store);
  async function privateRead<T>(key: string) {
    const row = await env.RECOVERY.get(trialPrefix + key);
    if (!row) throw Error('Private trial record unavailable');
    return row.json<T>();
  }
  async function owner(key: TrialKey) {
    const record = await store.read(trialPrefix + 'owner');
    const claim = record && JSON.parse(record.value);
    if (
      key.target !== env.TRIAL_TARGET ||
      !claim ||
      claim.runId !== key.runId ||
      claim.trial !== key.trial ||
      claim.candidateId !== key.candidateId
    )
      throw Error('Different trial owner');
    return claim as {
      phase: string;
      artifacts: TrialPlan['artifacts'];
      cases: Record<string, { startedAt: string }>;
    };
  }
  async function ownerRead<T>(id: string, suffix = '') {
    if (!/^[\w-]+$/.test(id) || !env.TRIAL_OWNER_TOKEN) throw Error('Invalid trial probe');
    const response = await env.API.fetch(env.API_ORIGIN + '/admin/clients/' + id + suffix, {
      headers: { Authorization: 'Bearer ' + env.TRIAL_OWNER_TOKEN },
      redirect: 'manual',
    });
    if (response.status !== 200) throw Error('Trial owner read unavailable');
    return response.json<T>();
  }
  type Share = { sharingEnabled: boolean; verificationAddress: string; shareUrl: string | null };
  async function inspect(key: TrialKey): Promise<TargetState> {
    const [web, apiVersion, share, profiles, hold] = await Promise.all([
      inspectionRead(() =>
        env.WEB.fetch(env.WEB_ORIGIN + '/contact', { method: 'HEAD', redirect: 'manual' }),
      ),
      inspectionRead(() => env.API_CONTROL.version()),
      key.trial === 'T071' && !env.TRIAL_OWNER_TOKEN
        ? readTrialSharing(env, key)
        : ownerRead<Share>(env.TRIAL_PROBE_CLIENT, '/session-share'),
      inspectionRead(() => env.API_CONTROL.profiles()).catch(() => ({
        sender: '',
        destination: '',
      })),
      inspectionRead(() => gate.current(key.runId)),
    ]);
    const webVersion = web.headers.get('X-Trial-Web-Version');
    if (
      web.status !== 200 ||
      !webVersion ||
      !apiVersion ||
      typeof share.sharingEnabled !== 'boolean'
    )
      throw Error('Cannot identify serving candidate');
    const build = await privateRead<Pick<TargetState, 'candidateId' | 'artifacts'>>(
      'versions/' + encodeURIComponent(webVersion) + '/' + encodeURIComponent(apiVersion) + '.json',
    );
    if (build.artifacts.webVersion !== webVersion || build.artifacts.apiVersion !== apiVersion)
      throw Error('Candidate manifest does not match deployed versions');
    return {
      candidateId: build.candidateId,
      artifacts: build.artifacts,
      on: share.sharingEnabled,
      hold,
      ...profiles,
    };
  }
  const journal = (key: TrialKey, id: string) =>
    trialPrefix + 'runs/' + key.runId + '/dispatch/' + id;
  type Attempt = { requestId: string; startedAt: string };
  return {
    inspect,
    async acquireHold(key) {
      await owner(key);
      const held = await gate.current(key.runId);
      if (!held) throw Error('Configuration is not held');
      return held;
    },
    async setMode(key, on) {
      const claim = await owner(key);
      if (on && (key.trial !== 'T073' || claim.phase !== 'preparing'))
        throw Error('Invalid mode transition');
      await gate.setMode(key.runId, on);
    },
    async releaseHold(key) {
      await owner(key);
      // The gateway releases the shared configuration record after verified handoff.
    },
    async dispatch(key, item, admittedAt, fence) {
      const path = journal(key, item.id);
      async function verify() {
        const claim = await owner(key);
        const state = await inspect(key);
        if (
          claim.phase !== 'active' ||
          claim.cases[item.id]?.startedAt !== admittedAt ||
          state.candidateId !== key.candidateId ||
          state.on !== (key.trial === 'T073') ||
          state.artifacts.webVersion !== claim.artifacts.webVersion ||
          state.artifacts.apiVersion !== claim.artifacts.apiVersion ||
          state.hold !== fence.hold ||
          state.sender !== fence.sender ||
          (key.trial === 'T071' &&
            (state.destination !== fence.destination || state.destination !== item.mailbox))
        )
          throw Error('Trial dispatch fence changed');
        return state;
      }
      const state = await verify();
      let attempt: Attempt | undefined;
      async function submit(request: Request, browserStartedAt?: string) {
        await verify();
        const reserved = {
          requestId: crypto.randomUUID(),
          startedAt: new Date().toISOString(),
          ...(browserStartedAt && { browserStartedAt }),
        };
        if (!(await store.write(path, null, JSON.stringify(reserved))))
          throw Error('Attempt already closed or forwarded');
        attempt = reserved;
        return env.API_CONTROL.submit(request, state.artifacts.apiVersion, reserved.requestId);
      }
      let observation: Dispatch | null;
      if (key.trial === 'T071') {
        observation = await contact(
          {
            web: env.WEB_ORIGIN,
            api: env.API_ORIGIN,
            webVersion: state.artifacts.webVersion,
            readWeb: (r) => env.WEB.fetch(r),
            readApi: (r) => env.API.fetch(r),
            submit,
          },
          state.candidateId,
          item.id,
        );
      } else {
        if (!item.summary) throw Error('Missing synthetic client');
        const [client, share] = await Promise.all([
          ownerRead<{ firstName: string }>(item.summary),
          ownerRead<Share>(item.summary, '/session-share'),
        ]);
        if (
          client.firstName !== item.id ||
          !share.sharingEnabled ||
          !share.shareUrl ||
          (await sha256(share.verificationAddress.trim().toLowerCase())) !== item.mailbox
        )
          throw Error('Verification recipient does not match the registered case');
        const link = new URL(share.shareUrl);
        if (link.origin !== env.WEB_ORIGIN || !/^\/s\/[a-f0-9]{64}$/.test(link.pathname))
          throw Error('Invalid synthetic session');
        const response = await submit(
          new Request(env.API_ORIGIN + '/client-session/request-code', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Origin: env.WEB_ORIGIN },
            body: JSON.stringify({ token: link.pathname.slice(3) }),
          }),
        );
        if (response.status !== 202 || response.headers.get('X-Request-Id') !== attempt?.requestId)
          throw Error('Verification dispatch unconfirmed');
        observation = {
          caseId: item.id,
          candidateId: state.candidateId,
          source: 'code-request',
          ...attempt!,
        };
      }
      // The tester browser acknowledges the actual response in a separate request.
      if (key.trial === 'T071' && observation === null && attempt) return null;
      if (!attempt || !observation || observation.requestId !== attempt.requestId)
        throw Error('Browser and API observations disagree');
      if (!(await store.write(path + '/observed', null, JSON.stringify(observation))))
        throw Error('Conflicting dispatch observation');
      return observation;
    },
    async reconcile(key, item) {
      await owner(key);
      const path = journal(key, item.id);
      // Winning this reservation prevents any delayed browser click from reaching the API.
      if (await store.write(path, null, 'null')) return null;
      const row = await store.read(path);
      if (!row) throw Error('Missing dispatch reservation');
      const attempt: Attempt | null = JSON.parse(row.value);
      if (!attempt) return null;
      const observed = await store.read(path + '/observed');
      if (observed) return JSON.parse(observed.value) as Dispatch;
      const status = await env.API_CONTROL.settled(attempt.requestId);
      if (status === null) throw Error('Dispatch still requires reconciliation');
      if (key.trial === 'T073' && status === 202)
        return {
          caseId: item.id,
          candidateId: key.candidateId,
          source: 'code-request',
          ...attempt,
        };
      return null;
    },
  };
}
