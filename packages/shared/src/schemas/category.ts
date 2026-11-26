import { SHOOT_TYPES } from '../constants';
import { z } from '../validation';
import { idSchema, shootTypeSchema } from './common';

export const nullableCategoryIdSchema = idSchema.nullable();
const name = z
  .string()
  .min(1)
  .max(40)
  .refine((value) => value === value.trim(), 'Trim the category name.')
  .refine(
    (value) => value.toLowerCase() !== 'general',
    'General is reserved for unassigned photographs.',
  );
export const categoryInputSchema = z.strictObject({
  id: idSchema,
  name: z.string().trim().pipe(name),
  sortOrder: z.number().int().nonnegative(),
  showInPortfolio: z.boolean(),
  offerForInquiries: z.boolean(),
});
export const categorySchema = categoryInputSchema
  .extend({ name, serviceKey: shootTypeSchema.nullable() })
  .refine(
    (row) => row.serviceKey === null || (row.showInPortfolio && row.offerForInquiries),
    'Keep the three studio services available for photographs and inquiries.',
  );
export type Category = z.infer<typeof categorySchema>;

function distinctCategories(rows: z.output<typeof categoryInputSchema>[], ctx: z.RefinementCtx) {
  for (const field of ['id', 'name', 'sortOrder'] as const) {
    const used = new Set<string | number>();
    rows.forEach((row, i) => {
      const value = field === 'name' ? row.name.toLowerCase() : row[field];
      if (used.has(value))
        ctx.addIssue({
          code: 'custom',
          path: [i, field],
          message: {
            id: 'Each category needs a distinct ID.',
            name: 'Use a different category name.',
            sortOrder: 'Use a different position.',
          }[field],
        });
      used.add(value);
    });
  }
}
export const categoryListInputSchema = z
  .array(categoryInputSchema)
  .min(3)
  .max(20)
  .superRefine(distinctCategories);
export const categoryListSchema = z
  .array(categorySchema)
  .min(3)
  .max(20)
  .superRefine(distinctCategories)
  .refine(
    (rows) => SHOOT_TYPES.every((key) => rows.filter((row) => row.serviceKey === key).length === 1),
    'Include each studio service exactly once.',
  );
export const publicCategoryListSchema = categoryListSchema.refine(
  (rows) => rows.every((row) => row.showInPortfolio || row.offerForInquiries),
  'Only publish categories offered for photographs or inquiries.',
);
