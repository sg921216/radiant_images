import type { TrialStore } from './live-mail-trial';

// Include a generation even for the idle value. An old ETag cannot reacquire a target
// that completed another run and subsequently returned to idle.
export function trialStore(bucket: R2Bucket): TrialStore {
  return {
    async read(key) {
      const object = await bucket.get(key);
      if (!object) return null;
      const row = await object.json<{ value: string }>();
      return { version: object.httpEtag, value: row.value };
    },
    async write(key, previous, value) {
      const onlyIf = new Headers(
        previous === null ? { 'If-None-Match': '*' } : { 'If-Match': previous },
      );
      const object = await bucket.put(
        key,
        JSON.stringify({ generation: crypto.randomUUID(), value }),
        { onlyIf },
      );
      return object !== null;
    },
  };
}
