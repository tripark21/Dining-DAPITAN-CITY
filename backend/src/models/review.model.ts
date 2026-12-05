import { PoolClient } from 'pg';
import { query, withTransaction } from '../db/pool';
import { ReviewStatus } from '../types/domain';
import {
  CreateFoodReviewInput,
  CreateRestaurantReviewInput,
} from '../validators/review.validator';

export const ReviewModel = {
  async createRestaurantReview(customerId: string, input: CreateRestaurantReviewInput) {
    return withTransaction(customerId, async (client) => {
      const result = await client.query(
        `INSERT INTO restaurant_reviews
           (restaurant_id, customer_id, reservation_id, order_id, rating, review_text)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          input.restaurant_id,
          customerId,
          input.reservation_id ?? null,
          input.order_id ?? null,
          input.rating,
          input.review_text ?? null,
        ]
      );
      return result.rows[0];
    });
  },

  async listRestaurantReviews(restaurantId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;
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
        [restaurantId, limit, offset]
      ),
    ]);

    return {
      averageRating: avgRes.rows[0]?.average_rating,
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async createFoodReview(customerId: string, input: CreateFoodReviewInput) {
    return withTransaction(customerId, async (client) => {
      const result = await client.query(
        `INSERT INTO food_reviews
           (menu_item_id, customer_id, order_item_id, rating, review_text)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [
          input.menu_item_id,
          customerId,
          input.order_item_id,
          input.rating,
          input.review_text ?? null,
        ]
      );
      return result.rows[0];
    });
  },

  async listFoodReviews(menuItemId: string, page: number, limit: number) {
    const offset = (page - 1) * limit;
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
        [menuItemId, limit, offset]
      ),
    ]);

    return {
      averageRating: avgRes.rows[0]?.average_rating,
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async findStatusForUpdate(
    client: PoolClient,
    reviewType: 'RESTAURANT' | 'FOOD',
    reviewId: string
  ): Promise<string | null> {
    if (reviewType === 'RESTAURANT') {
      const cur = await client.query<{ status: string }>(
        `SELECT status FROM restaurant_reviews WHERE restaurant_review_id = $1 FOR UPDATE`,
        [reviewId]
      );
      return cur.rows[0]?.status ?? null;
    }

    const cur = await client.query<{ status: string }>(
      `SELECT status FROM food_reviews WHERE food_review_id = $1 FOR UPDATE`,
      [reviewId]
    );
    return cur.rows[0]?.status ?? null;
  },

  async updateModerationStatus(
    client: PoolClient,
    reviewType: 'RESTAURANT' | 'FOOD',
    reviewId: string,
    status: ReviewStatus
  ) {
    if (reviewType === 'RESTAURANT') {
      const upd = await client.query(
        `UPDATE restaurant_reviews SET status = $1::review_status, updated_at = now()
         WHERE restaurant_review_id = $2 RETURNING *`,
        [status, reviewId]
      );
      return upd.rows[0];
    }

    const upd = await client.query(
      `UPDATE food_reviews SET status = $1::review_status, updated_at = now()
       WHERE food_review_id = $2 RETURNING *`,
      [status, reviewId]
    );
    return upd.rows[0];
  },

  async insertModerationHistory(
    client: PoolClient,
    input: {
      reviewType: 'RESTAURANT' | 'FOOD';
      reviewId: string;
      moderatedBy: string;
      oldStatus: string;
      newStatus: ReviewStatus;
      reason: string;
    }
  ) {
    const modRes = await client.query(
      `INSERT INTO review_moderation_history
         (review_type, review_id, moderated_by, old_status, new_status, reason)
       VALUES ($1, $2, $3, $4::review_status, $5::review_status, $6)
       RETURNING *`,
      [
        input.reviewType,
        input.reviewId,
        input.moderatedBy,
        input.oldStatus,
        input.newStatus,
        input.reason,
      ]
    );
    return modRes.rows[0];
  },
};
