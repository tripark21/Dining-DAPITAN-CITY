import { z } from 'zod';

export const registerSchema = z
  .object({
    role: z.enum(['CUSTOMER', 'RESTAURANT_OWNER']).default('CUSTOMER'),
    email: z.string().trim().email().max(255).optional().nullable(),
    mobile_number: z.string().trim().min(7).max(30).optional().nullable(),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    first_name: z.string().trim().min(1).max(100),
    last_name: z.string().trim().min(1).max(100),
    birth_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'birth_date must be YYYY-MM-DD')
      .optional()
      .nullable(),
    address_line: z.string().trim().max(500).optional().nullable(),
    barangay: z.string().trim().max(120).optional().nullable(),
    city: z.string().trim().max(120).optional().nullable(),
    province: z.string().trim().max(120).optional().nullable(),
  })
  .refine((data) => Boolean(data.email || data.mobile_number), {
    message: 'Either email or mobile_number is required.',
    path: ['email'],
  });

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).optional(),
    email: z.string().trim().email().optional(),
    mobile_number: z.string().trim().min(1).optional(),
    password: z.string().min(1),
  })
  .refine((data) => Boolean(data.identifier || data.email || data.mobile_number), {
    message: 'Provide identifier, email, or mobile_number.',
    path: ['identifier'],
  });

export const refreshSchema = z.object({
  refresh_token: z.string().min(1),
});

export const updateMeSchema = z.object({
  email: z.string().trim().email().max(255).optional().nullable(),
  mobile_number: z.string().trim().min(7).max(30).optional().nullable(),
  first_name: z.string().trim().min(1).max(100).optional(),
  last_name: z.string().trim().min(1).max(100).optional(),
  birth_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'birth_date must be YYYY-MM-DD')
    .optional()
    .nullable(),
  address_line: z.string().trim().max(500).optional().nullable(),
  barangay: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  province: z.string().trim().max(120).optional().nullable(),
});

export const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8).max(128),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
