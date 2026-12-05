import { z } from 'zod';
import { paginationSchema } from '../utils/validation';

export const listUsersQuery = paginationSchema.extend({
  role: z
    .enum([
      'CUSTOMER',
      'RESTAURANT_OWNER',
      'RESTAURANT_MANAGER',
      'RESTAURANT_STAFF',
      'SYSTEM_ADMIN',
    ])
    .optional(),
  is_active: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  q: z.string().trim().max(120).optional(),
});

export const updateUserStatusSchema = z.object({
  is_active: z.boolean(),
});

export const listVerificationsQuery = paginationSchema.extend({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED']).optional(),
});

export const reviewVerificationSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED']),
  review_remarks: z.string().trim().max(1000).optional().nullable(),
});

export const listRestaurantsQuery = paginationSchema.extend({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE']).optional(),
  q: z.string().trim().max(120).optional(),
});

export const restaurantDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED', 'REACTIVATED']),
  business_document_id: z.string().uuid().optional().nullable(),
  remarks: z.string().trim().max(1000).optional().nullable(),
});

export const emergencyCancelSchema = z.object({
  target: z.enum(['RESERVATION', 'ORDER']),
  record_id: z.string().uuid(),
  reason: z.string().trim().min(5, 'A meaningful emergency reason (>=5 chars) is required.').max(1000),
});

export const moderateReviewSchema = z.object({
  status: z.enum(['VISIBLE', 'HIDDEN', 'UNDER_REVIEW']),
  reason: z.string().trim().min(5, 'A moderation reason (>=5 chars) is required.').max(1000),
});

export const listAuditLogsQuery = paginationSchema.extend({
  table_name: z.string().trim().max(120).optional(),
  operation: z.enum(['INSERT', 'UPDATE', 'DELETE']).optional(),
  record_id: z.string().trim().max(120).optional(),
  changed_by: z.string().uuid().optional(),
});

export type ListUsersQuery = z.infer<typeof listUsersQuery>;
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;
export type ListVerificationsQuery = z.infer<typeof listVerificationsQuery>;
export type ReviewVerificationInput = z.infer<typeof reviewVerificationSchema>;
export type ListAdminRestaurantsQuery = z.infer<typeof listRestaurantsQuery>;
export type RestaurantDecisionInput = z.infer<typeof restaurantDecisionSchema>;
export type EmergencyCancelInput = z.infer<typeof emergencyCancelSchema>;
export type ModerateReviewInput = z.infer<typeof moderateReviewSchema>;
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuery>;
