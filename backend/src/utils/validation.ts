import { z } from 'zod';
import { AppError } from './errors';

export const uuidSchema = z.string().uuid('Must be a valid UUID');

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export function parseUuidParam(value: string | undefined, label = 'ID'): string {
  const result = uuidSchema.safeParse(value);
  if (!result.success) {
    throw new AppError(400, `Invalid ${label}: must be a valid UUID.`, 'INVALID_UUID');
  }
  return result.data;
}

export function parseBody<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AppError(
      400,
      'Validation failed.',
      'VALIDATION_ERROR',
      result.error.flatten()
    );
  }
  return result.data;
}

export function parseQuery<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AppError(
      400,
      'Invalid query parameters.',
      'VALIDATION_ERROR',
      result.error.flatten()
    );
  }
  return result.data;
}
