export interface Env extends ApiBindings {
  RELEASE_CREDENTIALS?: string;
  RELEASE_TARGET?: string;
  RELEASE_VERSION?: WorkerVersionMetadata;
  RELEASE_START_CLOSED?: string;
  releaseOperationId?: string;
  recordEffect?: import('./services/scheduledEffects').RecordEffect;
  TRIAL_TARGET?: string;
  TRIAL_PROBE_CLIENT?: string;
  TRIAL_LIVE_SENDING?: string;
  TRIAL_VERSION?: WorkerVersionMetadata;
  trialDispatchId?: string;
  trialIssuanceId?: string;
  SESSION_SHARING_ENABLED?: string;
  VERIFICATION_DELIVERY_DIGEST?: string;
}
export interface Variables {
  requestId: string;
  owner: { id: string; email: string; expiresAt: string };
}
export type AppEnv = { Bindings: Env; Variables: Variables };
export function sessionSharingEnabled(env: Env) {
  return env.SESSION_SHARING_ENABLED === 'true';
}
