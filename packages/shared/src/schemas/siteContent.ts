import { z } from '../validation';
import { idSchema } from './common';

// Check the raw authority before URL parsing normalizes empty userinfo or a missing host.
const socialProfileUrl = z
  .string()
  .regex(
    /^https:\/\/(?![^/?#]*@)[^:/?#\\\s][^\\\s]*$/,
    'Use an HTTPS profile URL without credentials.',
  )
  .pipe(z.url());

export const socialProfileSchema = z.strictObject({
  id: idSchema,
  label: z.string().min(1).max(40).regex(/\S/),
  url: socialProfileUrl,
});
