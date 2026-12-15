import type { ReleaseStore } from './release-owner';

// Settings reads the JSON object directly. The conditional trial owner store
// wraps its payload in a generation envelope, so keep its keys separate.
export type VerificationStore = ReleaseStore & { bucket: string };
export function verificationStore(storage: R2Bucket, bucket: string): VerificationStore {
  const check = (key: string) => {
    if (!/^verification-delivery\/[a-f0-9]{64}\/[a-f0-9]{64}\.json$/.test(key))
      throw Error('Invalid verification delivery key');
  };
  return {
    bucket,
    async read(key) {
      check(key);
      const object = await storage.get(key);
      return object ? { version: object.httpEtag, value: await object.text() } : null;
    },
    async write(key, previous, value) {
      check(key);
      const onlyIf = new Headers(
        previous === null ? { 'If-None-Match': '*' } : { 'If-Match': previous },
      );
      return (
        (await storage.put(key, value, {
          onlyIf,
          httpMetadata: { contentType: 'application/json' },
        })) !== null
      );
    },
  };
}
