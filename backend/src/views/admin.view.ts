import { formatPagination } from './common.view';

export function sanitizeAuditJson(
  data: Record<string, unknown> | null
): Record<string, unknown> | null {
  if (!data || typeof data !== 'object') return data;
  if ('password_hash' in data) {
    return { ...data, password_hash: '[REDACTED]' };
  }
  return data;
}

export function formatAdminUsers(
  users: Array<Record<string, unknown>>,
  page: number,
  limit: number,
  total: number
) {
  return {
    users,
    pagination: formatPagination(page, limit, total),
  };
}

export function formatAdminVerifications<
  T extends { identity_document_id?: string | null },
>(verifications: T[], page: number, limit: number, total: number) {
  return {
    verifications: verifications.map((v) => ({
      ...v,
      document_download_url: v.identity_document_id
        ? `/api/v1/verifications/documents/${v.identity_document_id}/file`
        : null,
    })),
    pagination: formatPagination(page, limit, total),
  };
}

export function formatAdminRestaurants(
  restaurants: Array<Record<string, unknown>>,
  page: number,
  limit: number,
  total: number
) {
  return {
    restaurants,
    pagination: formatPagination(page, limit, total),
  };
}

export function formatEmergencyCancel(target: string, record: Record<string, unknown>) {
  return {
    target,
    record,
  };
}

export function formatExpiredReservations(
  expiryMinutes: number,
  expiredRows: Array<{ reservation_id: string }>
) {
  return {
    policy_expiry_minutes: expiryMinutes,
    expired_count: expiredRows.length,
    expired_reservation_ids: expiredRows.map((r) => r.reservation_id),
  };
}

export function formatAuditLogList<
  T extends {
    old_data: Record<string, unknown> | null;
    new_data: Record<string, unknown> | null;
  },
>(rows: T[], page: number, limit: number, total: number) {
  return {
    audit_logs: rows.map((row) => ({
      ...row,
      old_data: sanitizeAuditJson(row.old_data),
      new_data: sanitizeAuditJson(row.new_data),
    })),
    pagination: formatPagination(page, limit, total),
  };
}
