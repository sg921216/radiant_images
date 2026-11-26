import { z } from '../validation';
import { emailSchema } from './common';
import { sharingRevisionSchema as expectedRevision } from './client';

const message = z.string().max(2000);
const token = z.string().regex(/^[0-9a-f]{64}$/);
const rememberedAccess = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const instant = z.iso.datetime({ precision: 3 });
const count = z.number().int().nonnegative();

export const sessionShareInputSchema = z.discriminatedUnion('shared', [
  z.strictObject({
    shared: z.literal(true),
    addressConfirmed: z.literal(true),
    confirmedAddress: emailSchema,
    reviewedOtherClientCount: count,
    expectedRevision,
  }),
  z.strictObject({ shared: z.literal(false), expectedRevision }),
]);
export const sessionDetailsInputSchema = z.strictObject({
  message,
  recipientEmail: emailSchema.nullable(),
  expectedRevision,
});
export const ownerSessionShareSchema = z
  .strictObject({
    message,
    verificationAddress: z.string().regex(/^\S+$/).pipe(emailSchema),
    usesSeparateAddress: z.boolean(),
    otherClientCount: count,
    sharingEnabled: z.boolean(),
    linkState: z.enum(['private', 'shared', 'replacement_required']),
    shareUrl: z
      .url()
      .regex(/^https?:\/\/[^/?#@\\\s]+\/s\/[0-9a-f]{64}$/)
      .refine((value) => URL.parse(value)?.href === value)
      .nullable(),
    sharingRevision: expectedRevision,
  })
  .refine((v) => (v.shareUrl !== null) === (v.sharingEnabled && v.linkState === 'shared'));
export const detailsSavedSchema = z.strictObject({
  share: ownerSessionShareSchema,
  linkClosed: z.boolean(),
});
export const sharingConflictSchema = z.strictObject({
  error: z.strictObject({
    code: z.literal('session_share_changed'),
    message: z.string().min(1),
  }),
});
export const codeRequestInputSchema = z.strictObject({ token });
export const sessionViewInputSchema = codeRequestInputSchema.extend({
  rememberedAccess: rememberedAccess.optional(),
});
export const forgetBrowserInputSchema = codeRequestInputSchema.extend({ rememberedAccess });
export const codeVerificationInputSchema = codeRequestInputSchema.extend({
  code: z.string().regex(/^[A-HJ-NP-Z2-9]{4}-?[A-HJ-NP-Z2-9]{4}$/i),
});
export const clientSummarySchema = z.strictObject({
  firstName: z.string().min(1).max(80),
  sessionType: z.string().min(1).max(40),
  sessionDate: z.iso.date().nullable(),
  message,
});
const verified = z.strictObject({
  status: z.literal('verified'),
  summary: clientSummarySchema,
  serverNow: instant,
  expiresAt: instant,
});
export const sessionViewSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('verification_required') }),
  verified.refine((v) => v.expiresAt > v.serverNow),
]);
export const codeRequestedSchema = z.strictObject({ status: z.literal('code_requested') });
export const verificationResultSchema = verified
  .extend({ rememberedAccess })
  .refine((v) => Date.parse(v.expiresAt) - Date.parse(v.serverNow) === 30 * 86400000);
export type OwnerSessionShare = z.infer<typeof ownerSessionShareSchema>;
export type SessionDetailsInput = z.infer<typeof sessionDetailsInputSchema>;
export type SessionShareInput = z.infer<typeof sessionShareInputSchema>;
export type ClientSummary = z.infer<typeof clientSummarySchema>;
