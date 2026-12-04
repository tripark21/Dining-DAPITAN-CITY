import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import { authenticate } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { paginationSchema, parseQuery, parseUuidParam } from '../utils/validation';

const router = Router();

const listNotificationsQuery = paginationSchema.extend({
  unread_only: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

router.get(
  '/',
  authenticate,
  asyncHandler(async (req, res) => {
    const q = parseQuery(listNotificationsQuery, req.query);
    const userId = req.user!.userId;
    const offset = (q.page - 1) * q.limit;

    const whereClause = q.unread_only
      ? 'WHERE user_id = $1 AND is_read = false'
      : 'WHERE user_id = $1';

    const [unreadRes, countRes, listRes] = await Promise.all([
      query<{ unread_count: string }>(
        `SELECT COUNT(*)::text AS unread_count FROM notifications WHERE user_id = $1 AND is_read = false`,
        [userId]
      ),
      query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM notifications ${whereClause}`, [
        userId,
      ]),
      query(
        `SELECT * FROM notifications
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT $2 OFFSET $3`,
        [userId, q.limit, offset]
      ),
    ]);

    res.json({
      unread_count: Number(unreadRes.rows[0]?.unread_count ?? 0),
      notifications: listRes.rows,
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

router.patch(
  '/:notificationId/read',
  authenticate,
  asyncHandler(async (req, res) => {
    const notificationId = parseUuidParam(req.params.notificationId, 'notificationId');
    const userId = req.user!.userId;

    const notification = await withTransaction(userId, async (client) => {
      const result = await client.query(
        `UPDATE notifications
         SET is_read = true, read_at = COALESCE(read_at, now())
         WHERE notification_id = $1 AND user_id = $2
         RETURNING *`,
        [notificationId, userId]
      );
      if (!result.rows[0]) {
        throw new AppError(404, 'Notification not found.', 'NOT_FOUND');
      }
      return result.rows[0];
    });

    res.json({ notification });
  })
);

router.post(
  '/read-all',
  authenticate,
  asyncHandler(async (req, res) => {
    const userId = req.user!.userId;
    const count = await withTransaction(userId, async (client) => {
      const result = await client.query(
        `UPDATE notifications
         SET is_read = true, read_at = now()
         WHERE user_id = $1 AND is_read = false`,
        [userId]
      );
      return result.rowCount ?? 0;
    });

    res.json({ marked_read: count });
  })
);

export default router;
