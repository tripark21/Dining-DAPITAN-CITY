import { z } from 'zod';
import { paginationSchema } from '../utils/validation';

export const orderItemInputSchema = z.object({
  menu_item_id: z.string().uuid(),
  quantity: z.number().int().positive().max(100),
  special_instructions: z.string().trim().max(500).optional().nullable(),
});

export const createOrderSchema = z.object({
  restaurant_id: z.string().uuid(),
  order_type: z.enum(['DINE_IN', 'TAKEOUT']),
  fulfillment: z.enum(['DINE_IN', 'PICKUP', 'DELIVERY']),
  reservation_id: z.string().uuid().optional().nullable(),
  delivery_address_id: z.string().uuid().optional().nullable(),
  customer_notes: z.string().trim().max(1000).optional().nullable(),
  items: z.array(orderItemInputSchema).min(1, 'Order must contain at least one item.').max(100),
  payment_method_type: z.enum(['CASH', 'ONLINE']).optional(),
  restaurant_payment_method_id: z.string().uuid().optional().nullable(),
});

export const cancelOrderSchema = z.object({
  reason: z.string().trim().min(3, 'Please provide a cancellation reason.').max(500),
});

export const staffOrderStatusSchema = z.object({
  status: z.enum([
    'CONFIRMED',
    'REJECTED',
    'PREPARING',
    'READY',
    'OUT_FOR_DELIVERY',
    'COMPLETED',
  ]),
  reason: z.string().trim().max(500).optional().nullable(),
});

export const updateDeliverySchema = z.object({
  delivery_person_name: z.string().trim().max(180).optional().nullable(),
  delivery_person_mobile: z.string().trim().max(30).optional().nullable(),
  status: z.enum(['PENDING', 'ASSIGNED', 'PICKED_UP', 'DELIVERED', 'FAILED']).optional(),
  delivery_notes: z.string().trim().max(1000).optional().nullable(),
});

export const listOrdersQuery = paginationSchema.extend({
  status: z
    .enum([
      'PENDING',
      'CONFIRMED',
      'PREPARING',
      'READY',
      'OUT_FOR_DELIVERY',
      'COMPLETED',
      'REJECTED',
      'CANCELLED',
    ])
    .optional(),
  order_type: z.enum(['DINE_IN', 'TAKEOUT']).optional(),
  fulfillment: z.enum(['DINE_IN', 'PICKUP', 'DELIVERY']).optional(),
});

export type OrderItemInput = z.infer<typeof orderItemInputSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;
export type StaffOrderStatusInput = z.infer<typeof staffOrderStatusSchema>;
export type UpdateDeliveryInput = z.infer<typeof updateDeliverySchema>;
export type ListOrdersQuery = z.infer<typeof listOrdersQuery>;
