import crypto from 'crypto';
import { Response } from 'express';
import fsp from 'fs/promises';
import path from 'path';
import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { getSupabaseAdminClient } from './supabase.service';

export type StorageCategory =
  | 'identity-documents'
  | 'business-documents'
  | 'payment-proofs'
  | 'restaurant-images'
  | 'table-images'
  | 'menu-item-images'
  | 'payment-qr';

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};

export interface StoredFileResult {
  storageKey: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
}

export interface SendPrivateFileOptions {
  mimeType?: string | null;
  privateCache?: boolean;
}

export function verifyFileSignature(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  switch (mimeType) {
    case 'image/jpeg':
    case 'image/jpg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return (
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    case 'image/webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'application/pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    default:
      return false;
  }
}

export function normalizeStorageKey(storageKey: string): string {
  const normalized = storageKey.replace(/\\/g, '/');
  if (
    !normalized ||
    normalized.startsWith('/') ||
    normalized.includes('..') ||
    normalized.includes('\0')
  ) {
    throw new AppError(400, 'Invalid storage key.', 'INVALID_STORAGE_KEY');
  }
  return normalized;
}

function resolveSafePath(storageKey: string): string {
  const normalized = normalizeStorageKey(storageKey);
  const root = path.resolve(env.storageRoot);
  const fullPath = path.resolve(root, normalized);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new AppError(400, 'Storage key escapes private storage root.', 'INVALID_STORAGE_KEY');
  }
  return fullPath;
}

function inferMimeType(storageKey: string, explicitMimeType?: string | null): string | null {
  if (explicitMimeType) return explicitMimeType;
  const ext = path.extname(storageKey).toLowerCase();
  return EXT_TO_MIME[ext] ?? null;
}

export async function savePrivateFile(
  category: StorageCategory,
  file: Express.Multer.File
): Promise<StoredFileResult> {
  const ext = MIME_TO_EXT[file.mimetype];
  if (!ext) {
    throw new AppError(
      400,
      `Unsupported file MIME type: ${file.mimetype}`,
      'UNSUPPORTED_FILE_TYPE'
    );
  }

  if (!verifyFileSignature(file.buffer, file.mimetype)) {
    throw new AppError(
      400,
      'Uploaded file content does not match its declared MIME type.',
      'INVALID_FILE_CONTENT'
    );
  }

  const storageKey = `${category}/${crypto.randomUUID()}${ext}`;

  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseAdminClient();
    const { error } = await supabase.storage
      .from(env.supabase.storageBucket)
      .upload(storageKey, file.buffer, {
        contentType: file.mimetype,
        upsert: false,
      });

    if (error) {
      throw new AppError(
        502,
        `Failed to upload file to Supabase Storage: ${error.message}`,
        'STORAGE_UPLOAD_FAILED'
      );
    }
  } else {
    const fullPath = resolveSafePath(storageKey);
    await fsp.mkdir(path.dirname(fullPath), { recursive: true });
    await fsp.writeFile(fullPath, file.buffer);
  }

  return {
    storageKey,
    originalFilename: path.basename(file.originalname || `upload${ext}`).slice(0, 255),
    mimeType: file.mimetype,
    fileSizeBytes: file.size,
  };
}

export async function resolvePrivateFilePath(storageKey: string): Promise<string> {
  const fullPath = resolveSafePath(storageKey);
  try {
    await fsp.access(fullPath);
    return fullPath;
  } catch {
    throw new AppError(404, 'Stored file not found.', 'FILE_NOT_FOUND');
  }
}

export async function downloadPrivateFileBuffer(
  storageKey: string
): Promise<{ buffer: Buffer; mimeType: string | null }> {
  const normalizedKey = normalizeStorageKey(storageKey);

  if (env.storageDriver === 'supabase') {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.storage
      .from(env.supabase.storageBucket)
      .download(normalizedKey);

    if (error || !data) {
      throw new AppError(404, 'Stored file not found.', 'FILE_NOT_FOUND');
    }

    const arrayBuffer = await data.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType: data.type || inferMimeType(normalizedKey),
    };
  }

  const filePath = await resolvePrivateFilePath(normalizedKey);
  const buffer = await fsp.readFile(filePath);
  return {
    buffer,
    mimeType: inferMimeType(normalizedKey),
  };
}

export async function sendPrivateFile(
  res: Response,
  storageKey: string,
  options: SendPrivateFileOptions = {}
): Promise<void> {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (options.privateCache) {
    res.setHeader('Cache-Control', 'private, no-store');
  }

  if (env.storageDriver === 'supabase') {
    const { buffer, mimeType } = await downloadPrivateFileBuffer(storageKey);
    const contentType = inferMimeType(storageKey, options.mimeType ?? mimeType);
    if (contentType) {
      res.setHeader('Content-Type', contentType);
    }
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
    return;
  }

  const filePath = await resolvePrivateFilePath(storageKey);
  const contentType = inferMimeType(storageKey, options.mimeType);
  if (contentType) {
    res.setHeader('Content-Type', contentType);
  }
  res.sendFile(filePath);
}

export async function deletePrivateFileQuietly(storageKey: string): Promise<void> {
  try {
    const normalizedKey = normalizeStorageKey(storageKey);
    if (env.storageDriver === 'supabase') {
      const supabase = getSupabaseAdminClient();
      await supabase.storage.from(env.supabase.storageBucket).remove([normalizedKey]);
      return;
    }

    const fullPath = resolveSafePath(normalizedKey);
    await fsp.unlink(fullPath);
  } catch {
    // Ignore missing files during rollback cleanup
  }
}
