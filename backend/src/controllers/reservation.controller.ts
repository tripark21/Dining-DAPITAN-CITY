import { Request, Response } from 'express';
import { validateOperatingHours, validateReservationWindow } from '../config/policies';
import { withTransaction } from '../db/pool';
import { ReservationModel } from '../models/reservation.model';
import { RestaurantModel } from '../models/restaurant.model';
import { createNotification, notifyRestaurantMembers } from '../services/notification.service';
import { ReservationStatus } from '../types/domain';
import { AppError } from '../utils/errors';
import { parseBody, parseQuery, parseUuidParam } from '../utils/validation';
import {
  cancelReservationSchema,
  createReservationSchema,
  listReservationsQuery,
  staffUpdateStatusSchema,
} from '../validators/reservation.validator';
import {
  formatReservation,
  formatReservationDetail,
  formatReservationList,
} from '../views/reservation.view';

const ALLOWED_STAFF_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  PENDING: ['CONFIRMED', 'REJECTED'],
  CONFIRMED: ['COMPLETED', 'NO_SHOW'],
  REJECTED: [],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

export const ReservationController = {
  async create(req: Request, res: Response): Promise<void> {
    const body = parseBody(createReservationSchema, req.body);
    const customerId = req.user!.userId;

    const startsAt = new Date(body.starts_at);
    const endsAt = new Date(body.ends_at);
    validateReservationWindow(startsAt, endsAt);

    const reservation = await withTransaction(customerId, async (client) => {
      const hours = await RestaurantModel.listOperatingHoursForValidation(
        client,
        body.restaurant_id
      );
      validateOperatingHours(startsAt, endsAt, hours);

      const closure = await RestaurantModel.findOverlappingClosure(
        body.restaurant_id,
        body.starts_at,
        body.ends_at,
        client
      );
      if (closure) {
        const reason = closure.reason;
        throw new AppError(
          400,
          `Restaurant is closed during the requested reservation time${reason ? `: ${reason}` : '.'}`,
          'RESTAURANT_CLOSED'
        );
      }

      const reservationId = await ReservationModel.callCreateReservation(client, {
        customerId,
        restaurantId: body.restaurant_id,
        tableId: body.table_id,
        guestCount: body.guest_count,
        startsAt: body.starts_at,
        endsAt: body.ends_at,
        customerNotes: body.customer_notes ?? null,
      });

      if (!reservationId) {
        throw new AppError(500, 'Failed to create reservation.', 'INTERNAL_ERROR');
      }

      const detail = await ReservationModel.findDetailViewById(reservationId, client);

      await notifyRestaurantMembers(client, body.restaurant_id, {
        title: 'New Table Reservation Request',
        message: `${req.user!.firstName} ${req.user!.lastName} requested table ${detail.table_code} for ${body.guest_count} guest(s).`,
        notificationType: 'RESERVATION_CREATED',
        relatedEntityType: 'RESERVATION',
        relatedEntityId: reservationId,
      });

      return detail;
    });

    res.status(201).json(formatReservation(reservation));
  },

  async listMine(req: Request, res: Response): Promise<void> {
    const q = parseQuery(listReservationsQuery, req.query);
    const { rows, total } = await ReservationModel.listByCustomer(req.user!.userId, q);
    res.json(formatReservationList(rows, q.page, q.limit, total));
  },

  async listByRestaurant(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(listReservationsQuery, req.query);
    const { rows, total } = await ReservationModel.listByRestaurant(restaurantId, q);
    res.json(formatReservationList(rows, q.page, q.limit, total));
  },

  async getById(req: Request, res: Response): Promise<void> {
    const reservationId = parseUuidParam(req.params.reservationId, 'reservationId');
    const reservation = await ReservationModel.findDetailViewById(reservationId);

    if (!reservation) {
      throw new AppError(404, 'Reservation not found.', 'NOT_FOUND');
    }

    const isOwnerCustomer = reservation.customer_id === req.user!.userId;
    const isAdmin = req.user!.role === 'SYSTEM_ADMIN';
    const isRestaurantMember =
      !isOwnerCustomer && !isAdmin
        ? Boolean(
            await RestaurantModel.findActiveMembership(reservation.restaurant_id, req.user!.userId)
          )
        : false;

    if (!isOwnerCustomer && !isAdmin && !isRestaurantMember) {
      throw new AppError(403, 'Access denied to this reservation.', 'FORBIDDEN');
    }

    const [history, orders] = await Promise.all([
      ReservationModel.findStatusHistory(reservationId),
      ReservationModel.findDineInOrders(reservationId),
    ]);

    res.json(formatReservationDetail(reservation, history, orders));
  },

  async cancelByCustomer(req: Request, res: Response): Promise<void> {
    const reservationId = parseUuidParam(req.params.reservationId, 'reservationId');
    const body = parseBody(cancelReservationSchema, req.body);
    const customerId = req.user!.userId;

    const updated = await withTransaction(customerId, async (client) => {
      await ReservationModel.callCustomerCancel(client, reservationId, customerId, body.reason);
      const reservation = await ReservationModel.findById(client, reservationId);

      await notifyRestaurantMembers(client, reservation.restaurant_id, {
        title: 'Reservation Cancelled by Customer',
        message: `Customer cancelled pending reservation (${body.reason}).`,
        notificationType: 'RESERVATION_CANCELLED',
        relatedEntityType: 'RESERVATION',
        relatedEntityId: reservationId,
      });

      return reservation;
    });

    res.json(formatReservation(updated));
  },

  async updateStatusByStaff(req: Request, res: Response): Promise<void> {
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
      const current = await ReservationModel.findForUpdate(client, reservationId);
      if (!current) {
        throw new AppError(404, 'Reservation not found.', 'NOT_FOUND');
      }

      const member = await RestaurantModel.findActiveMembership(
        current.restaurant_id,
        staffUserId
      );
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

      const nextRow = await ReservationModel.updateStatus(client, {
        reservationId,
        status: body.status,
        staffUserId,
        reason: body.reason ?? null,
      });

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

      return nextRow;
    });

    res.json(formatReservation(updated));
  },
};
