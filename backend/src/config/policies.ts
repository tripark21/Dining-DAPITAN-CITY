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
      no_show_grace_minutes: env.policies.noShowGraceMinutes,
      enforce_operating_hours: env.policies.enforceOperatingHours,
    },
    order: {
      unpaid_online_expiry_minutes: env.policies.unpaidOrderExpiryMinutes,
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
  if (!env.policies.enforceOperatingHours) {
    return;
  }
  if (hours.length === 0) {
    throw new AppError(
      400,
      'Restaurant has not configured its operating hours yet.',
      'RESTAURANT_CLOSED'
    );
  }

  const startLocal = getLocalDayAndMinutes(startsAt, env.policies.timezone);
  const endLocal = getLocalDayAndMinutes(endsAt, env.policies.timezone);
  const isSameDay = startLocal.dayOfWeek === endLocal.dayOfWeek;

  // Allow reservations inside an overnight slot that started on the previous day (e.g., 18:00–02:00)
  if (isSameDay) {
    const prevDay = (startLocal.dayOfWeek + 6) % 7;
    const matchesPrevOvernight = hours.some((slot) => {
      if (slot.day_of_week !== prevDay || slot.is_closed) return false;
      const openMin = parsePgTimeToMinutes(slot.opens_at);
      const closeMin = parsePgTimeToMinutes(slot.closes_at);
      return closeMin < openMin && endLocal.minutes <= closeMin && endLocal.minutes >= startLocal.minutes;
    });
    if (matchesPrevOvernight) {
      return;
    }
  }

  const daySchedules = hours.filter((h) => h.day_of_week === startLocal.dayOfWeek);
  if (daySchedules.length === 0) {
    throw new AppError(
      400,
      'Restaurant has no operating hours configured for the selected day.',
      'RESTAURANT_CLOSED'
    );
  }

  const openSchedules = daySchedules.filter((h) => !h.is_closed);
  if (openSchedules.length === 0) {
    throw new AppError(400, 'Restaurant is closed on the selected day.', 'RESTAURANT_CLOSED');
  }

  const matchesSlot = openSchedules.some((slot) => {
    const openMin = parsePgTimeToMinutes(slot.opens_at);
    const closeMin = parsePgTimeToMinutes(slot.closes_at);

    if (closeMin > openMin) {
      return isSameDay && startLocal.minutes >= openMin && endLocal.minutes <= closeMin;
    }
    if (closeMin === openMin) {
      return isSameDay;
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
    throw new AppError(
      400,
      'Selected reservation time falls outside restaurant operating hours.',
      'RESTAURANT_CLOSED'
    );
  }
}

export interface OpenStatusResult {
  isOpen: boolean;
  reason: string | null;
}

export function evaluateRestaurantOpenAt(now: Date, hours: OperatingHourRow[]): OpenStatusResult {
  if (!env.policies.enforceOperatingHours) {
    return { isOpen: true, reason: null };
  }
  if (hours.length === 0) {
    return {
      isOpen: false,
      reason: 'Restaurant has not configured operating hours yet.',
    };
  }

  const nowLocal = getLocalDayAndMinutes(now, env.policies.timezone);
  const prevDay = (nowLocal.dayOfWeek + 6) % 7;

  // Check if currently inside an overnight slot that started yesterday (e.g., 18:00–02:00)
  const inOvernightFromYesterday = hours.some((slot) => {
    if (slot.day_of_week !== prevDay || slot.is_closed) return false;
    const openMin = parsePgTimeToMinutes(slot.opens_at);
    const closeMin = parsePgTimeToMinutes(slot.closes_at);
    return closeMin < openMin && nowLocal.minutes < closeMin;
  });
  if (inOvernightFromYesterday) {
    return { isOpen: true, reason: null };
  }

  const daySchedules = hours.filter((h) => h.day_of_week === nowLocal.dayOfWeek);
  if (daySchedules.length === 0) {
    return { isOpen: false, reason: 'Restaurant has no operating hours configured for today.' };
  }

  const openSchedules = daySchedules.filter((h) => !h.is_closed);
  if (openSchedules.length === 0) {
    return { isOpen: false, reason: 'Restaurant is closed today.' };
  }

  const isOpenNow = openSchedules.some((slot) => {
    const openMin = parsePgTimeToMinutes(slot.opens_at);
    const closeMin = parsePgTimeToMinutes(slot.closes_at);
    if (closeMin > openMin) {
      return nowLocal.minutes >= openMin && nowLocal.minutes < closeMin;
    }
    if (closeMin === openMin) {
      return true;
    }
    // Overnight slot starting today (e.g., 18:00 to 02:00 next day)
    return nowLocal.minutes >= openMin;
  });

  if (!isOpenNow) {
    return {
      isOpen: false,
      reason: 'Restaurant is currently closed (outside operating hours).',
    };
  }

  return { isOpen: true, reason: null };
}

export function validateRestaurantOpenForOrder(now: Date, hours: OperatingHourRow[]): void {
  const status = evaluateRestaurantOpenAt(now, hours);
  if (!status.isOpen) {
    throw new AppError(
      400,
      status.reason || 'Restaurant is currently closed and not accepting orders.',
      'RESTAURANT_CLOSED'
    );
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
