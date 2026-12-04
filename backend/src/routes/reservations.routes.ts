import { Router } from 'express';
import { z } from 'zod';
import {
  OperatingHourRow,
  validateOperatingHours,
  validateReservationWindow,
} from '../config/policies';
import { query, withTransaction } from '../db/pool';
import {
  authenticate,
  findActiveRestaurantMembership,
  requireRestaurantMember,
  requireRole,
} from '../middleware/auth.middleware';
import { createNotification, notifyRestaurantMembers } from '../services/notification.service';
import { ReservationStatus } from '../types/domain';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { paginationSchema, parseBody, parseQuery, parseUuidParam } from '../utils/validation';

const router = Router();

const createReservationSchema = z.object({
  restaurant_id: z.string().uuid(),
  table_id: z.string().uuid(),
  guest_count: z.number().int().positive(),
  starts_at: z.string().datetime({ offset: true }),
  ends_at: z.string().datetime({ offset: true }),
  customer_notes: z.string().trim().max(1000).optional().nullable(),
});

const cancelReservationSchema = z.object({
  reason: z.string().trim().min(3, 'Please provide a cancellation reason.').max(500),
});

const staffUpdateStatusSchema = z.object({
  status: z.enum(['CONFIRMED', 'REJECTED', 'COMPLETED', 'NO_SHOW']),
  reason: z.string().trim().max(500).optional().nullable(),
});

const listReservationsQuery = paginationSchema.extend({
  status: z
    .enum(['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'])
    .optional(),
});

const ALLOWED_STAFF_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  PENDING: ['CONFIRMED', 'REJECTED'],
  CONFIRMED: ['COMPLETED', 'NO_SHOW'],
  REJECTED: [],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

router.post(
  '/',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const body = parseBody(createReservationSchema, req.body);
    const customerId = req.user!.userId;

    const startsAt = new Date(body.starts_at);
    const endsAt = new Date(body.ends_at);
    validateReservationWindow(startsAt, endsAt);

    const reservation = await withTransaction(customerId, async (client) => {
      const hoursRes = await client.query<OperatingHourRow>(
        `SELECT day_of_week, opens_at::text, closes_at::text, is_closed
         FROM restaurant_operating_hours
         WHERE restaurant_id = $1`,
        [body.restaurant_id]
      );
      validateOperatingHours(startsAt, endsAt, hoursRes.rows);

      const closureRes = await client.query(
        `SELECT reason FROM restaurant_closures
         WHERE restaurant_id = $1
           AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
         LIMIT 1`,
        [body.restaurant_id, body.starts_at, body.ends_at]
      );
      if (closureRes.rowCount && closureRes.rowCount > 0) {
        const reason = closureRes.rows[0].reason;
        throw new AppError(
          400,
          `Restaurant is closed during the requested reservation time${reason ? `: ${reason}` : '.'}`,
          'RESTAURANT_CLOSED'
        );
      }

      const callRes = await client.query<{ p_reservation_id: string }>(
        `CALL dapitan_dine.sp_create_reservation($1::uuid, $2::uuid, $3::uuid, $4::int, $5::timestamptz, $6::timestamptz, $7::text, NULL)`,
        [
          customerId,
          body.restaurant_id,
          body.table_id,
          body.guest_count,
          body.starts_at,
          body.ends_at,
          body.customer_notes ?? null,
        ]
      );

      const reservationId = callRes.rows[0]?.p_reservation_id;
      if (!reservationId) {
        throw new AppError(500, 'Failed to create reservation.', 'INTERNAL_ERROR');
      }

      const detailRes = await client.query(
        `SELECT r.*, v.restaurant_name, v.table_code, v.capacity, v.customer_name
         FROM reservations r
         JOIN vw_restaurant_reservations v ON v.reservation_id = r.reservation_id
         WHERE r.reservation_id = $1`,
        [reservationId]
      );

      await notifyRestaurantMembers(client, body.restaurant_id, {
        title: 'New Table Reservation Request',
        message: `${req.user!.firstName} ${req.user!.lastName} requested table ${detailRes.rows[0].table_code} for ${body.guest_count} guest(s).`,
        notificationType: 'RESERVATION_CREATED',
        relatedEntityType: 'RESERVATION',
        relatedEntityId: reservationId,
      });

      return detailRes.rows[0];
    });

    res.status(201).json({ reservation });
  })
);

