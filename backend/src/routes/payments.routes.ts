import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool';
import {
  authenticate,
  findActiveRestaurantMembership,
  requireRestaurantMember,
  requireRole,
} from '../middleware/auth.middleware';
import { uploadDocument } from '../middleware/upload.middleware';
import { createNotification, notifyRestaurantMembers } from '../services/notification.service';
import {
  deletePrivateFileQuietly,
  resolvePrivateFilePath,
  savePrivateFile,
} from '../services/storage.service';
import { asyncHandler } from '../utils/asyncHandler';
import { AppError } from '../utils/errors';
import { paginationSchema, parseBody, parseQuery, parseUuidParam } from '../utils/validation';

const router = Router();

const createPaymentSchema = z.object({
  method_type: z.enum(['CASH', 'ONLINE']),
  restaurant_payment_method_id: z.string().uuid().optional().nullable(),
});

const uploadProofBodySchema = z.object({
  reference_number: z.string().trim().min(3).max(160).optional().nullable(),
});

const reviewProofSchema = z.object({
  approve: z.boolean(),
  amount_confirmed: z.number().min(0).multipleOf(0.01).optional().nullable(),
  remarks: z.string().trim().max(1000).optional().nullable(),
});

const confirmCashSchema = z.object({
  amount_confirmed: z.number().min(0).multipleOf(0.01),
  remarks: z.string().trim().max(1000).optional().nullable(),
});

const refundSchema = z.object({
  remarks: z.string().trim().min(5, 'A meaningful refund reason (>=5 chars) is required.').max(1000),
});

const listRestaurantPaymentsQuery = paginationSchema.extend({
  status: z
    .enum(['UNPAID', 'AWAITING_VERIFICATION', 'VERIFIED', 'REJECTED', 'CASH_RECEIVED', 'REFUNDED'])
    .optional(),
  method_type: z.enum(['CASH', 'ONLINE']).optional(),
});

// Create payment record for an order (authoritative amount_expected taken from orders.total_amount)
router.post(
  '/orders/:orderId',
  authenticate,
  requireRole('CUSTOMER'),
  asyncHandler(async (req, res) => {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const body = parseBody(createPaymentSchema, req.body);
    const customerId = req.user!.userId;

    if (body.method_type === 'ONLINE' && !body.restaurant_payment_method_id) {
      throw new AppError(400, 'restaurant_payment_method_id is required for ONLINE payments.');
    }
    if (body.method_type === 'CASH' && body.restaurant_payment_method_id) {
      throw new AppError(400, 'restaurant_payment_method_id must be omitted for CASH payments.');
    }

    const payment = await withTransaction(customerId, async (client) => {
      const orderRes = await client.query<{
        order_id: string;
        restaurant_id: string;
        customer_id: string;
        status: string;
        total_amount: string;
      }>(
        `SELECT order_id, restaurant_id, customer_id, status, total_amount
         FROM orders WHERE order_id = $1 FOR UPDATE`,
        [orderId]
      );
      const order = orderRes.rows[0];
      if (!order || order.customer_id !== customerId) {
        throw new AppError(404, 'Order not found.', 'NOT_FOUND');
      }
      if (order.status === 'CANCELLED' || order.status === 'REJECTED') {
        throw new AppError(400, `Cannot create payment for a ${order.status} order.`);
      }

      const existingActive = await client.query(
        `SELECT 1 FROM payments
         WHERE order_id = $1 AND status IN ('UNPAID', 'AWAITING_VERIFICATION', 'VERIFIED', 'CASH_RECEIVED')
         LIMIT 1`,
        [orderId]
      );
      if (existingActive.rowCount && existingActive.rowCount > 0) {
        throw new AppError(
          409,
          'An active or completed payment record already exists for this order.',
          'PAYMENT_ALREADY_EXISTS'
        );
      }

      const insertRes = await client.query(
        `INSERT INTO payments
           (order_id, restaurant_id, restaurant_payment_method_id, method_type, amount_expected, status)
         VALUES ($1, $2, $3, $4::payment_method_type, $5, 'UNPAID')
         RETURNING *`,
        [
          orderId,
          order.restaurant_id,
          body.method_type === 'ONLINE' ? body.restaurant_payment_method_id : null,
          body.method_type,
          order.total_amount,
        ]
      );
      return insertRes.rows[0];
    });

    res.status(201).json({
      payment: {
        ...payment,
        amount_expected: Number(payment.amount_expected),
        amount_confirmed: payment.amount_confirmed !== null ? Number(payment.amount_confirmed) : null,
      },
    });
  })
);

