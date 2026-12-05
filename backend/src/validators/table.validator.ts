import { z } from 'zod';

export const listTablesQuery = z.object({
  starts_at: z.string().datetime({ offset: true }).optional(),
  ends_at: z.string().datetime({ offset: true }).optional(),
  guest_count: z.coerce.number().int().positive().optional(),
  include_inactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const createTableSchema = z.object({
  table_code: z.string().trim().min(1).max(50),
  description: z.string().trim().max(500).optional().nullable(),
  capacity: z.number().int().positive(),
  table_type: z.string().trim().max(80).optional().nullable(),
});

export const updateTableSchema = createTableSchema.partial().extend({
  is_active: z.boolean().optional(),
});

export const uploadTableImageSchema = z.object({
  caption: z.string().trim().max(255).optional().nullable(),
  display_order: z.coerce.number().int().min(0).default(0),
});

export type ListTablesQuery = z.infer<typeof listTablesQuery>;
export type CreateTableInput = z.infer<typeof createTableSchema>;
export type UpdateTableInput = z.infer<typeof updateTableSchema>;
export type UploadTableImageInput = z.infer<typeof uploadTableImageSchema>;
