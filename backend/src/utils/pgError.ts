import { DatabaseError } from 'pg';
import { AppError } from './errors';

export function mapPgError(err: unknown): AppError | null {
  if (!(err instanceof DatabaseError) && !(typeof err === 'object' && err !== null && 'code' in err)) {
    return null;
  }

  const pgErr = err as DatabaseError;
  const code = pgErr.code;
  const message = pgErr.message ?? 'Database error occurred.';

  switch (code) {
    case '23505': {
      // unique_violation
      if (pgErr.constraint === 'uq_users_email') {
        return new AppError(409, 'Email address is already registered.', 'CONFLICT');
      }
      if (pgErr.constraint === 'uq_users_mobile') {
        return new AppError(409, 'Mobile number is already registered.', 'CONFLICT');
      }
      if (pgErr.constraint === 'uq_payment_reference') {
        return new AppError(
          409,
          'Payment reference number has already been used for this restaurant.',
          'CONFLICT'
        );
      }
      if (pgErr.constraint === 'uq_rest_review_reservation' || pgErr.constraint === 'uq_rest_review_order') {
        return new AppError(409, 'A review has already been submitted for this booking or order.', 'CONFLICT');
      }
      if (pgErr.constraint?.includes('food_reviews_order_item_id')) {
        return new AppError(409, 'A review has already been submitted for this order item.', 'CONFLICT');
      }
      return new AppError(409, 'A record with these unique details already exists.', 'CONFLICT');
    }
    case '23P01': {
      // exclusion_violation (e.g., overlapping table reservation)
      return new AppError(
        409,
        'Selected table is already reserved for the requested time window.',
        'RESERVATION_CONFLICT'
      );
    }
    case '23503': {
      // foreign_key_violation
      return new AppError(400, 'Referenced record does not exist or cannot be modified.', 'FOREIGN_KEY_VIOLATION');
    }
    case '23514': {
      // check_violation
      return new AppError(400, `Data integrity rule violated: ${pgErr.constraint ?? 'check constraint'}.`, 'CHECK_VIOLATION');
    }
    case '22P02': {
      // invalid_text_representation (bad UUID, bad enum, etc.)
      return new AppError(400, 'Invalid identifier or value format.', 'INVALID_INPUT');
    }
    case 'P0001': {
      // raise_exception from triggers & stored procedures
      const lower = message.toLowerCase();
      if (
        lower.includes('already reserved') ||
        lower.includes('already reviewed')
      ) {
        return new AppError(409, message, 'CONFLICT');
      }
      if (
        lower.includes('not active') ||
        lower.includes('authorized member') ||
        lower.includes('system administrator required') ||
        lower.includes('only the customer may cancel') ||
        lower.includes('verification must be approved')
      ) {
        return new AppError(403, message, 'FORBIDDEN');
      }
      if (lower.includes('not found')) {
        return new AppError(404, message, 'NOT_FOUND');
      }
      return new AppError(400, message, 'BUSINESS_RULE_VIOLATION');
    }
    default:
      return null;
  }
}