// Get payments for an order (with proofs and status history)
router.get(
  '/orders/:orderId',
  authenticate,
  asyncHandler(async (req, res) => {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const orderRes = await query<{ customer_id: string; restaurant_id: string }>(
      `SELECT customer_id, restaurant_id FROM orders WHERE order_id = $1`,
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
      throw new AppError(403, 'Access denied to payment records for this order.', 'FORBIDDEN');
    }

    const paymentsRes = await query(
      `SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at DESC`,
      [orderId]
    );

    const paymentIds = paymentsRes.rows.map((p) => p.payment_id);
    const proofsMap = new Map<string, Array<Record<string, unknown>>>();
    const historyMap = new Map<string, Array<Record<string, unknown>>>();

    if (paymentIds.length > 0) {
      const [proofsRes, histRes] = await Promise.all([
        query(
          `SELECT payment_proof_id, payment_id, original_filename, mime_type, file_size_bytes,
                  reference_number, submitted_at, status, reviewed_by, reviewed_at, review_remarks
           FROM payment_proofs
           WHERE payment_id = ANY($1::uuid[])
           ORDER BY submitted_at DESC`,
          [paymentIds]
        ),
        query(
          `SELECT * FROM payment_status_history
           WHERE payment_id = ANY($1::uuid[])
           ORDER BY changed_at ASC`,
          [paymentIds]
        ),
      ]);

      for (const proof of proofsRes.rows) {
        const list = proofsMap.get(proof.payment_id) ?? [];
        list.push({
          ...proof,
          download_url: `/api/v1/payments/${proof.payment_id}/proofs/${proof.payment_proof_id}/file`,
        });
        proofsMap.set(proof.payment_id, list);
      }

      for (const h of histRes.rows) {
        const list = historyMap.get(h.payment_id) ?? [];
        list.push(h);
        historyMap.set(h.payment_id, list);
      }
    }

    res.json({
      payments: paymentsRes.rows.map((p) => ({
        ...p,
        amount_expected: Number(p.amount_expected),
        amount_confirmed: p.amount_confirmed !== null ? Number(p.amount_confirmed) : null,
        proofs: proofsMap.get(p.payment_id) ?? [],
        status_history: historyMap.get(p.payment_id) ?? [],
      })),
    });
  })
);

// Restaurant payment summary (uses vw_restaurant_payment_summary)
router.get(
  '/restaurant/:restaurantId',
  authenticate,
  requireRestaurantMember(),
  asyncHandler(async (req, res) => {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(listRestaurantPaymentsQuery, req.query);

    const params: unknown[] = [restaurantId];
    const conditions: string[] = ['v.restaurant_id = $1'];

    if (q.status) {
      params.push(q.status);
      conditions.push(`v.status = $${params.length}`);
    }
    if (q.method_type) {
      params.push(q.method_type);
      conditions.push(`v.method_type = $${params.length}`);
    }

    const offset = (q.page - 1) * q.limit;
    const countRes = await query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM vw_restaurant_payment_summary v WHERE ${conditions.join(' AND ')}`,
      params
    );

    const listRes = await query(
      `SELECT v.*, o.order_number, o.status AS order_status
       FROM vw_restaurant_payment_summary v
       JOIN orders o ON o.order_id = v.order_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY v.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.limit, offset]
    );

    res.json({
      payments: listRes.rows.map((p) => ({
        ...p,
        amount_expected: Number(p.amount_expected),
        amount_confirmed: p.amount_confirmed !== null ? Number(p.amount_confirmed) : null,
      })),
      pagination: {
        page: q.page,
        limit: q.limit,
        total: Number(countRes.rows[0]?.total ?? 0),
      },
    });
  })
);

