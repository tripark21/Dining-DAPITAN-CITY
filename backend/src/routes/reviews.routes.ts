import { Router } from 'express';
import { ReviewController } from '../controllers/review.controller';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.post(
  '/restaurants',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(ReviewController.createRestaurantReview)
);

router.get('/restaurants/:restaurantId', asyncHandler(ReviewController.listRestaurantReviews));

router.post(
  '/food',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(ReviewController.createFoodReview)
);

router.get('/menu-items/:menuItemId', asyncHandler(ReviewController.listFoodReviews));

export default router;
