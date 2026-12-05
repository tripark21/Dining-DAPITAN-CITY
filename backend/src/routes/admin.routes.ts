import { Router } from 'express';
import { AdminController } from '../controllers/admin.controller';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.use(authenticate, requireRole('SYSTEM_ADMIN'));

router.get('/users', asyncHandler(AdminController.listUsers));
router.patch('/users/:userId/status', asyncHandler(AdminController.updateUserStatus));

router.get('/verifications', asyncHandler(AdminController.listVerifications));
router.post(
  '/verifications/:verificationRecordId/review',
  asyncHandler(AdminController.reviewVerification)
);

router.get('/restaurants', asyncHandler(AdminController.listRestaurants));
router.post(
  '/restaurants/:restaurantId/decision',
  asyncHandler(AdminController.decideRestaurant)
);

router.post('/emergency-cancel', asyncHandler(AdminController.emergencyCancel));
router.post(
  '/reservations/expire-pending',
  asyncHandler(AdminController.expirePendingReservations)
);

router.post(
  '/reviews/:reviewType/:reviewId/moderate',
  asyncHandler(AdminController.moderateReview)
);

router.get('/audit-logs', asyncHandler(AdminController.listAuditLogs));

export default router;
