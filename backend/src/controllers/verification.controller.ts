import { Request, Response } from 'express';
import { VerificationModel } from '../models/verification.model';
import { hashSensitiveValue } from '../services/auth.service';
import {
  deletePrivateFileQuietly,
  savePrivateFile,
  sendPrivateFile,
} from '../services/storage.service';
import { AppError } from '../utils/errors';
import { parseBody, parseUuidParam } from '../utils/validation';
import { uploadIdentitySchema } from '../validators/verification.validator';
import {
  formatVerificationSubmission,
  formatVerificationSummary,
} from '../views/verification.view';

export const VerificationController = {
  async uploadDocument(req: Request, res: Response): Promise<void> {
    if (!req.file) {
      throw new AppError(
        400,
        'Identity document file (field "document") is required.',
        'FILE_REQUIRED'
      );
    }

    const body = parseBody(uploadIdentitySchema, req.body);
    const customerId = req.user!.userId;

    const latestStatus = await VerificationModel.findLatestStatus(customerId);
    if (latestStatus === 'APPROVED') {
      throw new AppError(
        409,
        'Your identity verification is already APPROVED. No additional document submission is needed.',
        'ALREADY_VERIFIED'
      );
    }
    if (latestStatus === 'PENDING') {
      throw new AppError(
        409,
        'You already have a PENDING identity verification awaiting administrator review.',
        'VERIFICATION_PENDING'
      );
    }

    const stored = await savePrivateFile('identity-documents', req.file);
    const documentNumberHash = body.document_number
      ? hashSensitiveValue(body.document_number)
      : null;

    try {
      const { identityDocument, verificationRecord } =
        await VerificationModel.createDocumentAndPendingRecord(customerId, {
          documentType: body.document_type,
          documentNumberHash,
          storageKey: stored.storageKey,
          originalFilename: stored.originalFilename,
          mimeType: stored.mimeType,
          fileSizeBytes: stored.fileSizeBytes,
        });

      res.status(201).json(formatVerificationSubmission(identityDocument, verificationRecord));
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  },

  async getMine(req: Request, res: Response): Promise<void> {
    const { documents, verifications } = await VerificationModel.findCustomerHistory(
      req.user!.userId
    );
    res.json(formatVerificationSummary(documents, verifications));
  },

  async downloadDocumentFile(req: Request, res: Response): Promise<void> {
    const documentId = parseUuidParam(req.params.documentId, 'documentId');
    const doc = await VerificationModel.findDocumentFileById(documentId);

    if (!doc) {
      throw new AppError(404, 'Identity document not found.', 'NOT_FOUND');
    }

    if (req.user!.role !== 'SYSTEM_ADMIN' && req.user!.userId !== doc.customer_id) {
      throw new AppError(403, 'You do not have permission to access this document.', 'FORBIDDEN');
    }

    await sendPrivateFile(res, doc.storage_key, {
      mimeType: doc.mime_type,
      privateCache: true,
    });
  },
};
