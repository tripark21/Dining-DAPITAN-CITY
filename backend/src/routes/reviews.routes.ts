import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { paginationSchema, parseBody, parseQuery, parseUuidParam } from '../utils/validation';

const router = Router();

const createRestaurantReviewSchema = z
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

const createFoodReviewSchema = z.object({
  menu_item_id: z.string().uuid(),
  order_item_id: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  review_text: z.string().trim().max(2000).optional().nullable(),
});

router.post(
  '/restaurants',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const body = parseBody(createRestaurantReviewSchema, req.body);
    const customerId = req.user!.userId;

    const review = await withTransaction(customerId, async (client) => {
      const result = await client.query(
        `INSERT INTO restaurant_reviews
           (restaurant_id, customer_id, reservation_id, order_id, rating, review_text)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          body.restaurant_id,
          customerId,
          body.reservation_id ?? null,
          body.order_id ?? null,
          body.rating,
          body.review_text ?? null,
        ]
      );
      return result.rows[0];
    });

    res.status(201).json({ review });
  })
);

router.get(
  '/restaurants/:restaurantId',
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(paginationSchema, req.query);
    const offset = (q.page - 1) * q.limit;

    const [avgRes, countRes, listRes] = await Promise.all([
      query<{ average_rating: string }>(
        `SELECT fn_restaurant_average_rating($1)::text AS average_rating`,
        [restaurantId]
      ),
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM restaurant_reviews
         WHERE restaurant_id = $1 AND status = 'VISIBLE'`,
        [restaurantId]
      ),
      query(
        `SELECT rr.restaurant_review_id, rr.restaurant_id, rr.customer_id,
                u.first_name || ' ' || u.last_name AS customer_name,
                rr.reservation_id, rr.order_id, rr.rating, rr.review_text, rr.created_at
         FROM restaurant_reviews rr
         JOIN users u ON u.user_id = rr.customer_id
         WHERE rr.restaurant_id = $1 AND rr.status = 'VISIBLE'
         ORDER BY rr.created_at DESC
         LIMIT $2 OFFSET $3`,
        [restaurantId, q.limit, offset]
      ),
    ]);

    res.json({
      average_rating: Number(avgRes.rows[0]?.average_rating ?? 0),
      reviews: listRes.rows,
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

router.post(
  '/food',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const body = parseBody(createFoodReviewSchema, req.body);
    const customerId = req.user!.userId;

    const review = await withTransaction(customerId, async (client) => {
      const result = await client.query(
        `INSERT INTO food_reviews
           (menu_item_id, customer_id, order_item_id, rating, review_text)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          body.menu_item_id,
          customerId,
          body.order_item_id,
          body.rating,
          body.review_text ?? null,
        ]
      );
      return result.rows[0];
    });

    res.status(201).json({ review });
  })
);

router.get(
  '/menu-items/:menuItemId',
  asyncHandler(async (req, res) => {
    const menuItemId = parseUuidParam(req.params.menuItemId, 'menuItemId');
    const q = parseQuery(paginationSchema, req.query);
    const offset = (q.page - 1) * q.limit;

    const [avgRes, countRes, listRes] = await Promise.all([
      query<{ average_rating: string }>(
        `SELECT fn_food_average_rating($1)::text AS average_rating`,
        [menuItemId]
      ),
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total
         FROM food_reviews
         WHERE menu_item_id = $1 AND status = 'VISIBLE'`,
        [menuItemId]
      ),
      query(
        `SELECT fr.food_review_id, fr.menu_item_id, fr.customer_id,
                u.first_name || ' ' || u.last_name AS customer_name,
                fr.order_item_id, fr.rating, fr.review_text, fr.created_at
         FROM food_reviews fr
         JOIN users u ON u.user_id = fr.customer_id
         WHERE fr.menu_item_id = $1 AND fr.status = 'VISIBLE'
         ORDER BY fr.created_at DESC
         LIMIT $2 OFFSET $3`,
        [menuItemId, q.limit, offset]
      ),
    ]);

    res.json({
      average_rating: Number(avgRes.rows[0]?.average_rating ?? 0),
      reviews: listRes.rows,
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

export default router;
