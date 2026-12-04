import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { validateDeliveryCoverage } from '../config/policies';
import { query, withTransaction } from '../db/pool';
import {
  authenticate,
  findActiveRestaurantMembership,
  requireRestaurantMember,
  requireRole,
} from '../middleware/auth.middleware';
import { createNotification, notifyRestaurantMembers } from '../services/notification.service';
import { FulfillmentType, OrderStatus } from '../types/domain';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { paginationSchema, parseBody, parseQuery, parseUuidParam } from '../utils/validation';

const router = Router();

const orderItemInputSchema = z.object({
  menu_item_id: z.string().uuid(),
  quantity: z.number().int().positive().max(100),
  special_instructions: z.string().trim().max(500).optional().nullable(),
});

const createOrderSchema = z.object({
  restaurant_id: z.string().uuid(),
  order_type: z.enum(['DINE_IN', 'TAKEOUT']),
  fulfillment: z.enum(['DINE_IN', 'PICKUP', 'DELIVERY']),
  reservation_id: z.string().uuid().optional().nullable(),
  delivery_address_id: z.string().uuid().optional().nullable(),
  customer_notes: z.string().trim().max(1000).optional().nullable(),
  items: z.array(orderItemInputSchema).min(1, 'Order must contain at least one item.').max(100),
  payment_method_type: z.enum(['CASH', 'ONLINE']).optional(),
  restaurant_payment_method_id: z.string().uuid().optional().nullable(),
});

const cancelOrderSchema = z.object({
  reason: z.string().trim().min(3, 'Please provide a cancellation reason.').max(500),
});

const staffOrderStatusSchema = z.object({
  status: z.enum([
    'CONFIRMED',
    'REJECTED',
    'PREPARING',
    'READY',
    'OUT_FOR_DELIVERY',
    'COMPLETED',
  ]),
  reason: z.string().trim().max(500).optional().nullable(),
});

const updateDeliverySchema = z.object({
  delivery_person_name: z.string().trim().max(180).optional().nullable(),
  delivery_person_mobile: z.string().trim().max(30).optional().nullable(),
  status: z.enum(['PENDING', 'ASSIGNED', 'PICKED_UP', 'DELIVERED', 'FAILED']).optional(),
  delivery_notes: z.string().trim().max(1000).optional().nullable(),
});

const listOrdersQuery = paginationSchema.extend({
  status: z
    .enum([
      'PENDING',
      'CONFIRMED',
      'PREPARING',
      'READY',
      'OUT_FOR_DELIVERY',
      'COMPLETED',
      'REJECTED',
      'CANCELLED',
    ])
    .optional(),
  order_type: z.enum(['DINE_IN', 'TAKEOUT']).optional(),
  fulfillment: z.enum(['DINE_IN', 'PICKUP', 'DELIVERY']).optional(),
});

function getAllowedNextOrderStatuses(
  current: OrderStatus,
  fulfillment: FulfillmentType
): OrderStatus[] {
  switch (current) {
    case 'PENDING':
      return ['CONFIRMED', 'REJECTED'];
    case 'CONFIRMED':
      return ['PREPARING'];
    case 'PREPARING':
      return ['READY'];
    case 'READY':
      return fulfillment === 'DELIVERY' ? ['OUT_FOR_DELIVERY'] : ['COMPLETED'];
    case 'OUT_FOR_DELIVERY':
      return ['COMPLETED'];
    default:
      return [];
  }
}