router.get(
  '/me',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const q = parseQuery(listReservationsQuery, req.query);
    const params: unknown[] = [req.user!.userId];
    const conditions: string[] = ['v.customer_id = $1'];

    if (q.status) {
      params.push(q.status);
      conditions.push(`v.status = $${params.length}`);
    }

    const offset = (q.page - 1) * q.limit;
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM vw_restaurant_reservations v WHERE ${conditions.join(' AND ')}`,
      params
    );

    const listRes = await query(
      `SELECT v.*, r.customer_notes, r.cancellation_reason, r.confirmed_at, r.completed_at
       FROM vw_restaurant_reservations v
       JOIN reservations r ON r.reservation_id = v.reservation_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.starts_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, offset]
    );

    res.json({
      reservations: listRes.rows,
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

router.get(
  '/restaurant/:restaurantId',
  authenticate,
  requireRestaurantMember(),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(listReservationsQuery, req.query);
    const params: unknown[] = [restaurantId];
    const conditions: string[] = ['v.restaurant_id = $1'];

    if (q.status) {
      params.push(q.status);
      conditions.push(`v.status = $${params.length}`);
    }

    const offset = (q.page - 1) * q.limit;
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM vw_restaurant_reservations v WHERE ${conditions.join(' AND ')}`,
      params
    );

    const listRes = await query(
      `SELECT v.*, r.customer_notes, r.cancellation_reason, r.confirmed_by, r.confirmed_at, r.completed_at
       FROM vw_restaurant_reservations v
       JOIN reservations r ON r.reservation_id = v.reservation_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.starts_at ASC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, offset]
    );

    res.json({
      reservations: listRes.rows,
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

router.get(
  '/:reservationId',
  authenticate,
  asyncHandler(async (req, res) => {
    const reservationId = parseUuidParam(req.params.reservationId, 'reservationId');

    const resRow = await query(
      `SELECT r.*, v.restaurant_name, v.customer_name, v.table_code, v.capacity
       FROM reservations r
       JOIN vw_restaurant_reservations v ON v.reservation_id = r.reservation_id
       WHERE r.reservation_id = $1`,
      [reservationId]
    );

    const reservation = resRow.rows[0];
    if (!reservation) {
      throw new AppError(404, 'Reservation not found.', 'NOT_FOUND');
    }

    const isOwnerCustomer = reservation.customer_id === req.user!.userId;
    const isAdmin = req.user!.role === 'SYSTEM_ADMIN';
    const isRestaurantMember =
      !isOwnerCustomer && !isAdmin
        ? Boolean(await findActiveRestaurantMembership(reservation.restaurant_id, req.user!.userId))
        : false;

    if (!isOwnerCustomer && !isAdmin && !isRestaurantMember) {
      throw new AppError(403, 'Access denied to this reservation.', 'FORBIDDEN');
    }

    const [historyRes, ordersRes] = await Promise.all([
      query(
        `SELECT * FROM reservation_status_history
         WHERE reservation_id = $1
         ORDER BY changed_at ASC`,
        [reservationId]
      ),
      query(
        `SELECT order_id, order_number, status, subtotal, total_amount, created_at
         FROM orders
         WHERE reservation_id = $1
         ORDER BY created_at DESC`,
        [reservationId]
      ),
    ]);

    res.json({
      reservation,
      status_history: historyRes.rows,
      dine_in_orders: ordersRes.rows,
    });
  })
);

router.post(
  '/:reservationId/cancel',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const reservationId = parseUuidParam(req.params.reservationId, 'reservationId');
    const body = parseBody(cancelReservationSchema, req.body);
    const customerId = req.user!.userId;

    const updated = await withTransaction(customerId, async (client) => {
      await client.query(
        `CALL dapitan_dine.sp_customer_cancel_reservation($1::uuid, $2::uuid, $3::text)`,
        [reservationId, customerId, body.reason]
      );

      const resRow = await client.query(`SELECT * FROM reservations WHERE reservation_id = $1`, [
        reservationId,
      ]);

      await notifyRestaurantMembers(client, resRow.rows[0].restaurant_id, {
        title: 'Reservation Cancelled by Customer',
        message: `Customer cancelled pending reservation (${body.reason}).`,
        notificationType: 'RESERVATION_CANCELLED',
        relatedEntityType: 'RESERVATION',
        relatedEntityId: reservationId,
      });

      return resRow.rows[0];
    });

    res.json({ reservation: updated });
  })
);

router.patch(
  '/:reservationId/status',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(async (req, res) => {
    const reservationId = parseUuidParam(req.params.reservationId, 'reservationId');
    const body = parseBody(staffUpdateStatusSchema, req.body);
    const staffUserId = req.user!.userId;

    if (body.status === 'REJECTED' && (!body.reason || body.reason.trim().length < 5)) {
      throw new AppError(
        400,
        'A meaningful reason (>=5 characters) is required when rejecting a reservation.'
      );
    }

    const updated = await withTransaction(staffUserId, async (client) => {
      const currentRes = await client.query<{
        reservation_id: string;
        restaurant_id: string;
        customer_id: string;
        status: ReservationStatus;
      }>(
        `SELECT reservation_id, restaurant_id, customer_id, status
         FROM reservations
         WHERE reservation_id = $1
         FOR UPDATE`,
        [reservationId]
      );
      const current = currentRes.rows[0];
      if (!current) {
        throw new AppError(404, 'Reservation not found.', 'NOT_FOUND');
      }

      const member = await findActiveRestaurantMembership(current.restaurant_id, staffUserId);
      if (!member) {
        throw new AppError(403, 'Active membership for this restaurant is required.', 'FORBIDDEN');
      }

      const allowedNext = ALLOWED_STAFF_TRANSITIONS[current.status];
      if (!allowedNext.includes(body.status)) {
        throw new AppError(
          400,
          `Cannot transition reservation from ${current.status} to ${body.status}.`,
          'INVALID_STATUS_TRANSITION'
        );
      }

      const updRes = await client.query(
        `UPDATE reservations
         SET status = $1::reservation_status,
             confirmed_by = CASE WHEN $1 = 'CONFIRMED' THEN $2::uuid ELSE confirmed_by END,
             confirmed_at = CASE WHEN $1 = 'CONFIRMED' THEN now() ELSE confirmed_at END,
             completed_at = CASE WHEN $1 = 'COMPLETED' THEN now() ELSE completed_at END,
             cancellation_reason = CASE WHEN $1 IN ('REJECTED', 'NO_SHOW') THEN COALESCE($3, cancellation_reason) ELSE cancellation_reason END,
             updated_at = now()
         WHERE reservation_id = $4
         RETURNING *`,
        [body.status, staffUserId, body.reason ?? null, reservationId]
      );

      await createNotification(client, {
        userId: current.customer_id,
        title: `Reservation ${body.status}`,
        message:
          body.status === 'REJECTED' && body.reason
            ? `Your reservation was rejected: ${body.reason}`
            : `Your reservation status is now ${body.status}.`,
        notificationType: `RESERVATION_${body.status}`,
        relatedEntityType: 'RESERVATION',
        relatedEntityId: reservationId,
      });

      return updRes.rows[0];
    });

    res.json({ reservation: updated });
  })
);

export default router;
