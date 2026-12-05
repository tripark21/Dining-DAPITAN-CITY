import { z } from 'zod';
import { paginationSchema } from '../utils/validation';

export const createPaymentSchema = z.object({
  method_type: z.enum(['CASH', 'ONLINE']),
  restaurant_payment_method_id: z.string().uuid().optional().nullable(),
});

export const uploadProofBodySchema = z.object({
  reference_number: z.string().trim().min(3).max(160).optional().nullable(),
});

export const reviewProofSchema = z.object({
  approve: z.boolean(),
  amount_confirmed: z.number().min(0).multipleOf(0.01).optional().nullable(),
  remarks: z.string().trim().max(1000).optional().nullable(),
});

export const confirmCashSchema = z.object({
  amount_confirmed: z.number().min(0).multipleOf(0.01),
  remarks: z.string().trim().max(1000).optional().nullable(),
});

export const refundSchema = z.object({
  remarks: z.string().trim().min(5, 'A meaningful refund reason (>=5 chars) is required.').max(1000),
});

export const listRestaurantPaymentsQuery = paginationSchema.extend({
  status: z
    .enum(['UNPAID', 'AWAITING_VERIFICATION', 'VERIFIED', 'REJECTED', 'CASH_RECEIVED', 'REFUNDED'])
    .optional(),
  method_type: z.enum(['CASH', 'ONLINE']).optional(),
});

export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type UploadProofBodyInput = z.infer<typeof uploadProofBodySchema>;
export type ReviewProofInput = z.infer<typeof reviewProofSchema>;
export type ConfirmCashInput = z.infer<typeof confirmCashSchema>;
export type RefundInput = z.infer<typeof refundSchema>;
export type ListRestaurantPaymentsQuery = z.infer<typeof listRestaurantPaymentsQuery>;
