import { z } from '../validation';
import type { PublicConfig } from './content';
import { emailSchema, shootTypeSchema, idSchema } from './common';
import type { Category } from './category';
const blank = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(blank, schema.optional());
export function inquiryDateBounds(timezone: string, now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const part = (name: string) => Number(parts.find((p) => p.type === name)?.value);
  const year = part('year'),
    month = part('month'),
    day = part('day');
  const end = new Date(Date.UTC(year, month - 1 + 18, 1));
  end.setUTCDate(
    Math.min(day, new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate()),
  );
  return {
    min: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    max: end.toISOString().slice(0, 10),
  };
}
function inquiryFields(config: PublicConfig, now: Date) {
  const bounds = inquiryDateBounds(config.timezone, now);
  return {
    firstName: z.string().trim().min(1, 'Enter your first name.').max(80),
    lastName: z.string().trim().min(1, 'Enter your last name.').max(80),
    email: emailSchema,
    contactMethod: z.enum(['email', 'call', 'text']),
    phone: optional(
      z
        .string()
        .trim()
        .min(7)
        .max(20)
        .regex(/^[+\d ().-]+$/, 'Enter a valid phone number.'),
    ),
    postalCode: optional(z.string().trim().min(3).max(12)),
    preferredDay: optional(
      z.iso
        .date()
        .refine(
          (day) => day >= bounds.min && day <= bounds.max,
          `Choose a date from ${bounds.min} through ${bounds.max}.`,
        ),
    ),
    specialRequests: optional(z.string().trim().max(2000)),
    message: optional(z.string().trim().max(2000)),
    sessionLengthHours: optional(z.number().int().min(1).max(4)),
    numberOfPeople: optional(z.number().int().min(1).max(12)),
    shootLocation: optional(
      z
        .string()
        .refine((value) => config.shootLocations.includes(value), 'Choose a current location.'),
    ),
    referralSource: optional(
      z
        .string()
        .refine(
          (value) => config.referralSources.includes(value),
          'Choose a current referral source.',
        ),
    ),
    turnstileToken: z.string().min(1, 'Complete the verification.').max(2048),
  };
}
function checkContact(
  value: { contactMethod: string; phone?: string | undefined },
  ctx: z.RefinementCtx,
) {
  if (value.contactMethod !== 'email' && !value.phone)
    ctx.addIssue({
      code: 'custom',
      path: ['phone'],
      message: 'Enter a phone number for calls or texts.',
    });
}
function omitBlank<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field !== undefined)) as T;
}
export const inquirySchema = (config: PublicConfig, now: Date) =>
  z
    .strictObject({ ...inquiryFields(config, now), shootType: shootTypeSchema })
    .superRefine(checkContact)
    .transform(omitBlank);
export function inquiryApplicability(
  serviceKey: string | null | undefined,
  participating: boolean,
) {
  return {
    due: serviceKey === 'maternity' || serviceKey === 'newborn',
    children: serviceKey === 'family' || participating,
  };
}
export const v1InquirySchema = (
  config: PublicConfig,
  now: Date,
  categories: readonly (Pick<Category, 'id' | 'offerForInquiries'> & {
    serviceKey?: string | null;
  })[],
) => {
  const { max } = inquiryDateBounds(config.timezone, now);
  const text = optional(z.string().trim().max(2000));
  const normalized = z
    .strictObject({
      ...inquiryFields(config, now),
      dueDate: optional(
        z.iso.date().refine((day) => day <= max, 'Choose a due date on or before ' + max + '.'),
      ),
      preferredTimeframe: text,
      childrenParticipating: z.boolean().optional(),
      childrenDetails: text,
      sessionTypeId: idSchema.refine(
        (id) => categories.some((category) => category.id === id && category.offerForInquiries),
        'Choose a currently offered session type.',
      ),
    })
    .superRefine(checkContact)
    .transform(omitBlank);
  return z.preprocess((input) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return input;
    const fields = { ...input } as Record<string, unknown>;
    const type = categories.find((c) => c.id === fields.sessionTypeId && c.offerForInquiries);
    const visible = inquiryApplicability(type?.serviceKey, fields.childrenParticipating === true);
    if (!visible.due) delete fields.dueDate;
    if (!visible.children) delete fields.childrenDetails;
    return fields;
  }, normalized);
};
export type Inquiry = z.output<ReturnType<typeof inquirySchema>>;
