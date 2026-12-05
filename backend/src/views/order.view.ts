import { formatPagination } from './common.view';

export function formatOrderRecord<
  T extends { subtotal: unknown; delivery_fee: unknown; total_amount: unknown },
>(order: T) {
  return {
    ...order,
    subtotal: Number(order.subtotal),
    delivery_fee: Number(order.delivery_fee),
    total_amount: Number(order.total_amount),
  };
}

export function formatOrderItemRecord<
  T extends { unit_price_snapshot: unknown; line_total: unknown },
>(item: T) {
  return {
    ...item,
    unit_price_snapshot: Number(item.unit_price_snapshot),
    line_total: Number(item.line_total),
  };
}

export function formatOrderPaymentRecord<
  T extends { amount_expected: unknown; amount_confirmed?: unknown },
>(payment: T) {
  return {
    ...payment,
    amount_expected: Number(payment.amount_expected),
    ...(payment.amount_confirmed !== undefined
      ? {
          amount_confirmed:
            payment.amount_confirmed !== null ? Number(payment.amount_confirmed) : null,
        }
      : {}),
  };
}

export function formatOrderCreation<
  TOrder extends { subtotal: unknown; delivery_fee: unknown; total_amount: unknown },
  TItem extends { unit_price_snapshot: unknown; line_total: unknown },
  TPayment extends { amount_expected: unknown },
>(data: {
  order: TOrder;
  items: TItem[];
  deliveryRecord: Record<string, unknown> | null;
  payment: TPayment | null;
}) {
  return {
    order: formatOrderRecord(data.order),
    items: data.items.map((item) => formatOrderItemRecord(item)),
    delivery_record: data.deliveryRecord,
    payment: data.payment
      ? {
          ...data.payment,
          amount_expected: Number(data.payment.amount_expected),
        }
      : null,
  };
}

export function formatOrderList<
  TOrder extends { subtotal: unknown; delivery_fee: unknown; total_amount: unknown },
>(orders: TOrder[], page: number, limit: number, total: number) {
  return {
    orders: orders.map((order) => formatOrderRecord(order)),
    pagination: formatPagination(page, limit, total),
  };
}

export function formatOrderDetail<
  TOrder extends { subtotal: unknown; delivery_fee: unknown; total_amount: unknown },
  TItem extends { unit_price_snapshot: unknown; line_total: unknown },
  TPayment extends { amount_expected: unknown; amount_confirmed: unknown },
>(data: {
  order: TOrder;
  items: TItem[];
  statusHistory: Array<Record<string, unknown>>;
  deliveryRecord: Record<string, unknown> | null;
  deliveryAddress: Record<string, unknown> | null;
  payments: TPayment[];
}) {
  return {
    order: formatOrderRecord(data.order),
    items: data.items.map((item) => formatOrderItemRecord(item)),
    status_history: data.statusHistory,
    delivery_record: data.deliveryRecord,
    delivery_address: data.deliveryAddress,
    payments: data.payments.map((payment) => formatOrderPaymentRecord(payment)),
  };
}
