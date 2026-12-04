import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { query, withTransaction } from '../db/pool';
import { authenticate, requireRole } from '../middleware/auth.middleware';
import { createNotification, notifyRestaurantMembers } from '../services/notification.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { paginationSchema, parseBody, parseQuery, parseUuidParam } from '../utils/validation';

const router = Router();

router.use(authenticate, requireRole('SYSTEM_ADMIN'));

const listUsersQuery = paginationSchema.extend({
  role: z
    .enum([
      'CUSTOMER',
      'RESTAURANT_OWNER',
      'RESTAURANT_MANAGER',
      'RESTAURANT_STAFF',
      'SYSTEM_ADMIN',
    ])
    .optional(),
  is_active: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  q: z.string().trim().max(120).optional(),
});

const updateUserStatusSchema = z.object({
  is_active: z.boolean(),
});

const listVerificationsQuery = paginationSchema.extend({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED']).optional(),
});

const reviewVerificationSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'RESUBMISSION_REQUIRED']),
  review_remarks: z.string().trim().max(1000).optional().nullable(),
});

const listRestaurantsQuery = paginationSchema.extend({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED', 'INACTIVE']).optional(),
  q: z.string().trim().max(120).optional(),
});

const restaurantDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED', 'REACTIVATED']),
  business_document_id: z.string().uuid().optional().nullable(),
  remarks: z.string().trim().max(1000).optional().nullable(),
});

const emergencyCancelSchema = z.object({
  target: z.enum(['RESERVATION', 'ORDER']),
  record_id: z.string().uuid(),
  reason: z.string().trim().min(5, 'A meaningful emergency reason (>=5 chars) is required.').max(1000),
});

const moderateReviewSchema = z.object({
  status: z.enum(['VISIBLE', 'HIDDEN', 'UNDER_REVIEW']),
  reason: z.string().trim().min(5, 'A moderation reason (>=5 chars) is required.').max(1000),
});

const listAuditLogsQuery = paginationSchema.extend({
  table_name: z.string().trim().max(120).optional(),
  operation: z.enum(['INSERT', 'UPDATE', 'DELETE']).optional(),
  record_id: z.string().trim().max(120).optional(),
  changed_by: z.string().uuid().optional(),
});

function sanitizeAuditJson(data: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!data || typeof data !== 'object') return data;
  if ('password_hash' in data) {
    return { ...data, password_hash: '[REDACTED]' };
  }
  return data;
}

