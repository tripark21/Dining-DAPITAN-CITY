import { z } from 'zod';
import { paginationSchema } from '../utils/validation';

export const listPublicRestaurantsQuery = paginationSchema.extend({
  q: z.string().trim().max(120).optional(),
  barangay: z.string().trim().max(120).optional(),
  city: z.string().trim().max(120).optional(),
});

export const createRestaurantSchema = z.object({
  restaurant_name: z.string().trim().min(2).max(180),
  description: z.string().trim().max(2000).optional().nullable(),
  contact_number: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email().max(255).optional().nullable(),
  address_line: z.string().trim().min(3).max(500),
  barangay: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().min(1).max(120).default('Dapitan City'),
  province: z.string().trim().min(1).max(120).default('Zamboanga del Norte'),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
});

export const updateRestaurantSchema = createRestaurantSchema.partial();

export const imageUploadBodySchema = z.object({
  image_type: z.enum(['COVER', 'GALLERY']).default('GALLERY'),
  caption: z.string().trim().max(255).optional().nullable(),
  display_order: z.coerce.number().int().min(0).default(0),
});

export const businessDocBodySchema = z.object({
  document_type: z.string().trim().min(2).max(120),
});

export const operatingHourItemSchema = z
  .object({
    day_of_week: z.number().int().min(0).max(6),
    opens_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'opens_at must be HH:MM or HH:MM:SS'),
    closes_at: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/, 'closes_at must be HH:MM or HH:MM:SS'),
    is_closed: z.boolean().default(false),
  })
  .refine((item) => item.is_closed || item.opens_at !== item.closes_at, {
    message: 'opens_at and closes_at must differ unless is_closed is true.',
  });

export const replaceOperatingHoursSchema = z.object({
  hours: z.array(operatingHourItemSchema).max(28),
});

export const createClosureSchema = z
  .object({
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
    reason: z.string().trim().max(500).optional().nullable(),
  })
  .refine((data) => new Date(data.ends_at).getTime() > new Date(data.starts_at).getTime(), {
    message: 'ends_at must be later than starts_at.',
  });

export const addStaffSchema = z
  .object({
    member_role: z.enum(['RESTAURANT_MANAGER', 'RESTAURANT_STAFF']),
    user_id: z.string().uuid().optional(),
    email: z.string().trim().email().max(255).optional().nullable(),
    mobile_number: z.string().trim().min(7).max(30).optional().nullable(),
    password: z.string().min(8).max(128).optional(),
    first_name: z.string().trim().min(1).max(100).optional(),
    last_name: z.string().trim().min(1).max(100).optional(),
  })
  .refine(
    (data) =>
      Boolean(data.user_id) ||
      Boolean((data.email || data.mobile_number) && data.password && data.first_name && data.last_name),
    {
      message:
        'Either provide an existing user_id, or provide (email or mobile_number), password, first_name, and last_name to create a staff account.',
    }
  );

export const updateStaffSchema = z.object({
  is_active: z.boolean().optional(),
  member_role: z.enum(['RESTAURANT_MANAGER', 'RESTAURANT_STAFF']).optional(),
});

export type ListPublicRestaurantsQuery = z.infer<typeof listPublicRestaurantsQuery>;
export type CreateRestaurantInput = z.infer<typeof createRestaurantSchema>;
export type UpdateRestaurantInput = z.infer<typeof updateRestaurantSchema>;
export type ImageUploadBodyInput = z.infer<typeof imageUploadBodySchema>;
export type BusinessDocBodyInput = z.infer<typeof businessDocBodySchema>;
export type OperatingHourItemInput = z.infer<typeof operatingHourItemSchema>;
export type ReplaceOperatingHoursInput = z.infer<typeof replaceOperatingHoursSchema>;
export type CreateClosureInput = z.infer<typeof createClosureSchema>;
export type AddStaffInput = z.infer<typeof addStaffSchema>;
export type UpdateStaffInput = z.infer<typeof updateStaffSchema>;
