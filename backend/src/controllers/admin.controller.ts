import { Request, Response } from 'express';
import { env } from '../config/env';
import { withTransaction } from '../db/pool';
import { AuditLogModel } from '../models/auditLog.model';
import { OrderModel } from '../models/order.model';
import { PaymentModel } from '../models/payment.model';
import { ReservationModel } from '../models/reservation.model';
import { RestaurantModel } from '../models/restaurant.model';
import { ReviewModel } from '../models/review.model';
import { UserModel } from '../models/user.model';
import { VerificationModel } from '../models/verification.model';
import { createNotification, notifyRestaurantMembers } from '../services/notification.service';
import { RestaurantStatus } from '../types/domain';
import { AppError } from '../utils/errors';
import { parseBody, parseQuery, parseUuidParam } from '../utils/validation';
import {
  emergencyCancelSchema,
  listAuditLogsQuery,
  listRestaurantsQuery,
  listUsersQuery,
  listVerificationsQuery,
  moderateReviewSchema,
  restaurantDecisionSchema,
  reviewVerificationSchema,
  updateUserStatusSchema,
} from '../validators/admin.validator';
import {
  formatAdminRestaurants,
  formatAdminUsers,
  formatAdminVerifications,
  formatAuditLogList,
  formatEmergencyCancel,
  formatExpiredReservations,
} from '../views/admin.view';