router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const q = parseQuery(listUsersQuery, req.query);
    const params: unknown[] = [];
    const conditions: string[] = ['deleted_at IS NULL'];

    if (q.role) {
      params.push(q.role);
      conditions.push(`role = $${params.length}`);
    }
    if (q.is_active !== undefined) {
      params.push(q.is_active);
      conditions.push(`is_active = $${params.length}`);
    }
    if (q.q) {
      params.push(`%${q.q}%`);
      conditions.push(
        `(first_name ILIKE $${params.length} OR last_name ILIKE $${params.length} OR email ILIKE $${params.length} OR mobile_number ILIKE $${params.length})`
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const offset = (q.page - 1) * q.limit;

    const [countRes, listRes] = await Promise.all([
      query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM users ${whereClause}`, params),
      query(
        `SELECT user_id, role, email, mobile_number, first_name, last_name, is_active,
                last_login_at, created_at, updated_at
         FROM users
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, q.limit, offset]
      ),
    ]);

    res.json({
      users: listRes.rows,
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

router.patch(
  '/users/:userId/status',
  asyncHandler(async (req, res) => {
    const targetUserId = parseUuidParam(req.params.userId, 'userId');
    const body = parseBody(updateUserStatusSchema, req.body);

    if (targetUserId === req.user!.userId && !body.is_active) {
      throw new AppError(400, 'System administrators cannot deactivate their own account.');
    }

    const updated = await withTransaction(req.user!.userId, async (client) => {
      const result = await client.query(
        `UPDATE users
         SET is_active = $1, updated_at = now()
         WHERE user_id = $2 AND deleted_at IS NULL
         RETURNING user_id, role, email, mobile_number, first_name, last_name, is_active, updated_at`,
        [body.is_active, targetUserId]
      );
      if (!result.rows[0]) {
        throw new AppError(404, 'User not found.', 'NOT_FOUND');
      }
      return result.rows[0];
    });

    res.json({ user: updated });
  })
);

router.get(
  '/verifications',
  asyncHandler(async (req, res) => {
    const q = parseQuery(listVerificationsQuery, req.query);
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (q.status) {
      params.push(q.status);
      conditions.push(`vr.status = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (q.page - 1) * q.limit;

    const [countRes, listRes] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM verification_records vr ${whereClause}`,
        params
      ),
      query(
        `SELECT vr.verification_record_id, vr.customer_id, vr.identity_document_id, vr.status,
                vr.reviewed_by, vr.review_remarks, vr.reviewed_at, vr.created_at,
                u.first_name, u.last_name, u.email, u.mobile_number,
                id.document_type, id.original_filename, id.mime_type, id.uploaded_at
         FROM verification_records vr
         JOIN users u ON u.user_id = vr.customer_id
         LEFT JOIN identity_documents id ON id.identity_document_id = vr.identity_document_id
         ${whereClause}
         ORDER BY vr.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, q.limit, offset]
      ),
    ]);

    res.json({
      verifications: listRes.rows.map((v) => ({
        ...v,
        document_download_url: v.identity_document_id
          ? `/api/v1/verifications/documents/${v.identity_document_id}/file`
          : null,
      })),
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

router.post(
  '/verifications/:verificationRecordId/review',
  asyncHandler(async (req, res) => {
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
      const updRes = await client.query(
        `UPDATE verification_records
         SET status = $1::verification_status,
             reviewed_by = $2,
             review_remarks = $3,
             reviewed_at = now()
         WHERE verification_record_id = $4 AND status = 'PENDING'
         RETURNING *`,
        [body.status, adminId, body.review_remarks ?? null, recordId]
      );
      const record = updRes.rows[0];
      if (!record) {
        throw new AppError(404, 'Pending verification record not found or already reviewed.', 'NOT_FOUND');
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
  })
);

router.get(
  '/restaurants',
  asyncHandler(async (req, res) => {
    const q = parseQuery(listRestaurantsQuery, req.query);
    const params: unknown[] = [];
    const conditions: string[] = ['r.deleted_at IS NULL'];

    if (q.status) {
      params.push(q.status);
      conditions.push(`r.status = $${params.length}`);
    }
    if (q.q) {
      params.push(`%${q.q}%`);
      conditions.push(`(r.restaurant_name ILIKE $${params.length} OR r.barangay ILIKE $${params.length})`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const offset = (q.page - 1) * q.limit;

    const [countRes, listRes] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total FROM restaurants r ${whereClause}`,
        params
      ),
      query(
        `SELECT r.*, u.first_name || ' ' || u.last_name AS owner_name, u.email AS owner_email
         FROM restaurants r
         JOIN users u ON u.user_id = r.owner_user_id
         ${whereClause}
         ORDER BY r.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, q.limit, offset]
      ),
    ]);

    res.json({
      restaurants: listRes.rows,
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

router.post(
  '/restaurants/:restaurantId/decision',
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const body = parseBody(restaurantDecisionSchema, req.body);
    const adminId = req.user!.userId;

    if (
      (body.decision === 'REJECTED' || body.decision === 'SUSPENDED') &&
      (!body.remarks || body.remarks.trim().length < 5)
    ) {
      throw new AppError(400, 'Remarks (>=5 chars) are required when rejecting or suspending a restaurant.');
    }

    const result = await withTransaction(adminId, async (client) => {
      const restCheck = await client.query<{
        restaurant_id: string;
        owner_user_id: string;
        restaurant_name: string;
      }>(
        `SELECT restaurant_id, owner_user_id, restaurant_name
         FROM restaurants WHERE restaurant_id = $1 AND deleted_at IS NULL FOR UPDATE`,
        [restaurantId]
      );
      const rest = restCheck.rows[0];
      if (!rest) {
        throw new AppError(404, 'Restaurant not found.', 'NOT_FOUND');
      }

      if (body.business_document_id) {
        const docCheck = await client.query(
          `SELECT 1 FROM restaurant_business_documents
           WHERE business_document_id = $1 AND restaurant_id = $2`,
          [body.business_document_id, restaurantId]
        );
        if (!docCheck.rowCount) {
          throw new AppError(400, 'Business document does not belong to this restaurant.');
        }
      }

      const nextStatus =
        body.decision === 'APPROVED' || body.decision === 'REACTIVATED'
          ? 'APPROVED'
          : body.decision;

      const updRest = await client.query(
        `UPDATE restaurants
         SET status = $1::restaurant_status,
             approved_by = CASE WHEN $1 = 'APPROVED' THEN COALESCE(approved_by, $2::uuid) ELSE approved_by END,
             approved_at = CASE WHEN $1 = 'APPROVED' THEN COALESCE(approved_at, now()) ELSE approved_at END,
             rejection_reason = CASE WHEN $1 IN ('REJECTED', 'SUSPENDED') THEN $3 ELSE NULL END,
             updated_at = now()
         WHERE restaurant_id = $4
         RETURNING *`,
        [nextStatus, adminId, body.remarks ?? null, restaurantId]
      );

      const approvalRes = await client.query(
        `INSERT INTO restaurant_approvals
           (restaurant_id, business_document_id, reviewed_by, decision, remarks)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [restaurantId, body.business_document_id ?? null, adminId, body.decision, body.remarks ?? null]
      );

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
        restaurant: updRest.rows[0],
        approval_record: approvalRes.rows[0],
      };
    });

    res.json(result);
  })
);

