import { z } from 'zod';

export const createAddressSchema = z.object({
  recipient_name: z.string().trim().min(1).max(180),
  recipient_mobile: z.string().trim().min(7).max(30),
  address_line: z.string().trim().min(3).max(500),
  barangay: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().min(1).max(120).default('Dapitan City'),
  province: z.string().trim().min(1).max(120).default('Zamboanga del Norte'),
  landmark: z.string().trim().max(500).optional().nullable(),
  delivery_instructions: z.string().trim().max(500).optional().nullable(),
});

export const updateAddressSchema = createAddressSchema.partial();

export type CreateAddressInput = z.infer<typeof createAddressSchema>;
export type UpdateAddressInput = z.infer<typeof updateAddressSchema>;
