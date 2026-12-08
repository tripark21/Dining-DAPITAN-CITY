import { PoolClient } from 'pg';
import { query } from '../db/pool';
import { FulfillmentType, OrderStatus, OrderType } from '../types/domain';
import { ListOrdersQuery, UpdateDeliveryInput } from '../validators/order.validator';

export interface OrderMonetaryRow {
  subtotal: string | number;
  delivery_fee: string | number;
  total_amount: string | number;
  [key: string]: unknown;
}

export interface OrderItemMonetaryRow {
  unit_price_snapshot: string | number;
  line_total: string | number;
  [key: string]: unknown;
}

export const OrderModel = {
  async callCreateOrder(
    client: PoolClient,
    input: {
      customerId: string;
      restaurantId: string;
      orderType: OrderType;
      fulfillment: FulfillmentType;
      reservationId: string | null;
      deliveryAddressId: string | null;
      deliveryFee: number;
      customerNotes: string | null;
    }
  ): Promise<string | null> {
    const callRes = await client.query<{ p_order_id: string }>(
      `CALL dapitan_dine.sp_create_order(
         $1::uuid, $2::uuid, $3::dapitan_dine.order_type, $4::dapitan_dine.fulfillment_type,
         $5::uuid, $6::uuid, $7::numeric, $8::text, NULL
       )`,
      [
        input.customerId,
        input.restaurantId,
        input.orderType,
        input.fulfillment,
        input.reservationId,
        input.deliveryAddressId,
        input.deliveryFee,
        input.customerNotes,
      ]
    );
    return callRes.rows[0]?.p_order_id ?? null;
  },

  async insertOrderItem(
    client: PoolClient,
    input: {
      orderId: string;
      menuItemId: string;
      quantity: number;
      specialInstructions: string | null;
    }
  ) {
    const itemRes = await client.query<OrderItemMonetaryRow>(
      `INSERT INTO order_items
         (order_id, menu_item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total, special_instructions)
       VALUES ($1, $2, '', 0, $3, 0, $4)
       RETURNING *`,
      [input.orderId, input.menuItemId, input.quantity, input.specialInstructions]
    );
    return itemRes.rows[0];
  },

  async findById(client: PoolClient, orderId: string) {
    const res = await client.query<OrderMonetaryRow>(`SELECT * FROM orders WHERE order_id = $1`, [
      orderId,
    ]);
    return res.rows[0] ?? null;
  },

  async insertDeliveryRecord(client: PoolClient, orderId: string, restaurantId: string) {
    const delRes = await client.query(
      `INSERT INTO delivery_records (order_id, restaurant_id, status)
       VALUES ($1, $2, 'PENDING')
       RETURNING *`,
      [orderId, restaurantId]
    );
    return delRes.rows[0];
  },

  async listByCustomer(customerId: string, q: ListOrdersQuery) {
    const params: unknown[] = [customerId];
    const conditions: string[] = ['v.customer_id = $1'];

    if (q.status) {
      params.push(q.status);
      conditions.push(`v.status = $${params.length}`);
    }
    if (q.order_type) {
      params.push(q.order_type);
      conditions.push(`v.order_type = $${params.length}`);
    }
    if (q.fulfillment) {
      params.push(q.fulfillment);
      conditions.push(`v.fulfillment = $${params.length}`);
    }

    const offset = (q.page - 1) * q.limit;
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM vw_restaurant_orders v WHERE ${conditions.join(' AND ')}`,
      params
    );

    const listRes = await query<OrderMonetaryRow>(
      `SELECT v.*, o.reservation_id, o.delivery_address_id, o.customer_notes, o.cancellation_reason,
              o.confirmed_at, o.completed_at
       FROM vw_restaurant_orders v
       JOIN orders o ON o.order_id = v.order_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, offset]
    );

    return {
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async listByRestaurant(restaurantId: string, q: ListOrdersQuery) {
    const params: unknown[] = [restaurantId];
    const conditions: string[] = ['v.restaurant_id = $1'];

    if (q.status) {
      params.push(q.status);
      conditions.push(`v.status = $${params.length}`);
    }
    if (q.order_type) {
      params.push(q.order_type);
      conditions.push(`v.order_type = $${params.length}`);
    }
    if (q.fulfillment) {
      params.push(q.fulfillment);
      conditions.push(`v.fulfillment = $${params.length}`);
    }

    const offset = (q.page - 1) * q.limit;
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM vw_restaurant_orders v WHERE ${conditions.join(' AND ')}`,
      params
    );

    const listRes = await query<OrderMonetaryRow>(
      `SELECT v.*, o.reservation_id, o.delivery_address_id, o.customer_notes, o.cancellation_reason,
              o.confirmed_by, o.confirmed_at, o.completed_at
       FROM vw_restaurant_orders v
       JOIN orders o ON o.order_id = v.order_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, offset]
    );

    return {
      rows: listRes.rows,
      total: Number(countRes.rows[0]?.total ?? 0),
    };
  },

  async findDetailViewById(orderId: string) {
    const orderRes = await query<
      OrderMonetaryRow & {
        customer_id: string;
        restaurant_id: string;
        delivery_address_id: string | null;
        delivery_address_snapshot?: Record<string, unknown> | null;
      }
    >(
      `SELECT o.*, v.restaurant_name, v.customer_name
       FROM orders o
       JOIN vw_restaurant_orders v ON v.order_id = o.order_id
       WHERE o.order_id = $1`,
      [orderId]
    );
    return orderRes.rows[0] ?? null;
  },

  async findOrderItems(orderId: string) {
    const res = await query<OrderItemMonetaryRow>(
      `SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at ASC`,
      [orderId]
    );
    return res.rows;
  },

  async findStatusHistory(orderId: string) {
    const res = await query(
      `SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY changed_at ASC`,
      [orderId]
    );
    return res.rows;
  },

  async findDeliveryRecord(orderId: string) {
    const res = await query(`SELECT * FROM delivery_records WHERE order_id = $1`, [orderId]);
    return res.rows[0] ?? null;
  },

  async callCustomerCancel(
    client: PoolClient,
    orderId: string,
    customerId: string,
    reason: string
  ): Promise<void> {
    await client.query(
      `CALL dapitan_dine.sp_customer_cancel_order($1::uuid, $2::uuid, $3::text)`,
      [orderId, customerId, reason]
    );
  },

  async findForUpdate(client: PoolClient, orderId: string) {
    const curRes = await client.query<{
      order_id: string;
      order_number: string;
      restaurant_id: string;
      customer_id: string;
      fulfillment: FulfillmentType;
      status: OrderStatus;
    }>(
      `SELECT order_id, order_number, restaurant_id, customer_id, fulfillment, status
       FROM orders WHERE order_id = $1 FOR UPDATE`,
      [orderId]
    );
    return curRes.rows[0] ?? null;
  },

  async updateStatus(
    client: PoolClient,
    input: {
      orderId: string;
      status: OrderStatus;
      staffUserId: string;
      reason: string | null;
    }
  ) {
    const updRes = await client.query<OrderMonetaryRow>(
      `UPDATE orders
       SET status = $1::order_status,
           confirmed_by = CASE WHEN $1 = 'CONFIRMED' THEN $2::uuid ELSE confirmed_by END,
           confirmed_at = CASE WHEN $1 = 'CONFIRMED' THEN now() ELSE confirmed_at END,
           completed_at = CASE WHEN $1 = 'COMPLETED' THEN now() ELSE completed_at END,
           cancellation_reason = CASE WHEN $1 = 'REJECTED' THEN $3 ELSE cancellation_reason END,
           updated_at = now()
       WHERE order_id = $4
       RETURNING *`,
      [input.status, input.staffUserId, input.reason, input.orderId]
    );
    return updRes.rows[0];
  },

  async findDeliveryOrderInfo(client: PoolClient, orderId: string) {
    const ordRes = await client.query<{
      order_id: string;
      order_number: string;
      restaurant_id: string;
      customer_id: string;
      fulfillment: FulfillmentType;
      status: OrderStatus;
    }>(
      `SELECT order_id, order_number, restaurant_id, customer_id, fulfillment, status
       FROM orders WHERE order_id = $1 FOR UPDATE`,
      [orderId]
    );
    return ordRes.rows[0] ?? null;
  },

  async findDeliveryRecordForUpdate(client: PoolClient, orderId: string) {
    const res = await client.query<{
      delivery_record_id: string;
      order_id: string;
      delivery_person_name: string | null;
      delivery_person_mobile: string | null;
      status: string;
    }>(
      `SELECT delivery_record_id, order_id, delivery_person_name, delivery_person_mobile, status
       FROM delivery_records WHERE order_id = $1 FOR UPDATE`,
      [orderId]
    );
    return res.rows[0] ?? null;
  },

  async cancelPendingDineInByReservationAsCustomer(
    client: PoolClient,
    reservationId: string,
    customerId: string,
    reason: string
  ) {
    const res = await client.query<{
      order_id: string;
      order_number: string;
      restaurant_id: string;
      customer_id: string;
    }>(
      `UPDATE orders
       SET status = 'CANCELLED',
           cancelled_by = $2,
           cancelled_at = now(),
           cancellation_reason = $3,
           updated_at = now()
       WHERE reservation_id = $1
         AND customer_id = $2
         AND order_type = 'DINE_IN'
         AND status = 'PENDING'
       RETURNING order_id, order_number, restaurant_id, customer_id`,
      [reservationId, customerId, reason]
    );
    return res.rows;
  },

  async rejectPendingDineInByReservation(
    client: PoolClient,
    reservationId: string,
    reason: string
  ) {
    const res = await client.query<{
      order_id: string;
      order_number: string;
      restaurant_id: string;
      customer_id: string;
    }>(
      `UPDATE orders
       SET status = 'REJECTED',
           cancellation_reason = $2,
           updated_at = now()
       WHERE reservation_id = $1
         AND order_type = 'DINE_IN'
         AND status = 'PENDING'
       RETURNING order_id, order_number, restaurant_id, customer_id`,
      [reservationId, reason]
    );
    return res.rows;
  },

  async adminCancelActiveDineInByReservation(
    client: PoolClient,
    reservationId: string,
    adminId: string,
    reason: string
  ) {
    const res = await client.query<{
      order_id: string;
      order_number: string;
      restaurant_id: string;
      customer_id: string;
    }>(
      `UPDATE orders
       SET status = 'CANCELLED',
           cancelled_by = $2,
           cancelled_at = now(),
           cancellation_reason = 'Linked reservation cancelled',
           admin_intervened_by = $2,
           admin_intervened_at = now(),
           admin_intervention_reason = $3,
           updated_at = now()
       WHERE reservation_id = $1
         AND order_type = 'DINE_IN'
         AND status IN ('PENDING', 'CONFIRMED', 'PREPARING', 'READY')
       RETURNING order_id, order_number, restaurant_id, customer_id`,
      [reservationId, adminId, reason]
    );
    return res.rows;
  },

  async findActiveNonPendingDineInByReservation(client: PoolClient, reservationId: string) {
    const res = await client.query<{
      order_id: string;
      order_number: string;
      status: OrderStatus;
      customer_id: string;
      restaurant_id: string;
    }>(
      `SELECT order_id, order_number, status, customer_id, restaurant_id
       FROM orders
       WHERE reservation_id = $1
         AND order_type = 'DINE_IN'
         AND status IN ('CONFIRMED', 'PREPARING', 'READY')`,
      [reservationId]
    );
    return res.rows;
  },

  async expireUnpaidOnlineOrders(
    client: PoolClient,
    adminId: string,
    expiryMinutes: number
  ) {
    const res = await client.query<{
      order_id: string;
      order_number: string;
      customer_id: string;
      restaurant_id: string;
    }>(
      `UPDATE orders o
       SET status = 'CANCELLED',
           cancelled_by = $1,
           cancelled_at = now(),
           cancellation_reason = 'Unpaid online order expired past payment proof upload window',
           admin_intervened_by = $1,
           admin_intervened_at = now(),
           admin_intervention_reason = $2,
           updated_at = now()
       WHERE o.status = 'PENDING'
         AND o.created_at < now() - ($3::int * interval '1 minute')
         AND EXISTS (
           SELECT 1
           FROM payments p
           WHERE p.order_id = o.order_id
             AND p.method_type = 'ONLINE'
             AND p.status = 'UNPAID'
         )
         AND NOT EXISTS (
           SELECT 1
           FROM payments p2
           WHERE p2.order_id = o.order_id
             AND p2.status IN ('AWAITING_VERIFICATION', 'VERIFIED', 'CASH_RECEIVED')
         )
       RETURNING o.order_id, o.order_number, o.customer_id, o.restaurant_id`,
      [
        adminId,
        `Automated expiry of unpaid online order with no payment proof after ${expiryMinutes} minutes`,
        expiryMinutes,
      ]
    );
    return res.rows;
  },

  async updateDeliveryRecord(
    client: PoolClient,
    orderId: string,
    staffUserId: string,
    input: UpdateDeliveryInput
  ) {
    const updRes = await client.query(
      `UPDATE delivery_records
       SET delivery_person_name = COALESCE($1, delivery_person_name),
           delivery_person_mobile = COALESCE($2, delivery_person_mobile),
           status = COALESCE($3, status),
           delivery_notes = COALESCE($4, delivery_notes),
           assigned_at = CASE WHEN $3 = 'ASSIGNED' THEN COALESCE(assigned_at, now()) ELSE assigned_at END,
           picked_up_at = CASE WHEN $3 = 'PICKED_UP' THEN COALESCE(picked_up_at, now()) ELSE picked_up_at END,
           delivered_at = CASE WHEN $3 = 'DELIVERED' THEN COALESCE(delivered_at, now()) ELSE delivered_at END,
           updated_by = $5
       WHERE order_id = $6
       RETURNING *`,
      [
        input.delivery_person_name ?? null,
        input.delivery_person_mobile ?? null,
        input.status ?? null,
        input.delivery_notes ?? null,
        staffUserId,
        orderId,
      ]
    );
    return updRes.rows[0] ?? null;
  },
};
