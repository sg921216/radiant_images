import { z } from '../validation';
import { emailSchema, idSchema, isoTimeSchema, shootTypeSchema } from './common';
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' || value === undefined ? null : value), schema.nullable());
export const legacyClientInputSchema = z.strictObject({
  firstName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\r\n\0]+$/),
  lastName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[^\r\n\0]+$/),
  email: emailSchema,
  phone: optional(
    z
      .string()
      .trim()
      .min(7)
      .max(20)
      .regex(/^[+\d ().-]+$/),
  ),
  shootType: shootTypeSchema,
  sessionDate: optional(z.iso.date()),
  notes: z.string().trim().max(4000).default(''),
});
export const legacyClientSchema = legacyClientInputSchema.extend({
  id: idSchema,
  createdAt: isoTimeSchema,
});
export type LegacyClient = z.infer<typeof legacyClientSchema>;
export const clientInputSchema = legacyClientInputSchema
  .omit({ shootType: true })
  .extend({ sessionTypeId: idSchema });
export const sharingRevisionSchema = z.string().regex(/^[0-9a-f]{32}$/);
export const clientUpdateSchema = clientInputSchema.extend({
  expectedRevision: sharingRevisionSchema,
});
export const clientSchema = clientInputSchema.extend({
  id: idSchema,
  createdAt: isoTimeSchema,
  sessionTypeName: z.string().min(1).max(40),
});
export type ClientInput = z.infer<typeof clientInputSchema>;
export type Client = z.infer<typeof clientSchema>;
