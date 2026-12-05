import { z } from 'zod';

export const createPaymentMethodSchema = z.object({
  provider_name: z.string().trim().min(2).max(100),
  account_name: z.string().trim().max(180).optional().nullable(),
  account_number_masked: z.string().trim().max(80).optional().nullable(),
  payment_instructions: z.string().trim().max(1000).optional().nullable(),
  is_active: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .default(true),
});

export const updatePaymentMethodSchema = createPaymentMethodSchema.partial();

export type CreatePaymentMethodInput = z.infer<typeof createPaymentMethodSchema>;
export type UpdatePaymentMethodInput = z.infer<typeof updatePaymentMethodSchema>;
