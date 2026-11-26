import type { EmailMessage, EmailOutcome } from './email';
import type { ImageValidator } from './imageProvider';
import { validateCloudflareImages } from './cloudflareImages';
export interface Runtime {
  now: () => Date;
  fetch: typeof fetch;
  validateImages?: ImageValidator;
  deliverEmail?: (message: EmailMessage) => Promise<EmailOutcome>;
  proofTime?: () => Promise<Date>;
}
export const productionRuntime: Runtime = {
  now: () => new Date(),
  fetch: (input, init) => fetch(input, init),
  validateImages: validateCloudflareImages,
};
