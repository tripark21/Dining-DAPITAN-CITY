import { Router } from 'express';
import { TableController } from '../controllers/table.controller';
import {
  authenticate,
  optionalAuth,
  requireRestaurantMember,
} from '../middleware/auth.middleware';
import { uploadImage } from '../middleware/upload.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router({ mergeParams: true });

router.get('/', optionalAuth, asyncHandler(TableController.list));

router.post(
  '/',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(TableController.create)
);

router.patch(
  '/:tableId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(TableController.update)
);

router.delete(
  '/:tableId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(TableController.remove)
);

router.post(
  '/:tableId/images',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('image'),
  asyncHandler(TableController.uploadImage)
);

router.delete(
  '/:tableId/images/:imageId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(TableController.deleteImage)
);

router.get(
  '/:tableId/images/:imageId/file',
  optionalAuth,
  asyncHandler(TableController.downloadImageFile)
);

export default router;