router.post(
  '/emergency-cancel',
  asyncHandler(async (req, res) => {
    const body = parseBody(emergencyCancelSchema, req.body);
    const adminId = req.user!.userId;

    const record = await withTransaction(adminId, async (client) => {
      await client.query(
        `CALL dapitan_dine.sp_admin_emergency_cancel(
           $1::dapitan_dine.admin_cancellation_target, $2::uuid, $3::uuid, $4::text
         )`,
        [body.target, body.record_id, adminId, body.reason]
      );

      if (body.target === 'RESERVATION') {
        const resRow = await client.query(`SELECT * FROM reservations WHERE reservation_id = $1`, [
          body.record_id,
        ]);
        const reservation = resRow.rows[0];

        await createNotification(client, {
          userId: reservation.customer_id,
          title: 'Reservation Cancelled (Admin Intervention)',
          message: `Your confirmed reservation was cancelled by system administration: ${body.reason}`,
          notificationType: 'ADMIN_EMERGENCY_CANCEL',
          relatedEntityType: 'RESERVATION',
          relatedEntityId: body.record_id,
        });
        await notifyRestaurantMembers(client, reservation.restaurant_id, {
          title: 'Reservation Cancelled (Admin Intervention)',
          message: `A confirmed reservation was cancelled by system administration: ${body.reason}`,
          notificationType: 'ADMIN_EMERGENCY_CANCEL',
          relatedEntityType: 'RESERVATION',
          relatedEntityId: body.record_id,
        });

        return reservation;
      } else {
        const orderRow = await client.query(`SELECT * FROM orders WHERE order_id = $1`, [
          body.record_id,
        ]);
        const order = orderRow.rows[0];

        await createNotification(client, {
          userId: order.customer_id,
          title: `Order #${order.order_number} Cancelled (Admin Intervention)`,
          message: `Your order #${order.order_number} was cancelled by system administration: ${body.reason}`,
          notificationType: 'ADMIN_EMERGENCY_CANCEL',
          relatedEntityType: 'ORDER',
          relatedEntityId: body.record_id,
        });
        await notifyRestaurantMembers(client, order.restaurant_id, {
          title: `Order #${order.order_number} Cancelled (Admin Intervention)`,
          message: `Order #${order.order_number} was cancelled by system administration: ${body.reason}`,
          notificationType: 'ADMIN_EMERGENCY_CANCEL',
          relatedEntityType: 'ORDER',
          relatedEntityId: body.record_id,
        });

        return order;
      }
    });

    res.json({
      target: body.target,
      record,
    });
  })
);

