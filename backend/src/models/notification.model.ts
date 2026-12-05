import { PoolClient } from 'pg';
import { query, withTransaction } from '../db/pool';
import { ListNotificationsQuery } from '../validators/notification.validator';

export interface NotificationCreateInput {
  userId: string;
  title: string;
  message: string;
  notificationType?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
}

export const NotificationModel = {
  async create(client: PoolClient, input: NotificationCreateInput): Promise<void> {
    await client.query(
      `INSERT INTO notifications (
         user_id, title, message, notification_type, related_entity_type, related_entity_id
       ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        input.userId,
        input.title.slice(0, 180),
        input.message,
        input.notificationType ?? null,
        input.relatedEntityType ?? null,
        input.relatedEntityId ?? null,
      ]
    );
  },

  async notifyRestaurantMembers(
    client: PoolClient,
    restaurantId: string,
    input: Omit<NotificationCreateInput, 'userId'>,
    roles: string[] = ['RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF']
  ): Promise<void> {
    await client.query(
      `INSERT INTO notifications (
         user_id, title, message, notification_type, related_entity_type, related_entity_id
       )
       SELECT rm.user_id, $2, $3, $4, $5, $6
       FROM restaurant_memberships rm
       JOIN users u ON u.user_id = rm.user_id
       WHERE rm.restaurant_id = $1
         AND rm.is_active = true
         AND rm.member_role = ANY($7::account_role[])
         AND u.is_active = true
         AND u.deleted_at IS NULL`,
      [
        restaurantId,
        input.title.slice(0, 180),
        input.message,
        input.notificationType ?? null,
        input.relatedEntityType ?? null,
        input.relatedEntityId ?? null,
        roles,
      ]
    );
  },

  async notifySystemAdmins(
    client: PoolClient,
    input: Omit<NotificationCreateInput, 'userId'>
  ): Promise<void> {
    await client.query(
      `INSERT INTO notifications (
         user_id, title, message, notification_type, related_entity_type, related_entity_id
       )
       SELECT u.user_id, $1, $2, $3, $4, $5
       FROM users u
       WHERE u.role = 'SYSTEM_ADMIN'
         AND u.is_active = true
         AND u.deleted_at IS NULL`,
      [
        input.title.slice(0, 180),
        input.message,
        input.notificationType ?? null,
        input.relatedEntityType ?? null,
        input.relatedEntityId ?? null,
      ]
    );
  },

  async listByUser(userId: string, q: ListNotificationsQuery) {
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

    return {
      unreadCount: Number(unreadRes.rows[0]?.unread_count ?? 0),
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async markRead(userId: string, notificationId: string) {
    return withTransaction(userId, async (client) => {
      const result = await client.query(
        `UPDATE notifications
         SET is_read = true, read_at = COALESCE(read_at, now())
         WHERE notification_id = $1 AND user_id = $2
         RETURNING *`,
        [notificationId, userId]
      );
      return result.rows[0] ?? null;
    });
  },

  async markAllRead(userId: string): Promise<number> {
    return withTransaction(userId, async (client) => {
      const result = await client.query(
        `UPDATE notifications
         SET is_read = true, read_at = now()
         WHERE user_id = $1 AND is_read = false`,
        [userId]
      );
      return result.rowCount ?? 0;
    });
  },
};
