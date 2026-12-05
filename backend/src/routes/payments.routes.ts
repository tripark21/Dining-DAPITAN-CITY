import { Router } from 'express';
import { PaymentController } from '../controllers/payment.controller';
import {
  authenticate,
  requireRestaurantMember,
  requireRole,
} from '../middleware/auth.middleware';
import { uploadDocument } from '../middleware/upload.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.post(
  '/orders/:orderId',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(PaymentController.createForOrder)
);

router.get('/orders/:orderId', authenticate, asyncHandler(PaymentController.listByOrder));

router.get(
  '/restaurant/:restaurantId',
  authenticate,
  requireRestaurantMember(),
  asyncHandler(PaymentController.listByRestaurant)
);

router.post(
  '/:paymentId/proofs',
  authenticate,
  requireRole('CUSTOMER'),
  uploadDocument.single('proof'),
  asyncHandler(PaymentController.uploadProof)
);

router.get(
  '/:paymentId/proofs/:proofId/file',
  authenticate,
  asyncHandler(PaymentController.downloadProofFile)
);

router.post(
  '/proofs/:proofId/review',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(PaymentController.reviewProof)
);

router.post(
  '/:paymentId/confirm-cash',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(PaymentController.confirmCash)
);

router.post(
  '/:paymentId/refund',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'SYSTEM_ADMIN'),
  asyncHandler(PaymentController.refund)
);

export default router;
