import { formatPagination } from './common.view';

export function formatReservation(reservation: Record<string, unknown>) {
  return { reservation };
}

export function formatReservationList(
  reservations: Array<Record<string, unknown>>,
  page: number,
  limit: number,
  total: number
) {
  return {
    reservations,
    pagination: formatPagination(page, limit, total),
  };
}

export function formatReservationDetail(
  reservation: Record<string, unknown>,
  statusHistory: Array<Record<string, unknown>>,
  dineInOrders: Array<Record<string, unknown>>
) {
  return {
    reservation,
    status_history: statusHistory,
    dine_in_orders: dineInOrders,
  };
}
