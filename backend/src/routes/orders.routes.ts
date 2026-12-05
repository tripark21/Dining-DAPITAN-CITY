import { Router } from 'express';
import { OrderController } from '../controllers/order.controller';
import {
  authenticate,
  requireRestaurantMember,
  requireRole,
} from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.post('/', authenticate, requireRole('CUSTOMER'), asyncHandler(OrderController.create));
router.get('/me', authenticate, requireRole('CUSTOMER'), asyncHandler(OrderController.listMine));

router.get(
  '/restaurant/:restaurantId',
  authenticate,
  requireRestaurantMember(),
  asyncHandler(OrderController.listByRestaurant)
);

router.get('/:orderId', authenticate, asyncHandler(OrderController.getById));

router.post(
  '/:orderId/cancel',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(OrderController.cancelByCustomer)
);

router.patch(
  '/:orderId/status',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(OrderController.updateStatusByStaff)
);

router.patch(
  '/:orderId/delivery',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(OrderController.updateDelivery)
);

export default router;
