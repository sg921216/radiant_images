import { z } from '../validation';
import { idSchema } from './common';

export const testimonialSchema = z.strictObject({
  id: idSchema,
  quote: z.string().min(1).max(600).regex(/\S/),
  attribution: z.string().min(1).max(80).regex(/\S/),
  sortOrder: z.number().int().nonnegative(),
});

export const testimonialInputSchema = testimonialSchema.extend({
  permissionConfirmed: z.boolean().optional(),
});
export type TestimonialInput = z.infer<typeof testimonialInputSchema>;
function distinctTestimonials(rows: TestimonialInput[], ctx: z.RefinementCtx) {
  for (const field of ['id', 'sortOrder'] as const) {
    const used = new Set<number | string>();
    rows.forEach((row, i) => {
      if (used.has(row[field]))
        ctx.addIssue({
          code: 'custom',
          path: [i, field],
          message: 'Each testimonial needs a distinct ' + (field === 'id' ? 'ID.' : 'position.'),
        });
      used.add(row[field]);
    });
  }
}
export const testimonialListInputSchema = z
  .array(testimonialInputSchema)
  .max(12)
  .superRefine(distinctTestimonials);
export const testimonialListSchema = z
  .array(testimonialSchema)
  .max(12)
  .superRefine(distinctTestimonials);