// Customer submits payment proof for ONLINE payment
router.post(
  '/:paymentId/proofs',
  authenticate,
  requireRole('CUSTOMER'),
  uploadDocument.single('proof'),
  asyncHandler(async (req, res) => {
    const paymentId = parseUuidParam(req.params.paymentId, 'paymentId');
    if (!req.file) {
      throw new AppError(400, 'Payment proof file (field "proof") is required.', 'FILE_REQUIRED');
    }

    const body = parseBody(uploadProofBodySchema, req.body);
    const customerId = req.user!.userId;
    const stored = await savePrivateFile('payment-proofs', req.file);

    try {
      const result = await withTransaction(customerId, async (client) => {
        const payRes = await client.query<{
          payment_id: string;
          order_id: string;
          restaurant_id: string;
          customer_id: string;
          order_number: string;
          method_type: string;
          status: string;
          order_status: string;
        }>(
          `SELECT p.payment_id, p.order_id, p.restaurant_id, o.customer_id, o.order_number,
                  p.method_type, p.status, o.status AS order_status
           FROM payments p
           JOIN orders o ON o.order_id = p.order_id
           WHERE p.payment_id = $1
           FOR UPDATE OF p`,
          [paymentId]
        );
        const pay = payRes.rows[0];
        if (!pay || pay.customer_id !== customerId) {
          throw new AppError(404, 'Payment record not found.', 'NOT_FOUND');
        }
        if (pay.method_type !== 'ONLINE') {
          throw new AppError(400, 'Payment proof uploads apply only to ONLINE payments.');
        }
        if (pay.order_status === 'CANCELLED' || pay.order_status === 'REJECTED') {
          throw new AppError(400, `Cannot submit proof for a ${pay.order_status} order.`);
        }
        if (pay.status !== 'UNPAID' && pay.status !== 'REJECTED') {
          throw new AppError(
            400,
            `Cannot submit payment proof while payment status is ${pay.status}.`
          );
        }

        const proofRes = await client.query(
          `INSERT INTO payment_proofs
             (payment_id, storage_key, original_filename, mime_type, file_size_bytes, reference_number, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'SUBMITTED')
           RETURNING payment_proof_id, payment_id, original_filename, mime_type, file_size_bytes,
                     reference_number, submitted_at, status`,
          [
            paymentId,
            stored.storageKey,
            stored.originalFilename,
            stored.mimeType,
            stored.fileSizeBytes,
            body.reference_number ?? null,
          ]
        );

        const updPay = await client.query(
          `UPDATE payments
           SET status = 'AWAITING_VERIFICATION',
               reference_number = COALESCE($1, reference_number),
               updated_at = now()
           WHERE payment_id = $2
           RETURNING *`,
          [body.reference_number ?? null, paymentId]
        );

        await notifyRestaurantMembers(client, pay.restaurant_id, {
          title: `Payment Proof Submitted for Order #${pay.order_number}`,
          message: `Customer uploaded an online payment proof awaiting staff verification.`,
          notificationType: 'PAYMENT_PROOF_SUBMITTED',
          relatedEntityType: 'PAYMENT',
          relatedEntityId: paymentId,
        });

        return {
          payment: {
            ...updPay.rows[0],
            amount_expected: Number(updPay.rows[0].amount_expected),
          },
          proof: {
            ...proofRes.rows[0],
            download_url: `/api/v1/payments/${paymentId}/proofs/${proofRes.rows[0].payment_proof_id}/file`,
          },
        };
      });

      res.status(201).json(result);
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  })
);

// Private download of payment proof
router.get(
  '/:paymentId/proofs/:proofId/file',
  authenticate,
  asyncHandler(async (req, res) => {
    const paymentId = parseUuidParam(req.params.paymentId, 'paymentId');
    const proofId = parseUuidParam(req.params.proofId, 'proofId');

    const proofRes = await query<{
      storage_key: string;
      mime_type: string | null;
      restaurant_id: string;
      customer_id: string;
    }>(
      `SELECT pp.storage_key, pp.mime_type, p.restaurant_id, o.customer_id
       FROM payment_proofs pp
       JOIN payments p ON p.payment_id = pp.payment_id
       JOIN orders o ON o.order_id = p.order_id
       WHERE pp.payment_proof_id = $1 AND pp.payment_id = $2`,
      [proofId, paymentId]
    );

    const proof = proofRes.rows[0];
    if (!proof) {
      throw new AppError(404, 'Payment proof not found.', 'NOT_FOUND');
    }

    const isCustomer = proof.customer_id === req.user!.userId;
    const isAdmin = req.user!.role === 'SYSTEM_ADMIN';
    const isMember =
      !isCustomer && !isAdmin
        ? Boolean(await findActiveRestaurantMembership(proof.restaurant_id, req.user!.userId))
        : false;

    if (!isCustomer && !isAdmin && !isMember) {
      throw new AppError(403, 'Access denied to this payment proof.', 'FORBIDDEN');
    }

    const filePath = await resolvePrivateFilePath(proof.storage_key);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    if (proof.mime_type) {
      res.setHeader('Content-Type', proof.mime_type);
    }
    res.sendFile(filePath);
  })
);

// Restaurant staff reviews submitted payment proof (calls sp_review_payment_proof)
router.post(
  '/proofs/:proofId/review',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(async (req, res) => {
    const proofId = parseUuidParam(req.params.proofId, 'proofId');
    const body = parseBody(reviewProofSchema, req.body);
    const staffUserId = req.user!.userId;

    const result = await withTransaction(staffUserId, async (client) => {
      await client.query(
        `CALL dapitan_dine.sp_review_payment_proof($1::uuid, $2::uuid, $3::boolean, $4::numeric, $5::text)`,
        [
          proofId,
          staffUserId,
          body.approve,
          body.amount_confirmed ?? null,
          body.remarks ?? null,
        ]
      );

      const detailRes = await client.query(
        `SELECT p.*, o.customer_id, o.order_number
         FROM payment_proofs pp
         JOIN payments p ON p.payment_id = pp.payment_id
         JOIN orders o ON o.order_id = p.order_id
         WHERE pp.payment_proof_id = $1`,
        [proofId]
      );
      const payment = detailRes.rows[0];

      const proofRes = await client.query(
        `SELECT payment_proof_id, payment_id, original_filename, mime_type, reference_number,
                submitted_at, status, reviewed_by, reviewed_at, review_remarks
         FROM payment_proofs WHERE payment_proof_id = $1`,
        [proofId]
      );

      await createNotification(client, {
        userId: payment.customer_id,
        title: body.approve
          ? `Payment Verified for Order #${payment.order_number}`
          : `Payment Proof Rejected for Order #${payment.order_number}`,
        message: body.approve
          ? `Your payment of PHP ${payment.amount_confirmed} has been verified by the restaurant.`
          : `Your payment proof was rejected: ${body.remarks}`,
        notificationType: body.approve ? 'PAYMENT_VERIFIED' : 'PAYMENT_REJECTED',
        relatedEntityType: 'PAYMENT',
        relatedEntityId: payment.payment_id,
      });

      return {
        payment: {
          ...payment,
          amount_expected: Number(payment.amount_expected),
          amount_confirmed:
            payment.amount_confirmed !== null ? Number(payment.amount_confirmed) : null,
        },
        proof: proofRes.rows[0],
      };
    });

    res.json(result);
  })
);

// Restaurant staff confirms full CASH payment received
router.post(
  '/:paymentId/confirm-cash',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'RESTAURANT_STAFF'),
  asyncHandler(async (req, res) => {
    const paymentId = parseUuidParam(req.params.paymentId, 'paymentId');
    const body = parseBody(confirmCashSchema, req.body);
    const staffUserId = req.user!.userId;

    const updated = await withTransaction(staffUserId, async (client) => {
      const payRes = await client.query<{
        payment_id: string;
        restaurant_id: string;
        method_type: string;
        status: string;
        amount_expected: string;
        customer_id: string;
        order_number: string;
      }>(
        `SELECT p.payment_id, p.restaurant_id, p.method_type, p.status, p.amount_expected,
                o.customer_id, o.order_number
         FROM payments p
         JOIN orders o ON o.order_id = p.order_id
         WHERE p.payment_id = $1
         FOR UPDATE OF p`,
        [paymentId]
      );
      const pay = payRes.rows[0];
      if (!pay) {
        throw new AppError(404, 'Payment not found.', 'NOT_FOUND');
      }

      const member = await findActiveRestaurantMembership(pay.restaurant_id, staffUserId);
      if (!member) {
        throw new AppError(403, 'Active membership for this restaurant is required.', 'FORBIDDEN');
      }

      if (pay.method_type !== 'CASH') {
        throw new AppError(400, 'Cash confirmation applies only to CASH payments.');
      }
      if (pay.status !== 'UNPAID') {
        throw new AppError(400, `Cash payment is already in status ${pay.status}.`);
      }

      const expected = Number(pay.amount_expected);
      if (Math.abs(body.amount_confirmed - expected) > 0.001) {
        throw new AppError(
          400,
          `Confirmed cash amount must exactly match the full expected amount (${expected.toFixed(2)}).`
        );
      }

      const updRes = await client.query(
        `UPDATE payments
         SET status = 'CASH_RECEIVED',
             amount_confirmed = $1,
             verified_by = $2,
             verified_at = now(),
             review_remarks = $3,
             updated_at = now()
         WHERE payment_id = $4
         RETURNING *`,
        [body.amount_confirmed, staffUserId, body.remarks ?? null, paymentId]
      );

      await createNotification(client, {
        userId: pay.customer_id,
        title: `Cash Payment Confirmed for Order #${pay.order_number}`,
        message: `Restaurant confirmed receipt of PHP ${expected.toFixed(2)} cash payment.`,
        notificationType: 'PAYMENT_CASH_RECEIVED',
        relatedEntityType: 'PAYMENT',
        relatedEntityId: paymentId,
      });

      return updRes.rows[0];
    });

    res.json({
      payment: {
        ...updated,
        amount_expected: Number(updated.amount_expected),
        amount_confirmed: Number(updated.amount_confirmed),
      },
    });
  })
);

