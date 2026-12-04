import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import { uploadDocument } from '../middleware/upload.middleware';
import { hashSensitiveValue } from '../services/auth.service';
import {
  deletePrivateFileQuietly,
  resolvePrivateFilePath,
  savePrivateFile,
} from '../services/storage.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { parseBody, parseUuidParam } from '../utils/validation';

const router = Router();

const uploadIdentitySchema = z.object({
  document_type: z.string().trim().min(2).max(100),
  document_number: z.string().trim().min(3).max(120).optional().nullable(),
});

router.post(
  '/documents',
  authenticate,
  requireRole('CUSTOMER'),
  uploadDocument.single('document'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new AppError(400, 'Identity document file (field "document") is required.', 'FILE_REQUIRED');
    }

    const body = parseBody(uploadIdentitySchema, req.body);
    const customerId = req.user!.userId;
    const stored = await savePrivateFile('identity-documents', req.file);
    const documentNumberHash = body.document_number
      ? hashSensitiveValue(body.document_number)
      : null;

    try {
      const result = await withTransaction(customerId, async (client) => {
        await client.query(
          `UPDATE identity_documents SET is_current = false WHERE customer_id = $1 AND is_current = true`,
          [customerId]
        );

        const docRes = await client.query(
          `INSERT INTO identity_documents
             (customer_id, document_type, document_number_hash, storage_key, original_filename, mime_type, file_size_bytes, is_current)
           VALUES ($1, $2, $3, $4, $5, $6, $7, true)
           RETURNING identity_document_id, customer_id, document_type, original_filename, mime_type, file_size_bytes, uploaded_at, is_current`,
          [
            customerId,
            body.document_type,
            documentNumberHash,
            stored.storageKey,
            stored.originalFilename,
            stored.mimeType,
            stored.fileSizeBytes,
          ]
        );

        const doc = docRes.rows[0];

        const verRes = await client.query(
          `INSERT INTO verification_records (customer_id, identity_document_id, status)
           VALUES ($1, $2, 'PENDING')
           RETURNING verification_record_id, customer_id, identity_document_id, status, review_remarks, reviewed_at, created_at`,
          [customerId, doc.identity_document_id]
        );

        return {
          identity_document: {
            ...doc,
            download_url: `/api/v1/verifications/documents/${doc.identity_document_id}/file`,
          },
          verification_record: verRes.rows[0],
        };
      });

      res.status(201).json(result);
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  })
);

router.get(
  '/me',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const customerId = req.user!.userId;

    const [docsRes, verRes] = await Promise.all([
      query(
        `SELECT identity_document_id, document_type, original_filename, mime_type,
                file_size_bytes, uploaded_at, is_current
         FROM identity_documents
         WHERE customer_id = $1
         ORDER BY uploaded_at DESC`,
        [customerId]
      ),
      query(
        `SELECT verification_record_id, identity_document_id, status, review_remarks, reviewed_at, created_at
         FROM verification_records
         WHERE customer_id = $1
         ORDER BY created_at DESC, verification_record_id DESC`,
        [customerId]
      ),
    ]);

    const latest = verRes.rows[0] ?? null;

    res.json({
      is_verified: latest?.status === 'APPROVED',
      latest_verification: latest,
      verification_history: verRes.rows,
      identity_documents: docsRes.rows.map((doc) => ({
        ...doc,
        download_url: `/api/v1/verifications/documents/${doc.identity_document_id}/file`,
      })),
    });
  })
);

router.get(
  '/documents/:documentId/file',
  authenticate,
  asyncHandler(async (req, res) => {
    const documentId = parseUuidParam(req.params.documentId, 'documentId');
    const docRes = await query<{
      identity_document_id: string;
      customer_id: string;
      storage_key: string;
      original_filename: string | null;
      mime_type: string | null;
    }>(
      `SELECT identity_document_id, customer_id, storage_key, original_filename, mime_type
       FROM identity_documents
       WHERE identity_document_id = $1`,
      [documentId]
    );

    const doc = docRes.rows[0];
    if (!doc) {
      throw new AppError(404, 'Identity document not found.', 'NOT_FOUND');
    }

    if (req.user!.role !== 'SYSTEM_ADMIN' && req.user!.userId !== doc.customer_id) {
      throw new AppError(403, 'You do not have permission to access this document.', 'FORBIDDEN');
    }

    const filePath = await resolvePrivateFilePath(doc.storage_key);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (doc.mime_type) {
      res.setHeader('Content-Type', doc.mime_type);
    }
    res.sendFile(filePath);
  })
);

export default router;
