import { Router } from 'express';
import { DeliveryAddressController } from '../controllers/deliveryAddress.controller';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/', authenticate, requireRole('CUSTOMER'), asyncHandler(DeliveryAddressController.list));
router.post('/', authenticate, requireRole('CUSTOMER'), asyncHandler(DeliveryAddressController.create));
router.patch(
  '/:addressId',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(DeliveryAddressController.update)
);
router.delete(
  '/:addressId',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(DeliveryAddressController.remove)
);

export default router;