export const AdminController = {
  async listUsers(req: Request, res: Response): Promise<void> {
    const q = parseQuery(listUsersQuery, req.query);
    const { rows, total } = await UserModel.listForAdmin(q);
    res.json(formatAdminUsers(rows, q.page, q.limit, total));
  },

  async updateUserStatus(req: Request, res: Response): Promise<void> {
    const targetUserId = parseUuidParam(req.params.userId, 'userId');
    const body = parseBody(updateUserStatusSchema, req.body);

    if (targetUserId === req.user!.userId && !body.is_active) {
      throw new AppError(400, 'System administrators cannot deactivate their own account.');
    }

    let updated;
    try {
      updated = await UserModel.updateActiveStatus(
        req.user!.userId,
        targetUserId,
        body.is_active
      );
    } catch (err) {
      if (err instanceof Error && err.message === 'LAST_ACTIVE_ADMIN') {
        throw new AppError(
          400,
          'Cannot deactivate the last remaining active system administrator.',
          'LAST_ACTIVE_ADMIN'
        );
      }
      throw err;
    }
    if (!updated) {
      throw new AppError(404, 'User not found.', 'NOT_FOUND');
    }

    res.json({ user: updated });
  },

  async listVerifications(req: Request, res: Response): Promise<void> {
    const q = parseQuery(listVerificationsQuery, req.query);
    const { rows, total } = await VerificationModel.listForAdmin(q);
    res.json(formatAdminVerifications(rows, q.page, q.limit, total));
  },

  async reviewVerification(req: Request, res: Response): Promise<void> {
    const recordId = parseUuidParam(req.params.verificationRecordId, 'verificationRecordId');
    const body = parseBody(reviewVerificationSchema, req.body);
    const adminId = req.user!.userId;

    if (
      (body.status === 'REJECTED' || body.status === 'RESUBMISSION_REQUIRED') &&
      (!body.review_remarks || body.review_remarks.trim().length < 5)
    ) {
      throw new AppError(
        400,
        'Review remarks (>=5 chars) are required when rejecting or requesting resubmission.'
      );
    }

    const updated = await withTransaction(adminId, async (client) => {
      const record = await VerificationModel.reviewPending(
        client,
        recordId,
        adminId,
        body.status,
        body.review_remarks ?? null
      );
      if (!record) {
        throw new AppError(
          404,
          'Pending verification record not found or already reviewed.',
          'NOT_FOUND'
        );
      }

      await createNotification(client, {
        userId: record.customer_id,
        title: `Identity Verification ${body.status}`,
        message:
          body.status === 'APPROVED'
            ? 'Your identity verification has been approved. You may now book tables and place orders.'
            : `Your identity verification status is ${body.status}: ${body.review_remarks}`,
        notificationType: `VERIFICATION_${body.status}`,
        relatedEntityType: 'VERIFICATION_RECORD',
        relatedEntityId: recordId,
      });

      return record;
    });

    res.json({ verification_record: updated });
  },

  async listRestaurants(req: Request, res: Response): Promise<void> {
    const q = parseQuery(listRestaurantsQuery, req.query);
    const { rows, total } = await RestaurantModel.listForAdmin(q);
    res.json(formatAdminRestaurants(rows, q.page, q.limit, total));
  },

  async decideRestaurant(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(restaurantDecisionSchema, req.body);
    const adminId = req.user!.userId;

    if (
      (body.decision === 'REJECTED' || body.decision === 'SUSPENDED') &&
      (!body.remarks || body.remarks.trim().length < 5)
    ) {
      throw new AppError(
        400,
        'Remarks (>=5 chars) are required when rejecting or suspending a restaurant.'
      );
    }

    const result = await withTransaction(adminId, async (client) => {
      const rest = await RestaurantModel.findForAdminDecision(client, restaurantId);
      if (!rest) {
        throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
      }

      if (body.business_document_id) {
        const docExists = await RestaurantModel.businessDocumentExistsForRestaurant(
          client,
          body.business_document_id,
          restaurantId
        );
        if (!docExists) {
          throw new AppError(400, 'Business document does not belong to this restaurant.');
        }
      }

      const nextStatus: RestaurantStatus =
        body.decision === 'APPROVED' || body.decision === 'REACTIVATED'
          ? 'APPROVED'
          : body.decision;

      const { restaurant, approvalRecord } = await RestaurantModel.applyAdminDecision(client, {
        restaurantId,
        adminId,
        nextStatus,
        decision: body.decision,
        businessDocumentId: body.business_document_id ?? null,
        remarks: body.remarks ?? null,
      });

      await createNotification(client, {
        userId: rest.owner_user_id,
        title: `Restaurant ${body.decision}: ${rest.restaurant_name}`,
        message:
          body.decision === 'APPROVED' || body.decision === 'REACTIVATED'
            ? `Your restaurant "${rest.restaurant_name}" is now APPROVED and visible to customers.`
            : `Your restaurant "${rest.restaurant_name}" was marked ${body.decision}: ${body.remarks}`,
        notificationType: `RESTAURANT_${body.decision}`,
        relatedEntityType: 'RESTAURANT',
        relatedEntityId: restaurantId,
      });

      return {
        restaurant,
        approval_record: approvalRecord,
      };
    });

    res.json(result);
  },

  async emergencyCancel(req: Request, res: Response): Promise<void> {
    const body = parseBody(emergencyCancelSchema, req.body);
    const adminId = req.user!.userId;

    const record = await withTransaction(adminId, async (client) => {
      await AuditLogModel.callAdminEmergencyCancel(
        client,
        body.target,
        body.record_id,
        adminId,
        body.reason
      );

      if (body.target === 'RESERVATION') {
        const reservation = await ReservationModel.findById(client, body.record_id);

        const cascadedOrders = await OrderModel.adminCancelActiveDineInByReservation(
          client,
          body.record_id,
          adminId,
          `Cascaded from admin emergency reservation cancellation: ${body.reason}`
        );
        const cascadeNote =
          cascadedOrders.length > 0
            ? ` ${cascadedOrders.length} linked dine-in pre-order(s) were also cancelled (check payments if refund is required).`
            : '';

        await createNotification(client, {
          userId: reservation.customer_id,
          title: 'Reservation Cancelled (Admin Intervention)',
          message: `Your confirmed reservation was cancelled by system administration: ${body.reason}.${cascadeNote}`,
          notificationType: 'ADMIN_EMERGENCY_CANCEL',
          relatedEntityType: 'RESERVATION',
          relatedEntityId: body.record_id,
        });
        await notifyRestaurantMembers(client, reservation.restaurant_id, {
          title: 'Reservation Cancelled (Admin Intervention)',
          message: `A confirmed reservation was cancelled by system administration: ${body.reason}.${cascadeNote}`,
          notificationType: 'ADMIN_EMERGENCY_CANCEL',
          relatedEntityType: 'RESERVATION',
          relatedEntityId: body.record_id,
        });

        return reservation;
      }

      const order = await OrderModel.findById(client, body.record_id);
      if (!order) {
        throw new AppError(404, 'Order not found.', 'NOT_FOUND');
      }

      const latestPayment = await PaymentModel.findLatestActiveForOrder(client, body.record_id);
      const refundNote =
        latestPayment &&
        (latestPayment.status === 'VERIFIED' || latestPayment.status === 'CASH_RECEIVED')
          ? ' Payment was already settled — please process a refund promptly.'
          : '';

      await createNotification(client, {
        userId: String(order.customer_id),
        title: `Order #${order.order_number} Cancelled (Admin Intervention)`,
        message: `Your order #${order.order_number} was cancelled by system administration: ${body.reason}.${refundNote}`,
        notificationType: 'ADMIN_EMERGENCY_CANCEL',
        relatedEntityType: 'ORDER',
        relatedEntityId: body.record_id,
      });
      await notifyRestaurantMembers(client, String(order.restaurant_id), {
        title: `Order #${order.order_number} Cancelled (Admin Intervention)`,
        message: `Order #${order.order_number} was cancelled by system administration: ${body.reason}.${refundNote}`,
        notificationType: 'ADMIN_EMERGENCY_CANCEL',
        relatedEntityType: 'ORDER',
        relatedEntityId: body.record_id,
      });

      return order;
    });

    res.json(formatEmergencyCancel(body.target, record));
  },

  async expirePendingReservations(req: Request, res: Response): Promise<void> {
    const adminId = req.user!.userId;
    const expiryMinutes = env.policies.pendingReservationExpiryMinutes;

    const expired = await withTransaction(adminId, async (client) => {
      const rows = await ReservationModel.expirePending(client, adminId, expiryMinutes);

      for (const row of rows) {
        await OrderModel.adminCancelActiveDineInByReservation(
          client,
          row.reservation_id,
          adminId,
          `Linked pending reservation expired after ${expiryMinutes} minutes`
        );

        await createNotification(client, {
          userId: row.customer_id,
          title: 'Pending Reservation Expired',
          message: `Your pending reservation expired after ${expiryMinutes} minutes without confirmation.`,
          notificationType: 'RESERVATION_EXPIRED',
          relatedEntityType: 'RESERVATION',
          relatedEntityId: row.reservation_id,
        });

        await notifyRestaurantMembers(client, row.restaurant_id, {
          title: 'Pending Reservation Auto-Expired',
          message: `An unconfirmed pending reservation expired and the table has been released.`,
          notificationType: 'RESERVATION_EXPIRED',
          relatedEntityType: 'RESERVATION',
          relatedEntityId: row.reservation_id,
        });
      }

      return rows;
    });

    res.json(formatExpiredReservations(expiryMinutes, expired));
  },

  async moderateReview(req: Request, res: Response): Promise<void> {
    const rawType = (req.params.reviewType ?? '').toUpperCase();
    if (rawType !== 'RESTAURANT' && rawType !== 'FOOD') {
      throw new AppError(400, 'reviewType must be RESTAURANT or FOOD.');
    }
    const reviewId = parseUuidParam(req.params.reviewId, 'reviewId');
    const body = parseBody(moderateReviewSchema, req.body);
    const adminId = req.user!.userId;

    const result = await withTransaction(adminId, async (client) => {
      const oldStatus = await ReviewModel.findStatusForUpdate(client, rawType, reviewId);
      if (!oldStatus) {
        throw new AppError(
          404,
          rawType === 'RESTAURANT' ? 'Restaurant review not found.' : 'Food review not found.',
          'NOT_FOUND'
        );
      }

      const updatedReview = await ReviewModel.updateModerationStatus(
        client,
        rawType,
        reviewId,
        body.status
      );

      const moderationRecord = await ReviewModel.insertModerationHistory(client, {
        reviewType: rawType,
        reviewId,
        moderatedBy: adminId,
        oldStatus,
        newStatus: body.status,
        reason: body.reason,
      });

      return {
        review: updatedReview,
        moderation_record: moderationRecord,
      };
    });

    res.json(result);
  },

  async listAuditLogs(req: Request, res: Response): Promise<void> {
    const q = parseQuery(listAuditLogsQuery, req.query);
    const { rows, total } = await AuditLogModel.list(q);
    res.json(formatAuditLogList(rows, q.page, q.limit, total));
  },
};