router.post(
  '/reservations/expire-pending',
  asyncHandler(async (req, res) => {
    const adminId = req.user!.userId;
    const expiryMinutes = env.policies.pendingReservationExpiryMinutes;

    const expired = await withTransaction(adminId, async (client) => {
      const result = await client.query<{
        reservation_id: string;
        customer_id: string;
        restaurant_id: string;
      }>(
        `UPDATE reservations
         SET status = 'CANCELLED',
             cancelled_by = $1,
             cancelled_at = now(),
             cancellation_reason = 'Pending reservation expired past policy window',
             admin_intervened_by = $1,
             admin_intervened_at = now(),
             admin_intervention_reason = $2,
             updated_at = now()
         WHERE status = 'PENDING'
           AND created_at < now() - ($3::int * interval '1 minute')
         RETURNING reservation_id, customer_id, restaurant_id`,
        [
          adminId,
          `Expired unconfirmed pending reservation older than ${expiryMinutes} minutes per policy`,
          expiryMinutes,
        ]
      );

      for (const row of result.rows) {
        await createNotification(client, {
          userId: row.customer_id,
          title: 'Pending Reservation Expired',
          message: `Your pending reservation expired after ${expiryMinutes} minutes without confirmation.`,
          notificationType: 'RESERVATION_EXPIRED',
          relatedEntityType: 'RESERVATION',
          relatedEntityId: row.reservation_id,
        });
      }

      return result.rows;
    });

    res.json({
      policy_expiry_minutes: expiryMinutes,
      expired_count: expired.length,
      expired_reservation_ids: expired.map((r) => r.reservation_id),
    });
  })
);

router.post(
  '/reviews/:reviewType/:reviewId/moderate',
  asyncHandler(async (req, res) => {
    const rawType = (req.params.reviewType ?? '').toUpperCase();
    if (rawType !== 'RESTAURANT' && rawType !== 'FOOD') {
      throw new AppError(400, 'reviewType must be RESTAURANT or FOOD.');
    }
    const reviewId = parseUuidParam(req.params.reviewId, 'reviewId');
    const body = parseBody(moderateReviewSchema, req.body);
    const adminId = req.user!.userId;

    const result = await withTransaction(adminId, async (client) => {
      let oldStatus: string;
      let updatedReview;

      if (rawType === 'RESTAURANT') {
        const cur = await client.query<{ status: string }>(
          `SELECT status FROM restaurant_reviews WHERE restaurant_review_id = $1 FOR UPDATE`,
          [reviewId]
        );
        if (!cur.rows[0]) {
          throw new AppError(404, 'Restaurant review not found.', 'NOT_FOUND');
        }
        oldStatus = cur.rows[0].status;
        const upd = await client.query(
          `UPDATE restaurant_reviews SET status = $1::review_status, updated_at = now()
           WHERE restaurant_review_id = $2 RETURNING *`,
          [body.status, reviewId]
        );
        updatedReview = upd.rows[0];
      } else {
        const cur = await client.query<{ status: string }>(
          `SELECT status FROM food_reviews WHERE food_review_id = $1 FOR UPDATE`,
          [reviewId]
        );
        if (!cur.rows[0]) {
          throw new AppError(404, 'Food review not found.', 'NOT_FOUND');
        }
        oldStatus = cur.rows[0].status;
        const upd = await client.query(
          `UPDATE food_reviews SET status = $1::review_status, updated_at = now()
           WHERE food_review_id = $2 RETURNING *`,
          [body.status, reviewId]
        );
        updatedReview = upd.rows[0];
      }

      const modRes = await client.query(
        `INSERT INTO review_moderation_history
           (review_type, review_id, moderated_by, old_status, new_status, reason)
         VALUES ($1, $2, $3, $4::review_status, $5::review_status, $6)
         RETURNING *`,
        [rawType, reviewId, adminId, oldStatus, body.status, body.reason]
      );

      return {
        review: updatedReview,
        moderation_record: modRes.rows[0],
      };
    });

    res.json(result);
  })
);

router.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const q = parseQuery(listAuditLogsQuery, req.query);
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (q.table_name) {
      params.push(q.table_name);
      conditions.push(`table_name = $${params.length}`);
    }
    if (q.operation) {
      params.push(q.operation);
      conditions.push(`operation = $${params.length}`);
    }
    if (q.record_id) {
      params.push(q.record_id);
      conditions.push(`record_id = $${params.length}`);
    }
    if (q.changed_by) {
      params.push(q.changed_by);
      conditions.push(`changed_by = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (q.page - 1) * q.limit;

    const [countRes, listRes] = await Promise.all([
      query<{ total: string }>(`SELECT COUNT(*)::text AS total FROM audit_logs ${whereClause}`, params),
      query(
        `SELECT * FROM audit_logs
         ${whereClause}
         ORDER BY changed_at DESC, audit_log_id DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, q.limit, offset]
      ),
    ]);

    res.json({
      audit_logs: listRes.rows.map((row) => ({
        ...row,
        old_data: sanitizeAuditJson(row.old_data),
        new_data: sanitizeAuditJson(row.new_data),
      })),
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

export default router;
