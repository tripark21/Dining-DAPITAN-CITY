import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

function parseBoolean(val: string | undefined, defaultValue: boolean): boolean {
  if (val === undefined || val === '') return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(val.trim().toLowerCase());
}

function parseIntStrict(val: string | undefined, defaultValue: number): number {
  if (val === undefined || val === '') return defaultValue;
  const parsed = Number.parseInt(val, 10);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

function parseFloatStrict(val: string | undefined, defaultValue: number): number {
  if (val === undefined || val === '') return defaultValue;
  const parsed = Number.parseFloat(val);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

function parseList(val: string | undefined, defaultList: string[]): string[] {
  if (val === undefined || val.trim() === '') return defaultList;
  return val
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseIntStrict(process.env.PORT, 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? '*',

  databaseUrl:
    process.env.DATABASE_URL ??
    'postgresql://postgres:postgres@localhost:5432/dapitan_dine',
  dbPoolMax: parseIntStrict(process.env.DB_POOL_MAX, 20),
  dbSsl: parseBoolean(process.env.DB_SSL, false),

  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET ??
    'dev-only-insecure-access-secret-change-in-production',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET ??
    'dev-only-insecure-refresh-secret-change-in-production',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
  bcryptRounds: parseIntStrict(process.env.BCRYPT_ROUNDS, 12),

  storageRoot: path.resolve(process.cwd(), process.env.STORAGE_ROOT ?? './storage'),
  maxUploadSizeBytes: parseIntStrict(process.env.MAX_UPLOAD_SIZE_MB, 10) * 1024 * 1024,

  policies: {
    timezone: process.env.APP_TIMEZONE ?? 'Asia/Manila',
    minReservationDurationMinutes: parseIntStrict(
      process.env.MIN_RESERVATION_DURATION_MINUTES,
      30
    ),
    maxReservationDurationMinutes: parseIntStrict(
      process.env.MAX_RESERVATION_DURATION_MINUTES,
      240
    ),
    minAdvanceBookingMinutes: parseIntStrict(
      process.env.MIN_ADVANCE_BOOKING_MINUTES,
      30
    ),
    maxAdvanceBookingDays: parseIntStrict(
      process.env.MAX_ADVANCE_BOOKING_DAYS,
      60
    ),
    pendingReservationExpiryMinutes: parseIntStrict(
      process.env.PENDING_RESERVATION_EXPIRY_MINUTES,
      60
    ),
    enforceOperatingHours: parseBoolean(process.env.ENFORCE_OPERATING_HOURS, true),
    deliveryAllowedCities: parseList(process.env.DELIVERY_ALLOWED_CITIES, [
      'Dapitan City',
    ]),
    deliveryAllowedProvinces: parseList(process.env.DELIVERY_ALLOWED_PROVINCES, [
      'Zamboanga del Norte',
    ]),
    defaultDeliveryFee: parseFloatStrict(process.env.DEFAULT_DELIVERY_FEE, 50.0),
  },
};

export function validateProductionEnv(): void {
  if (env.nodeEnv === 'production') {
    if (
      env.jwtAccessSecret.includes('change-in-production') ||
      env.jwtAccessSecret.length < 32
    ) {
      throw new Error('JWT_ACCESS_SECRET must be set to a strong secret (>=32 chars) in production.');
    }
    if (
      env.jwtRefreshSecret.includes('change-in-production') ||
      env.jwtRefreshSecret.length < 32
    ) {
      throw new Error('JWT_REFRESH_SECRET must be set to a strong secret (>=32 chars) in production.');
    }
  }
}
