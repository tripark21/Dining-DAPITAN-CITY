import { Router } from 'express';
import { PaymentMethodController } from '../controllers/paymentMethod.controller';
import {
  authenticate,
  optionalAuth,
  requireRestaurantMember,
} from '../middleware/auth.middleware';
import { uploadImage } from '../middleware/upload.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router({ mergeParams: true });

router.get('/', optionalAuth, asyncHandler(PaymentMethodController.list));

router.post(
  '/',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('qr_image'),
  asyncHandler(PaymentMethodController.create)
);

router.patch(
  '/:methodId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('qr_image'),
  asyncHandler(PaymentMethodController.update)
);

router.get('/:methodId/qr', optionalAuth, asyncHandler(PaymentMethodController.downloadQr));

export default router;
