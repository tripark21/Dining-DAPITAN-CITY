import { z } from 'zod';

export const createRestaurantReviewSchema = z
  .object({
    restaurant_id: z.string().uuid(),
    reservation_id: z.string().uuid().optional().nullable(),
    order_id: z.string().uuid().optional().nullable(),
    rating: z.number().int().min(1).max(5),
    review_text: z.string().trim().max(2000).optional().nullable(),
  })
  .refine(
    (d) =>
      (Boolean(d.reservation_id) && !d.order_id) ||
      (!d.reservation_id && Boolean(d.order_id)),
    {
      message: 'Provide exactly one of reservation_id or order_id.',
      path: ['reservation_id'],
    }
  );

export const createFoodReviewSchema = z.object({
  menu_item_id: z.string().uuid(),
  order_item_id: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  review_text: z.string().trim().max(2000).optional().nullable(),
});

export type CreateRestaurantReviewInput = z.infer<typeof createRestaurantReviewSchema>;
export type CreateFoodReviewInput = z.infer<typeof createFoodReviewSchema>;
