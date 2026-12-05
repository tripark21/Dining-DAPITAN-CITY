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

export function getTodayOperatingSummary(operatingHours = []) {
  if (!Array.isArray(operatingHours) || operatingHours.length === 0) {
    return null;
  }
  const nowManila = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' })
  );
  const dow = nowManila.getDay();
  const today = operatingHours.find((h) => Number(h.day_of_week) === dow);
  if (!today) return null;
  if (today.is_closed) {
    return { isClosed: true, label: `Closed today (${DAY_NAMES[dow]})` };
  }
  return {
    isClosed: false,
    label: `Today: ${formatTimeShort(today.opens_at)} – ${formatTimeShort(today.closes_at)}`,
  };
}

export function toManilaIso(dateStr, timeStr) {
  // Produces explicit +08:00 offset ISO string matching Zod datetime({ offset: true })
  return `${dateStr}T${timeStr.length === 5 ? `${timeStr}:00` : timeStr}+08:00`;
}