// Refund a VERIFIED or CASH_RECEIVED payment (Owner, Manager, or System Admin)
router.post(
  '/:paymentId/refund',
  authenticate,
  requireRole('RESTAURANT_OWNER', 'RESTAURANT_MANAGER', 'SYSTEM_ADMIN'),
  asyncHandler(async (req, res) => {
    const paymentId = parseUuidParam(req.params.paymentId, 'paymentId');
    const body = parseBody(refundSchema, req.body);
    const actorId = req.user!.userId;

    const updated = await withTransaction(actorId, async (client) => {
      const payRes = await client.query<{
        payment_id: string;
        restaurant_id: string;
        status: string;
        customer_id: string;
        order_number: string;
      }>(
        `SELECT p.payment_id, p.restaurant_id, p.status, o.customer_id, o.order_number
         FROM payments p
         JOIN orders o ON o.order_id = p.order_id
         WHERE p.payment_id = $1
         FOR UPDATE OF p`,
        [paymentId]
      );
      const pay = payRes.rows[0];
      if (!pay) {
        throw new AppError(404, 'Payment not found.', 'NOT_FOUND');
      }

      if (req.user!.role !== 'SYSTEM_ADMIN') {
        const member = await findActiveRestaurantMembership(pay.restaurant_id, actorId, [
          'RESTAURANT_OWNER',
          'RESTAURANT_MANAGER',
        ]);
        if (!member) {
          throw new AppError(403, 'Owner or manager membership is required.', 'FORBIDDEN');
        }
      }

      if (pay.status !== 'VERIFIED' && pay.status !== 'CASH_RECEIVED') {
        throw new AppError(400, `Cannot refund a payment with status ${pay.status}.`);
      }

      const updRes = await client.query(
        `UPDATE payments
         SET status = 'REFUNDED',
             review_remarks = $1,
             updated_at = now()
         WHERE payment_id = $2
         RETURNING *`,
        [body.remarks, paymentId]
      );

      await createNotification(client, {
        userId: pay.customer_id,
        title: `Payment Marked Refunded for Order #${pay.order_number}`,
        message: `Your payment record has been marked as REFUNDED: ${body.remarks}`,
        notificationType: 'PAYMENT_REFUNDED',
        relatedEntityType: 'PAYMENT',
        relatedEntityId: paymentId,
      });

      return updRes.rows[0];
    });

    res.json({
      payment: {
        ...updated,
        amount_expected: Number(updated.amount_expected),
        amount_confirmed:
          updated.amount_confirmed !== null ? Number(updated.amount_confirmed) : null,
      },
    });
  })
);

export default router;
