import { z } from 'zod';

export const createCategorySchema = z.object({
  category_name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  display_order: z.number().int().min(0).default(0),
});

export const updateCategorySchema = createCategorySchema.partial().extend({
  is_active: z.boolean().optional(),
});

export const listItemsQuery = z.object({
  category_id: z.string().uuid().optional(),
  available_only: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  include_inactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  q: z.string().trim().max(120).optional(),
});

export const createItemSchema = z.object({
  category_id: z.string().uuid().optional().nullable(),
  item_name: z.string().trim().min(1).max(180),
  description: z.string().trim().max(2000).optional().nullable(),
  ingredients: z.string().trim().max(2000).optional().nullable(),
  price: z.number().min(0).multipleOf(0.01),
  is_available: z.boolean().default(true),
});

export const updateItemSchema = createItemSchema.partial().extend({
  is_active: z.boolean().optional(),
});

export const uploadItemImageSchema = z.object({
  caption: z.string().trim().max(255).optional().nullable(),
  display_order: z.coerce.number().int().min(0).default(0),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type ListItemsQuery = z.infer<typeof listItemsQuery>;
export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type UploadItemImageInput = z.infer<typeof uploadItemImageSchema>;
