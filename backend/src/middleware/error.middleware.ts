import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { AppError } from '../utils/errors';
import { mapPgError } from '../utils/pgError';
import { formatErrorResponse } from '../views/common.view';

export function notFoundHandler(req: Request, res: Response): void {
  res
    .status(404)
    .json(formatErrorResponse('NOT_FOUND', `Route ${req.method} ${req.originalUrl} not found.`));
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res
      .status(err.statusCode)
      .json(formatErrorResponse(err.code, err.message, err.details));
    return;
  }

  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the maximum allowed size.'
        : err.message;
    res.status(400).json(formatErrorResponse('UPLOAD_ERROR', message));
    return;
  }

  const mappedPg = mapPgError(err);
  if (mappedPg) {
    res.status(mappedPg.statusCode).json(formatErrorResponse(mappedPg.code, mappedPg.message));
    return;
  }

  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json(formatErrorResponse('INVALID_JSON', 'Malformed JSON request body.'));
    return;
  }

  console.error('[Unhandled Error]', err);
  res
    .status(500)
    .json(formatErrorResponse('INTERNAL_SERVER_ERROR', 'An unexpected internal error occurred.'));
}
