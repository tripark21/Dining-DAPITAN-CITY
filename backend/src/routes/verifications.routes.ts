import { Router } from 'express';
import { VerificationController } from '../controllers/verification.controller';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import { uploadDocument } from '../middleware/upload.middleware';
import { asyncHandler } from '../utils/asyncHandler';

const router = Router();

router.post(
  '/documents',
  authenticate,
  requireRole('CUSTOMER'),
  uploadDocument.single('document'),
  asyncHandler(VerificationController.uploadDocument)
);

router.get('/me', authenticate, requireRole('CUSTOMER'), asyncHandler(VerificationController.getMine));

router.get(
  '/documents/:documentId/file',
  authenticate,
  asyncHandler(VerificationController.downloadDocumentFile)
);

export default router;
