import { Router } from 'express';
import { ReservationController } from '../controllers/reservation.controller';
import {
  authenticate,
  requireRestaurantMember,
  requireRole,
} from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.post('/', authenticate, requireRole('CUSTOMER'), asyncHandler(ReservationController.create));

router.get(
  '/me',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(ReservationController.listMine)
);

router.get(
  '/restaurant/:restaurantId',
  authenticate,
  requireRestaurantMember(),
  asyncHandler(ReservationController.listByRestaurant)
);

router.get('/:reservationId', authenticate, asyncHandler(ReservationController.getById));

router.post(
  '/:reservationId/cancel',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(ReservationController.cancelByCustomer)
);

router.patch(
  '/:reservationId/status',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(ReservationController.updateStatusByStaff)
);

export default router;
