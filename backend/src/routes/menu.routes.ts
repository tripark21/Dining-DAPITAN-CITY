import { Router } from 'express';
import { MenuController } from '../controllers/menu.controller';
import {
  authenticate,
  optionalAuth,
  requireRestaurantMember,
} from '../middleware/auth.middleware';
import { uploadImage } from '../middleware/upload.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router({ mergeParams: true });

// Categories
router.get('/categories', optionalAuth, asyncHandler(MenuController.listCategories));

router.post(
  '/categories',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(MenuController.createCategory)
);

router.patch(
  '/categories/:categoryId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(MenuController.updateCategory)
);

router.delete(
  '/categories/:categoryId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(MenuController.deleteCategory)
);

// Menu Items
router.get('/items', optionalAuth, asyncHandler(MenuController.listItems));
router.get('/items/:menuItemId', optionalAuth, asyncHandler(MenuController.getItem));

router.post(
  '/items',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(MenuController.createItem)
);

router.patch(
  '/items/:menuItemId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF']),
  asyncHandler(MenuController.updateItem)
);

router.delete(
  '/items/:menuItemId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(MenuController.deleteItem)
);

router.post(
  '/items/:menuItemId/images',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  uploadImage.single('image'),
  asyncHandler(MenuController.uploadItemImage)
);

router.delete(
  '/items/:menuItemId/images/:imageId',
  authenticate,
  requireRestaurantMember(['RESTAURANT_OWNER', 'RESTAURANT_MANAGER']),
  asyncHandler(MenuController.deleteItemImage)
);

router.get(
  '/items/:menuItemId/images/:imageId/file',
  optionalAuth,
  asyncHandler(MenuController.downloadItemImageFile)
);

export default router;
