import { env } from './env';
import { AppError } from '../utils/errors';

export interface OperatingHourRow {
  day_of_week: number;
  opens_at: string;
  closes_at: string;
  is_closed: boolean;
}

export function getPublicPolicies() {
  return {
    timezone: env.policies.timezone,
    reservation: {
      min_duration_minutes: env.policies.minReservationDurationMinutes,
      max_duration_minutes: env.policies.maxReservationDurationMinutes,
      min_advance_booking_minutes: env.policies.minAdvanceBookingMinutes,
      max_advance_booking_days: env.policies.maxAdvanceBookingDays,
      pending_expiry_minutes: env.policies.pendingReservationExpiryMinutes,
      enforce_operating_hours: env.policies.enforceOperatingHours,
    },
    delivery: {
      allowed_cities: env.policies.deliveryAllowedCities,
      allowed_provinces: env.policies.deliveryAllowedProvinces,
      default_delivery_fee: env.policies.defaultDeliveryFee,
    },
  };
}

export function validateReservationWindow(startsAt: Date, endsAt: Date): void {
  const now = Date.now();
  const startMs = startsAt.getTime();
  const endMs = endsAt.getTime();

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new AppError(400, 'Reservation end time must be later than start time.');
  }

  const durationMinutes = (endMs - startMs) / 60000;
  if (durationMinutes < env.policies.minReservationDurationMinutes) {
    throw new AppError(
      400,
      `Reservation duration must be at least ${env.policies.minReservationDurationMinutes} minutes.`
    );
  }
  if (durationMinutes > env.policies.maxReservationDurationMinutes) {
    throw new AppError(
      400,
      `Reservation duration cannot exceed ${env.policies.maxReservationDurationMinutes} minutes.`
    );
  }

  const advanceMinutes = (startMs - now) / 60000;
  if (advanceMinutes < env.policies.minAdvanceBookingMinutes) {
    throw new AppError(
      400,
      `Reservations must be booked at least ${env.policies.minAdvanceBookingMinutes} minutes in advance.`
    );
  }

  const maxAdvanceMs = env.policies.maxAdvanceBookingDays * 24 * 60 * 60 * 1000;
  if (startMs - now > maxAdvanceMs) {
    throw new AppError(
      400,
      `Reservations cannot be booked more than ${env.policies.maxAdvanceBookingDays} days in advance.`
    );
  }
}

function getLocalDayAndMinutes(date: Date, timeZone: string): { dayOfWeek: number; minutes: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const weekdayStr = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const hourStr = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minuteStr = parts.find((p) => p.type === 'minute')?.value ?? '00';

  const dayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };

  const hour = Number.parseInt(hourStr, 10) % 24;
  const minute = Number.parseInt(minuteStr, 10);
  return {
    dayOfWeek: dayMap[weekdayStr] ?? 0,
    minutes: hour * 60 + minute,
  };
}

function parsePgTimeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map((v) => Number.parseInt(v, 10));
  return (h || 0) * 60 + (m || 0);
}

export function validateOperatingHours(
  startsAt: Date,
  endsAt: Date,
  hours: OperatingHourRow[]
): void {
  if (!env.policies.enforceOperatingHours || hours.length === 0) {
    return;
  }

  const startLocal = getLocalDayAndMinutes(startsAt, env.policies.timezone);
  const endLocal = getLocalDayAndMinutes(endsAt, env.policies.timezone);

  const daySchedules = hours.filter((h) => h.day_of_week === startLocal.dayOfWeek);
  if (daySchedules.length === 0) {
    throw new AppError(400, 'Restaurant has no operating hours configured for the selected day.');
  }

  const openSchedules = daySchedules.filter((h) => !h.is_closed);
  if (openSchedules.length === 0) {
    throw new AppError(400, 'Restaurant is closed on the selected day.');
  }

  const isSameDay = startLocal.dayOfWeek === endLocal.dayOfWeek;
  const matchesSlot = openSchedules.some((slot) => {
    const openMin = parsePgTimeToMinutes(slot.opens_at);
    const closeMin = parsePgTimeToMinutes(slot.closes_at);

    if (closeMin > openMin) {
      return isSameDay && startLocal.minutes >= openMin && endLocal.minutes <= closeMin;
    }
    // Overnight slot (e.g., 18:00 to 02:00)
    if (isSameDay) {
      return startLocal.minutes >= openMin && endLocal.minutes >= startLocal.minutes;
    }
    const nextDay = (startLocal.dayOfWeek + 1) % 7;
    return (
      endLocal.dayOfWeek === nextDay &&
      startLocal.minutes >= openMin &&
      endLocal.minutes <= closeMin
    );
  });

  if (!matchesSlot) {
    throw new AppError(400, 'Selected reservation time falls outside restaurant operating hours.');
  }
}

export function validateDeliveryCoverage(city: string, province: string): void {
  const allowedCities = env.policies.deliveryAllowedCities;
  const allowedProvinces = env.policies.deliveryAllowedProvinces;

  if (!allowedCities.includes('*')) {
    const cityOk = allowedCities.some(
      (allowed) => allowed.toLowerCase() === city.trim().toLowerCase()
    );
    if (!cityOk) {
      throw new AppError(
        400,
        `Delivery is currently only available within: ${allowedCities.join(', ')}.`
      );
    }
  }

  if (!allowedProvinces.includes('*')) {
    const provinceOk = allowedProvinces.some(
      (allowed) => allowed.toLowerCase() === province.trim().toLowerCase()
    );
    if (!provinceOk) {
      throw new AppError(
        400,
        `Delivery is currently only available in province(s): ${allowedProvinces.join(', ')}.`
      );
    }
  }
}