// Create order atomically via sp_create_order + order_items (triggers price snapshot & totals)
router.post(
  '/',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const body = parseBody(createOrderSchema, req.body);
    const customerId = req.user!.userId;

    if (body.payment_method_type === 'ONLINE' && !body.restaurant_payment_method_id) {
      throw new AppError(400, 'restaurant_payment_method_id is required when payment_method_type is ONLINE.');
    }
    if (body.payment_method_type === 'CASH' && body.restaurant_payment_method_id) {
      throw new AppError(400, 'restaurant_payment_method_id must be omitted for CASH payments.');
    }

    const created = await withTransaction(customerId, async (client) => {
      let deliveryFee = 0;

      if (body.fulfillment === 'DELIVERY') {
        if (!body.delivery_address_id) {
          throw new AppError(400, 'delivery_address_id is required for DELIVERY orders.');
        }
        const addrRes = await client.query<{ city: string; province: string }>(
          `SELECT city, province FROM delivery_addresses
           WHERE delivery_address_id = $1 AND customer_id = $2`,
          [body.delivery_address_id, customerId]
        );
        const addr = addrRes.rows[0];
        if (!addr) {
          throw new AppError(400, 'Delivery address not found or does not belong to this customer.');
        }
        validateDeliveryCoverage(addr.city, addr.province);
        deliveryFee = env.policies.defaultDeliveryFee;
      }

      // Invoke PostgreSQL stored procedure sp_create_order
      const callRes = await client.query<{ p_order_id: string }>(
        `CALL dapitan_dine.sp_create_order(
           $1::uuid, $2::uuid, $3::dapitan_dine.order_type, $4::dapitan_dine.fulfillment_type,
           $5::uuid, $6::uuid, $7::numeric, $8::text, NULL
         )`,
        [
          customerId,
          body.restaurant_id,
          body.order_type,
          body.fulfillment,
          body.reservation_id ?? null,
          body.delivery_address_id ?? null,
          deliveryFee,
          body.customer_notes ?? null,
        ]
      );

      const orderId = callRes.rows[0]?.p_order_id;
      if (!orderId) {
        throw new AppError(500, 'Failed to create order.', 'INTERNAL_ERROR');
      }

      // Insert order items (trg_snapshot_order_item snapshots live price & item_name,
      // trg_recalculate_order_totals recalculates subtotal & total_amount)
      const insertedItems = [];
      for (const item of body.items) {
        const itemRes = await client.query(
          `INSERT INTO order_items
             (order_id, menu_item_id, item_name_snapshot, unit_price_snapshot, quantity, line_total, special_instructions)
           VALUES ($1, $2, '', 0, $3, 0, $4)
           RETURNING *`,
          [orderId, item.menu_item_id, item.quantity, item.special_instructions ?? null]
        );
        insertedItems.push({
          ...itemRes.rows[0],
          unit_price_snapshot: Number(itemRes.rows[0].unit_price_snapshot),
          line_total: Number(itemRes.rows[0].line_total),
        });
      }

      // Re-fetch order with trigger-computed subtotal & total_amount
      const orderRes = await client.query(`SELECT * FROM orders WHERE order_id = $1`, [orderId]);
      const order = orderRes.rows[0];

      let deliveryRecord = null;
      if (body.fulfillment === 'DELIVERY') {
        const delRes = await client.query(
          `INSERT INTO delivery_records (order_id, restaurant_id, status)
           VALUES ($1, $2, 'PENDING')
           RETURNING *`,
          [orderId, body.restaurant_id]
        );
        deliveryRecord = delRes.rows[0];
      }

      let payment = null;
      if (body.payment_method_type) {
        const payRes = await client.query(
          `INSERT INTO payments
             (order_id, restaurant_id, restaurant_payment_method_id, method_type, amount_expected, status)
           VALUES ($1, $2, $3, $4::payment_method_type, $5, 'UNPAID')
           RETURNING *`,
          [
            orderId,
            body.restaurant_id,
            body.payment_method_type === 'ONLINE' ? body.restaurant_payment_method_id : null,
            body.payment_method_type,
            order.total_amount,
          ]
        );
        payment = {
          ...payRes.rows[0],
          amount_expected: Number(payRes.rows[0].amount_expected),
        };
      }

      await notifyRestaurantMembers(client, body.restaurant_id, {
        title: `New ${body.order_type} Order #${order.order_number}`,
        message: `${req.user!.firstName} ${req.user!.lastName} placed order #${order.order_number} (${body.fulfillment}) totaling PHP ${order.total_amount}.`,
        notificationType: 'ORDER_CREATED',
        relatedEntityType: 'ORDER',
        relatedEntityId: orderId,
      });

      return {
        order: {
          ...order,
          delivery_fee: Number(order.delivery_fee),
          subtotal: Number(order.subtotal),
          total_amount: Number(order.total_amount),
        },
        items: insertedItems,
        delivery_record: deliveryRecord,
        payment,
      };
    });

    res.status(201).json(created);
  })
);

