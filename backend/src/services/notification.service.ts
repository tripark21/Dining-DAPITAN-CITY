import { PoolClient } from 'pg';

export interface NotificationInput {
  userId: string;
  title: string;
  message: string;
  notificationType?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
}

export async function createNotification(
  client: PoolClient,
  input: NotificationInput
): Promise<void> {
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
}

export async function notifyRestaurantMembers(
  client: PoolClient,
  restaurantId: string,
  input: Omit<NotificationInput, 'userId'>,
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
}
