import { PoolClient } from 'pg';
import { NotificationCreateInput, NotificationModel } from '../models/notification.model';

export type NotificationInput = NotificationCreateInput;

export async function createNotification(
  client: PoolClient,
  input: NotificationInput
): Promise<void> {
  await NotificationModel.create(client, input);
}

export async function notifyRestaurantMembers(
  client: PoolClient,
  restaurantId: string,
  input: Omit<NotificationInput, 'userId'>,
  roles: string[] = ['RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF']
): Promise<void> {
  await NotificationModel.notifyRestaurantMembers(client, restaurantId, input, roles);
}

export async function notifySystemAdmins(
  client: PoolClient,
  input: Omit<NotificationInput, 'userId'>
): Promise<void> {
  await NotificationModel.notifySystemAdmins(client, input);
}
