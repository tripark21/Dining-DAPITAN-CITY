import { Router } from 'express';
import { NotificationController } from '../controllers/notification.controller';
import { authenticate } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/', authenticate, asyncHandler(NotificationController.list));
router.patch('/:notificationId/read', authenticate, asyncHandler(NotificationController.markRead));
router.post('/read-all', authenticate, asyncHandler(NotificationController.markAllRead));

export default router;
