import { z } from 'zod';
import { paginationSchema } from '../utils/validation';

export const createReservationSchema = z.object({
  restaurant_id: z.string().uuid(),
  table_id: z.string().uuid(),
  guest_count: z.number().int().positive(),
  starts_at: z.string().datetime({ offset: true }),
  ends_at: z.string().datetime({ offset: true }),
  customer_notes: z.string().trim().max(1000).optional().nullable(),
});

export const cancelReservationSchema = z.object({
  reason: z.string().trim().min(3, 'Please provide a cancellation reason.').max(500),
});

export const staffUpdateStatusSchema = z.object({
  status: z.enum(['CONFIRMED', 'REJECTED', 'COMPLETED', 'NO_SHOW']),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const listReservationsQuery = paginationSchema.extend({
  status: z
    .enum(['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'])
    .optional(),
});

export type CreateReservationInput = z.infer<typeof createReservationSchema>;
export type CancelReservationInput = z.infer<typeof cancelReservationSchema>;
export type StaffUpdateReservationStatusInput = z.infer<typeof staffUpdateStatusSchema>;
export type ListReservationsQuery = z.infer<typeof listReservationsQuery>;
