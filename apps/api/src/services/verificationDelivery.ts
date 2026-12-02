import type { Env } from '../env';
import { sha256 } from './crypto';
export const senderProfileId = (primaryAddress: string, senderAddress: string) =>
  sha256(JSON.stringify([primaryAddress.toLowerCase(), senderAddress.toLowerCase()]));

export async function hasVerificationDeliveryEvidence(
  env: Env,
  primaryAddress: string | undefined,
  senderAddress: string,
): Promise<boolean> {
  const digest = env.VERIFICATION_DELIVERY_DIGEST;
  if (!digest || !/^[0-9a-f]{64}$/.test(digest) || !primaryAddress) return false;
  const profile = await senderProfileId(primaryAddress, senderAddress);
  try {
    const record = await env.RECOVERY.get(`verification-delivery/${digest}/${profile}.json`);
    if (!record) return false;
    const evidence = await record.json<{
      status: string;
      deliveryDigest: string;
      senderProfileId: string;
      started: number;
      summaryCount: number;
      receivedWithinFiveMinutes: number;
    }>();
    return (
      evidence.status === 'passed' &&
      evidence.deliveryDigest === digest &&
      evidence.senderProfileId === profile &&
      Number.isSafeInteger(evidence.started) &&
      evidence.started >= 10 &&
      evidence.summaryCount === evidence.started &&
      evidence.receivedWithinFiveMinutes === evidence.started
    );
  } catch {
    return false;
  }
}
