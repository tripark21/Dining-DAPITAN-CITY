import { Request, Response } from 'express';
import { NotificationModel } from '../models/notification.model';
import { AppError } from '../utils/errors';
import { parseQuery, parseUuidParam } from '../utils/validation';
import { listNotificationsQuery } from '../validators/notification.validator';
import { formatNotificationList } from '../views/notification.view';

export const NotificationController = {
  async list(req: Request, res: Response): Promise<void> {
    const q = parseQuery(listNotificationsQuery, req.query);
    const { unreadCount, rows, total } = await NotificationModel.listByUser(req.user!.userId, q);
    res.json(formatNotificationList(unreadCount, rows, q.page, q.limit, total));
  },

  async markRead(req: Request, res: Response): Promise<void> {
    const notificationId = parseUuidParam(req.params.notificationId, 'notificationId');
    const notification = await NotificationModel.markRead(req.user!.userId, notificationId);
    if (!notification) {
      throw new AppError(404, 'Notification not found.', 'NOT_FOUND');
    }
    res.json({ notification });
  },

  async markAllRead(req: Request, res: Response): Promise<void> {
    const count = await NotificationModel.markAllRead(req.user!.userId);
    res.json({ marked_read: count });
  },
};
