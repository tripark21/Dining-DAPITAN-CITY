import { formatPagination } from './common.view';

export function formatNotificationList(
  unreadCount: string | number | undefined,
  notifications: Array<Record<string, unknown>>,
  page: number,
  limit: number,
  total: number
) {
  return {
    unread_count: Number(unreadCount ?? 0),
    notifications,
    pagination: formatPagination(page, limit, total),
  };
}
