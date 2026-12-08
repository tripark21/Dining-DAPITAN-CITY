import { Router } from 'express';
import { RestaurantController } from '../controllers/restaurant.controller';
import {
  authenticate,
  optionalAuth,
  requireRestaurantMember,
  requireRole,
} from '../middleware/auth.middleware';
import { uploadDocument, uploadImage } from '../middleware/upload.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/', asyncHandler(RestaurantController.listPublic));

router.get(
  '/mine',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(RestaurantController.listMine)
);

router.post(
  '/',
  authenticate,
  requireRole('RESTAURANT_OWNER'),
  asyncHandler(RestaurantController.create)
);

router.get('/:restaurantId', optionalAuth, asyncHandler(RestaurantController.getById));

router.patch(
  '/:restaurantId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(RestaurantController.update)
);

router.post(
  '/:restaurantId/images',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('image'),
  asyncHandler(RestaurantController.uploadImage)
);

router.delete(
  '/:restaurantId/images/:imageId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(RestaurantController.deleteImage)
);

router.get(
  '/:restaurantId/images/:imageId/file',
  optionalAuth,
  asyncHandler(RestaurantController.downloadImageFile)
);

router.post(
  '/:restaurantId/business-documents',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER']),
  uploadDocument.single('document'),
  asyncHandler(RestaurantController.uploadBusinessDocument)
);

router.post(
  '/:restaurantId/resubmit',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER']),
  asyncHandler(RestaurantController.resubmit)
);

router.get(
  '/:restaurantId/business-documents',
  authenticate,
  asyncHandler(RestaurantController.listBusinessDocuments)
);

router.get(
  '/:restaurantId/business-documents/:documentId/file',
  authenticate,
  asyncHandler(RestaurantController.downloadBusinessDocumentFile)
);

router.get(
  '/:restaurantId/operating-hours',
  optionalAuth,
  asyncHandler(RestaurantController.listOperatingHours)
);

router.put(
  '/:restaurantId/operating-hours',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(RestaurantController.replaceOperatingHours)
);

router.get(
  '/:restaurantId/closures',
  optionalAuth,
  asyncHandler(RestaurantController.listClosures)
);

router.post(
  '/:restaurantId/closures',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(RestaurantController.createClosure)
);

router.delete(
  '/:restaurantId/closures/:closureId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(RestaurantController.deleteClosure)
);

router.get(
  '/:restaurantId/staff',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(RestaurantController.listStaff)
);

router.post(
  '/:restaurantId/staff',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(RestaurantController.addStaff)
);

router.patch(
  '/:restaurantId/staff/:membershipId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(RestaurantController.updateStaff)
);

export default router;