// Customer's own orders
router.get(
  '/me',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const q = parseQuery(listOrdersQuery, req.query);
    const params: unknown[] = [req.user!.userId];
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

    const listRes = await query(
      `SELECT v.*, o.reservation_id, o.delivery_address_id, o.customer_notes, o.cancellation_reason,
              o.confirmed_at, o.completed_at
       FROM vw_restaurant_orders v
       JOIN orders o ON o.order_id = v.order_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, offset]
    );

    res.json({
      orders: listRes.rows.map((o) => ({
        ...o,
        subtotal: Number(o.subtotal),
        delivery_fee: Number(o.delivery_fee),
        total_amount: Number(o.total_amount),
      })),
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

// Restaurant's orders (uses vw_restaurant_orders)
router.get(
  '/restaurant/:restaurantId',
  authenticate,
  requireRestaurantMember(),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(listOrdersQuery, req.query);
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

    const listRes = await query(
      `SELECT v.*, o.reservation_id, o.delivery_address_id, o.customer_notes, o.cancellation_reason,
              o.confirmed_by, o.confirmed_at, o.completed_at
       FROM vw_restaurant_orders v
       JOIN orders o ON o.order_id = v.order_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, offset]
    );

    res.json({
      orders: listRes.rows.map((o) => ({
        ...o,
        subtotal: Number(o.subtotal),
        delivery_fee: Number(o.delivery_fee),
        total_amount: Number(o.total_amount),
      })),
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

// Order detail
router.get(
  '/:orderId',
  authenticate,
  asyncHandler(async (req, res) => {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const orderRes = await query(
      `SELECT o.*, v.restaurant_name, v.customer_name
       FROM orders o
       JOIN vw_restaurant_orders v ON v.order_id = o.order_id
       WHERE o.order_id = $1`,
      [orderId]
    );
    const order = orderRes.rows[0];
    if (!order) {
      throw new AppError(404, 'Order not found.', 'NOT_FOUND');
    }

    const isCustomer = order.customer_id === req.user!.userId;
    const isAdmin = req.user!.role === 'SYSTEM_ADMIN';
    const isMember =
      !isCustomer && !isAdmin
        ? Boolean(await findActiveRestaurantMembership(order.restaurant_id, req.user!.userId))
        : false;

    if (!isCustomer && !isAdmin && !isMember) {
      throw new AppError(403, 'Access denied to this order.', 'FORBIDDEN');
    }

    const [itemsRes, historyRes, deliveryRes, addressRes, paymentsRes] = await Promise.all([
      query(`SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at ASC`, [orderId]),
      query(`SELECT * FROM order_status_history WHERE order_id = $1 ORDER BY changed_at ASC`, [
        orderId,
      ]),
      query(`SELECT * FROM delivery_records WHERE order_id = $1`, [orderId]),
      order.delivery_address_id
        ? query(`SELECT * FROM delivery_addresses WHERE delivery_address_id = $1`, [
            order.delivery_address_id,
          ])
        : Promise.resolve({ rows: [] }),
      query(`SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at DESC`, [orderId]),
    ]);

    res.json({
      order: {
        ...order,
        subtotal: Number(order.subtotal),
        delivery_fee: Number(order.delivery_fee),
        total_amount: Number(order.total_amount),
      },
      items: itemsRes.rows.map((i) => ({
        ...i,
        unit_price_snapshot: Number(i.unit_price_snapshot),
        line_total: Number(i.line_total),
      })),
      status_history: historyRes.rows,
      delivery_record: deliveryRes.rows[0] ?? null,
      delivery_address: addressRes.rows[0] ?? null,
      payments: paymentsRes.rows.map((p) => ({
        ...p,
        amount_expected: Number(p.amount_expected),
        amount_confirmed: p.amount_confirmed !== null ? Number(p.amount_confirmed) : null,
      })),
    });
  })
);

// Customer cancels own PENDING order via sp_customer_cancel_order
router.post(
  '/:orderId/cancel',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const body = parseBody(cancelOrderSchema, req.body);
    const customerId = req.user!.userId;

    const updated = await withTransaction(customerId, async (client) => {
      await client.query(
        `CALL dapitan_dine.sp_customer_cancel_order($1::uuid, $2::uuid, $3::text)`,
        [orderId, customerId, body.reason]
      );

      const resRow = await client.query(`SELECT * FROM orders WHERE order_id = $1`, [orderId]);
      const order = resRow.rows[0];

      await notifyRestaurantMembers(client, order.restaurant_id, {
        title: `Order #${order.order_number} Cancelled by Customer`,
        message: `Customer cancelled pending order #${order.order_number} (${body.reason}).`,
        notificationType: 'ORDER_CANCELLED',
        relatedEntityType: 'ORDER',
        relatedEntityId: orderId,
      });

      return order;
    });

    res.json({
      order: {
        ...updated,
        subtotal: Number(updated.subtotal),
        delivery_fee: Number(updated.delivery_fee),
        total_amount: Number(updated.total_amount),
      },
    });
  })
);

