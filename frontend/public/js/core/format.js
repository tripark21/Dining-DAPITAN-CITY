export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

export const ROLE_LABELS = {
  CUSTOMER: 'Customer',
  RESTAURANT_OWNER: 'Restaurant Owner',
  RESTAURANT_MANAGER: 'Restaurant Manager',
  RESTAURANT_STAFF: 'Restaurant Staff',
  SYSTEM_ADMIN: 'System Administrator',
};

export function formatCurrency(amount) {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₱0.00';
  return `₱${num.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}

export function formatDateShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(d);
}

export function formatTimeShort(pgTime) {
  if (!pgTime) return '';
  const [hStr, mStr] = String(pgTime).split(':');
  const h = Number.parseInt(hStr, 10);
  const m = Number.parseInt(mStr, 10) || 0;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function getStatusCategory(status) {
  const s = String(status || '').toUpperCase();
  if (
    [
      'APPROVED',
      'CONFIRMED',
      'COMPLETED',
      'VERIFIED',
      'CASH_RECEIVED',
      'DELIVERED',
      'VISIBLE',
      'ACTIVE',
      'AVAILABLE',
    ].includes(s)
  ) {
    return 'success';
  }
  if (
    [
      'PENDING',
      'AWAITING_VERIFICATION',
      'PREPARING',
      'ASSIGNED',
      'PICKED_UP',
      'UNDER_REVIEW',
      'SUBMITTED',
      'RESUBMISSION_REQUIRED',
      'UNPAID',
    ].includes(s)
  ) {
    return 'warning';
  }
  if (['READY', 'OUT_FOR_DELIVERY', 'REACTIVATED'].includes(s)) {
    return 'info';
  }
  if (
    [
      'REJECTED',
      'CANCELLED',
      'SUSPENDED',
      'NO_SHOW',
      'FAILED',
      'HIDDEN',
      'INACTIVE',
      'UNAVAILABLE',
      'REFUNDED',
    ].includes(s)
  ) {
    return 'danger';
  }
  return 'neutral';
}

export function getStatusBadgeClass(status) {
  return `badge-${getStatusCategory(status)}`;
}

export function getDefaultHomeForRole(role) {
  switch (role) {
    case 'CUSTOMER':
      return '#/customer/dashboard';
    case 'RESTAURANT_OWNER':
      return '#/owner/dashboard';
    case 'RESTAURANT_MANAGER':
      return '#/manager/dashboard';
    case 'RESTAURANT_STAFF':
      return '#/staff/dashboard';
    case 'SYSTEM_ADMIN':
      return '#/admin/dashboard';
    default:
      return '#/restaurants';
  }
}

export function getUserInitials(user) {
  if (!user) return 'U';
  const a = (user.first_name || '').trim().charAt(0);
  const b = (user.last_name || '').trim().charAt(0);
  return (a + b || 'U').toUpperCase();
}

function parseTimeToMinutes(pgTime) {
  const [hStr, mStr] = String(pgTime || '00:00').split(':');
  return (Number.parseInt(hStr, 10) || 0) * 60 + (Number.parseInt(mStr, 10) || 0);
}

function getManilaNowParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Sun';
  const hour = (Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10) || 0) % 24;
  const minute = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10) || 0;
  return { dow: dayMap[weekday] ?? 0, minutes: hour * 60 + minute };
}

export function getTodayOperatingSummary(operatingHours = [], upcomingClosures = []) {
  const now = new Date();
  const nowMs = now.getTime();

  if (Array.isArray(upcomingClosures) && upcomingClosures.length > 0) {
    const activeClosure = upcomingClosures.find((c) => {
      const startMs = Date.parse(c.starts_at);
      const endMs = Date.parse(c.ends_at);
      return Number.isFinite(startMs) && Number.isFinite(endMs) && nowMs >= startMs && nowMs < endMs;
    });
    if (activeClosure) {
      const reason = activeClosure.reason ? String(activeClosure.reason).trim() : '';
      const label = reason ? `Closed now · ${reason}` : 'Closed now (Temporary closure)';
      return { isClosed: true, isOpenNow: false, reason: label, label };
    }
  }

  if (!Array.isArray(operatingHours) || operatingHours.length === 0) {
    return {
      isClosed: true,
      isOpenNow: false,
      reason: 'Operating hours have not been configured yet by this restaurant.',
      label: 'Closed · Hours not set',
    };
  }

  const { dow, minutes } = getManilaNowParts(now);
  const prevDow = (dow + 6) % 7;

  // Handle overnight shifts that started yesterday (e.g. 6:00 PM – 2:00 AM)
  const yesterdayOvernight = operatingHours.find((h) => {
    if (Number(h.day_of_week) !== prevDow || h.is_closed) return false;
    const openMin = parseTimeToMinutes(h.opens_at);
    const closeMin = parseTimeToMinutes(h.closes_at);
    return closeMin < openMin && minutes < closeMin;
  });
  if (yesterdayOvernight) {
    return {
      isClosed: false,
      isOpenNow: true,
      reason: null,
      label: `Open now · Until ${formatTimeShort(yesterdayOvernight.closes_at)}`,
    };
  }

  const todayRows = operatingHours.filter((h) => Number(h.day_of_week) === dow);
  if (todayRows.length === 0) {
    const label = `Closed today (${DAY_NAMES[dow]})`;
    return { isClosed: true, isOpenNow: false, reason: label, label };
  }

  const openRows = todayRows.filter((h) => !h.is_closed);
  if (openRows.length === 0) {
    const label = `Closed today (${DAY_NAMES[dow]})`;
    return { isClosed: true, isOpenNow: false, reason: label, label };
  }

  const activeSlot = openRows.find((slot) => {
    const openMin = parseTimeToMinutes(slot.opens_at);
    const closeMin = parseTimeToMinutes(slot.closes_at);
    if (closeMin > openMin) return minutes >= openMin && minutes < closeMin;
    if (closeMin === openMin) return true;
    return minutes >= openMin;
  });

  if (activeSlot) {
    return {
      isClosed: false,
      isOpenNow: true,
      reason: null,
      label: `Open now · ${formatTimeShort(activeSlot.opens_at)} – ${formatTimeShort(activeSlot.closes_at)}`,
    };
  }

  const primary = openRows[0];
  const openMin = parseTimeToMinutes(primary.opens_at);
  const label =
    minutes < openMin
      ? `Closed now · Opens ${formatTimeShort(primary.opens_at)}`
      : `Closed now · ${formatTimeShort(primary.opens_at)} – ${formatTimeShort(primary.closes_at)}`;
  return { isClosed: true, isOpenNow: false, reason: label, label };
}

export function toManilaIso(dateStr, timeStr) {
  // Produces explicit +08:00 offset ISO string matching Zod datetime({ offset: true })
  return `${dateStr}T${timeStr.length === 5 ? `${timeStr}:00` : timeStr}+08:00`;
}
