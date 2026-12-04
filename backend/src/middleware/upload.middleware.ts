import multer from 'multer';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const DOCUMENT_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

function createUploader(allowedMimes: Set<string>) {
  return multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: env.maxUploadSizeBytes,
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      if (!allowedMimes.has(file.mimetype)) {
        return cb(
          new AppError(
            400,
            `Unsupported file type (${file.mimetype}). Allowed: ${Array.from(allowedMimes).join(', ')}.`,
            'UNSUPPORTED_FILE_TYPE'
          )
        );
      }
      cb(null, true);
    },
  });
}

export const uploadImage = createUploader(IMAGE_MIME_TYPES);
export const uploadDocument = createUploader(DOCUMENT_MIME_TYPES);
