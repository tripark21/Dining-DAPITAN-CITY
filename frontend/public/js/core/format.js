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

export function formatTimeShort(pgTime) {
  if (!pgTime) return '';
  const [hStr, mStr] = String(pgTime).split(':');
  const h = Number.parseInt(hStr, 10);
  const m = Number.parseInt(mStr, 10) || 0;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function getStatusBadgeClass(status) {
  const s = String(status || '').toUpperCase();
  if (['APPROVED', 'CONFIRMED', 'COMPLETED', 'VERIFIED', 'CASH_RECEIVED', 'DELIVERED', 'VISIBLE', 'ACTIVE'].includes(s)) {
    return 'badge-success';
  }
  if (['PENDING', 'AWAITING_VERIFICATION', 'PREPARING', 'ASSIGNED', 'PICKED_UP', 'UNDER_REVIEW', 'SUBMITTED', 'RESUBMISSION_REQUIRED'].includes(s)) {
    return 'badge-warning';
  }
  if (['READY', 'OUT_FOR_DELIVERY', 'REACTIVATED'].includes(s)) {
    return 'badge-info';
  }
  if (['REJECTED', 'CANCELLED', 'SUSPENDED', 'NO_SHOW', 'FAILED', 'HIDDEN', 'INACTIVE'].includes(s)) {
    return 'badge-danger';
  }
  return 'badge-neutral';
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

export function toManilaIso(dateStr, timeStr) {
  // Produces explicit +08:00 offset ISO string matching Zod datetime({ offset: true })
  return `${dateStr}T${timeStr.length === 5 ? `${timeStr}:00` : timeStr}+08:00`;
}
