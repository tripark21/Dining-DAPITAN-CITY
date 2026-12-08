import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export type DbPoolMode = 'direct' | 'session' | 'transaction';
export type StorageDriver = 'local' | 'supabase';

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

function detectDbSsl(databaseUrl: string, explicitVal: string | undefined): boolean {
  if (explicitVal !== undefined && explicitVal.trim() !== '') {
    return parseBoolean(explicitVal, false);
  }
  return /supabase\.(co|com)|sslmode=require/i.test(databaseUrl);
}

function detectDbPoolMode(databaseUrl: string, explicitVal: string | undefined): DbPoolMode {
  const normalized = (explicitVal ?? 'auto').trim().toLowerCase();
  if (normalized === 'direct' || normalized === 'session' || normalized === 'transaction') {
    return normalized;
  }
  try {
    const parsed = new URL(databaseUrl);
    if (parsed.port === '6543') return 'transaction';
    if (parsed.hostname.includes('pooler.supabase.com')) return 'session';
  } catch {
    // Fallback to direct if DATABASE_URL cannot be parsed
  }
  return 'direct';
}

function loadOptionalCaCert(rawVal: string | undefined): string | undefined {
  if (!rawVal || rawVal.trim() === '') return undefined;
  const trimmed = rawVal.trim();
  if (trimmed.includes('BEGIN CERTIFICATE')) {
    return trimmed.replace(/\\n/g, '\n');
  }
  const certPath = path.resolve(process.cwd(), trimmed);
  if (fs.existsSync(certPath)) {
    return fs.readFileSync(certPath, 'utf-8');
  }
  return undefined;
}

function detectStorageDriver(
  explicitVal: string | undefined,
  supabaseUrl: string,
  supabaseSecretKey: string
): StorageDriver {
  const normalized = (explicitVal ?? '').trim().toLowerCase();
  if (normalized === 'local' || normalized === 'supabase') {
    return normalized;
  }
  return supabaseUrl && supabaseSecretKey ? 'supabase' : 'local';
}

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/dapitan_dine';
const supabaseUrl = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const supabaseSecretKey = (
  process.env.SUPABASE_SECRET_KEY ??
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  ''
).trim();

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseIntStrict(process.env.PORT, 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? '*',

  databaseUrl,
  dbPoolMax: parseIntStrict(process.env.DB_POOL_MAX, 15),
  dbSsl: detectDbSsl(databaseUrl, process.env.DB_SSL),
  dbPoolMode: detectDbPoolMode(databaseUrl, process.env.DB_POOL_MODE),
  dbCaCert: loadOptionalCaCert(process.env.DB_CA_CERT),

  supabase: {
    url: supabaseUrl,
    secretKey: supabaseSecretKey,
    storageBucket: (process.env.SUPABASE_STORAGE_BUCKET ?? 'dapitan-dine-private').trim(),
  },

  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET ??
    'dev-only-insecure-access-secret-change-in-production',
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET ??
    'dev-only-insecure-refresh-secret-change-in-production',
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
  jwtRefreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
  bcryptRounds: parseIntStrict(process.env.BCRYPT_ROUNDS, 12),

  storageDriver: detectStorageDriver(process.env.STORAGE_DRIVER, supabaseUrl, supabaseSecretKey),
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
    unpaidOrderExpiryMinutes: parseIntStrict(
      process.env.UNPAID_ORDER_EXPIRY_MINUTES,
      30
    ),
    noShowGraceMinutes: parseIntStrict(
      process.env.NO_SHOW_GRACE_MINUTES,
      15
    ),
    enableExpiryScheduler: parseBoolean(process.env.ENABLE_EXPIRY_SCHEDULER, true),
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
  if (env.storageDriver === 'supabase') {
    if (!env.supabase.url || !env.supabase.secretKey) {
      throw new Error(
        'STORAGE_DRIVER=supabase requires SUPABASE_URL and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).'
      );
    }
  }

  if (env.nodeEnv === 'production') {
    if (
      env.jwtAccessSecret.includes('change-in-production') ||
      env.jwtAccessSecret.length < 32
    ) {
      throw new Error(
        'JWT_ACCESS_SECRET must be set to a strong secret (>=32 chars) in production.'
      );
    }
    if (
      env.jwtRefreshSecret.includes('change-in-production') ||
      env.jwtRefreshSecret.length < 32
    ) {
      throw new Error(
        'JWT_REFRESH_SECRET must be set to a strong secret (>=32 chars) in production.'
      );
    }
    if (env.corsOrigin.trim() === '*') {
      throw new Error(
        'CORS_ORIGIN must be explicitly restricted (cannot be "*") in production.'
      );
    }
  }
}
