import { Router } from 'express';
import { SystemController } from '../controllers/system.controller';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.get('/health', asyncHandler(SystemController.getHealth));
router.get('/policies', SystemController.getPolicies);

export default router;