// Restaurant staff updates order status along strict workflow
router.patch(
  '/:orderId/status',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(async (req, res) => {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const body = parseBody(staffOrderStatusSchema, req.body);
    const staffUserId = req.user!.userId;

    if (body.status === 'REJECTED' && (!body.reason || body.reason.trim().length < 5)) {
      throw new AppError(400, 'A meaningful reason (>=5 characters) is required when rejecting an order.');
    }

    const updated = await withTransaction(staffUserId, async (client) => {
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
      const current = curRes.rows[0];
      if (!current) {
        throw new AppError(404, 'Order not found.', 'NOT_FOUND');
      }

      const member = await findActiveRestaurantMembership(current.restaurant_id, staffUserId);
      if (!member) {
        throw new AppError(403, 'Active membership for this restaurant is required.', 'FORBIDDEN');
      }

      const allowed = getAllowedNextOrderStatuses(current.status, current.fulfillment);
      if (!allowed.includes(body.status)) {
        throw new AppError(
          400,
          `Cannot transition ${current.fulfillment} order from ${current.status} to ${body.status}.`,
          'INVALID_STATUS_TRANSITION'
        );
      }

      const updRes = await client.query(
        `UPDATE orders
         SET status = $1::order_status,
             confirmed_by = CASE WHEN $1 = 'CONFIRMED' THEN $2::uuid ELSE confirmed_by END,
             confirmed_at = CASE WHEN $1 = 'CONFIRMED' THEN now() ELSE confirmed_at END,
             completed_at = CASE WHEN $1 = 'COMPLETED' THEN now() ELSE completed_at END,
             cancellation_reason = CASE WHEN $1 = 'REJECTED' THEN $3 ELSE cancellation_reason END,
             updated_at = now()
         WHERE order_id = $4
         RETURNING *`,
        [body.status, staffUserId, body.reason ?? null, orderId]
      );

      await createNotification(client, {
        userId: current.customer_id,
        title: `Order #${current.order_number} is now ${body.status}`,
        message:
          body.status === 'REJECTED' && body.reason
            ? `Your order #${current.order_number} was rejected: ${body.reason}`
            : `Your order #${current.order_number} status has been updated to ${body.status}.`,
        notificationType: `ORDER_${body.status}`,
        relatedEntityType: 'ORDER',
        relatedEntityId: orderId,
      });

      return updRes.rows[0];
    });

    res.json({
      order: {
        ...updated,
        subtotal: Number(updated.subtotal),
        delivery_fee: Number(updated.delivery_fee),
        total_amount: Number(updated.total_amount),
      },
    });
  })
);

// Update delivery record for a DELIVERY order
router.patch(
  '/:orderId/delivery',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(async (req, res) => {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const body = parseBody(updateDeliverySchema, req.body);
    const staffUserId = req.user!.userId;

    const record = await withTransaction(staffUserId, async (client) => {
      const ordRes = await client.query<{
        order_id: string;
        order_number: string;
        restaurant_id: string;
        customer_id: string;
        fulfillment: FulfillmentType;
      }>(`SELECT order_id, order_number, restaurant_id, customer_id, fulfillment FROM orders WHERE order_id = $1`, [
        orderId,
      ]);
      const order = ordRes.rows[0];
      if (!order) {
        throw new AppError(404, 'Order not found.', 'NOT_FOUND');
      }
      if (order.fulfillment !== 'DELIVERY') {
        throw new AppError(400, 'Delivery tracking applies only to DELIVERY orders.');
      }

      const member = await findActiveRestaurantMembership(order.restaurant_id, staffUserId);
      if (!member) {
        throw new AppError(403, 'Active membership for this restaurant is required.', 'FORBIDDEN');
      }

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
          body.delivery_person_name ?? null,
          body.delivery_person_mobile ?? null,
          body.status ?? null,
          body.delivery_notes ?? null,
          staffUserId,
          orderId,
        ]
      );

      if (!updRes.rows[0]) {
        throw new AppError(404, 'Delivery record not found.', 'NOT_FOUND');
      }

      if (body.status) {
        await createNotification(client, {
          userId: order.customer_id,
          title: `Delivery Update for Order #${order.order_number}`,
          message: `Your delivery status is now ${body.status}.`,
          notificationType: `DELIVERY_${body.status}`,
          relatedEntityType: 'ORDER',
          relatedEntityId: orderId,
        });
      }

      return updRes.rows[0];
    });

    res.json({ delivery_record: record });
  })
);

export default router;
