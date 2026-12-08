import { Request, Response } from 'express';
import { withTransaction } from '../db/pool';
import { PaymentModel } from '../models/payment.model';
import { RestaurantModel } from '../models/restaurant.model';
import { createNotification, notifyRestaurantMembers } from '../services/notification.service';
import {
  deletePrivateFileQuietly,
  savePrivateFile,
  sendPrivateFile,
} from '../services/storage.service';
import { AppError } from '../utils/errors';
import { parseBody, parseQuery, parseUuidParam } from '../utils/validation';
import {
  confirmCashSchema,
  createPaymentSchema,
  listRestaurantPaymentsQuery,
  refundSchema,
  reviewProofSchema,
  uploadProofBodySchema,
} from '../validators/payment.validator';
import {
  formatOrderPayments,
  formatPaymentRecord,
  formatProofReview,
  formatProofSubmission,
  formatRestaurantPayments,
} from '../views/payment.view';

export const PaymentController = {
  async createForOrder(req: Request, res: Response): Promise<void> {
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
      const order = await PaymentModel.findOrderForPaymentCreation(client, orderId);
      if (!order || order.customer_id !== customerId) {
        throw new AppError(404, 'Order not found.', 'NOT_FOUND');
      }
      if (order.status === 'CANCELLED' || order.status === 'REJECTED') {
        throw new AppError(400, `Cannot create payment for a ${order.status} order.`);
      }

      const hasActive = await PaymentModel.hasActivePaymentForOrder(client, orderId);
      if (hasActive) {
        throw new AppError(
          409,
          'An active or completed payment record already exists for this order.',
          'PAYMENT_ALREADY_EXISTS'
        );
      }

      return PaymentModel.insertPayment(client, {
        orderId,
        restaurantId: order.restaurant_id,
        restaurantPaymentMethodId:
          body.method_type === 'ONLINE' ? (body.restaurant_payment_method_id ?? null) : null,
        methodType: body.method_type,
        amountExpected: order.total_amount,
      });
    });

    res.status(201).json({
      payment: formatPaymentRecord(payment),
    });
  },

  async listByOrder(req: Request, res: Response): Promise<void> {
    const orderId = parseUuidParam(req.params.orderId, 'orderId');
    const order = await PaymentModel.findOrderOwnership(orderId);
    if (!order) {
      throw new AppError(404, 'Order not found.', 'NOT_FOUND');
    }

    const isCustomer = order.customer_id === req.user!.userId;
    const isAdmin = req.user!.role === 'SYSTEM_ADMIN';
    const isMember =
      !isCustomer && !isAdmin
        ? Boolean(await RestaurantModel.findActiveMembership(order.restaurant_id, req.user!.userId))
        : false;

    if (!isCustomer && !isAdmin && !isMember) {
      throw new AppError(403, 'Access denied to payment records for this order.', 'FORBIDDEN');
    }

    const payments = await PaymentModel.findByOrderId(orderId);
    const paymentIds = payments.map((p) => p.payment_id);

    const [proofs, history] = await Promise.all([
      PaymentModel.findProofsByPaymentIds(paymentIds),
      PaymentModel.findStatusHistoryByPaymentIds(paymentIds),
    ]);

    res.json(formatOrderPayments(payments, proofs, history));
  },

  async listByRestaurant(req: Request, res: Response): Promise<void> {
    const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
    const q = parseQuery(listRestaurantPaymentsQuery, req.query);
    const { rows, total } = await PaymentModel.listByRestaurant(restaurantId, q);
    res.json(formatRestaurantPayments(rows, q.page, q.limit, total));
  },

  async uploadProof(req: Request, res: Response): Promise<void> {
    const paymentId = parseUuidParam(req.params.paymentId, 'paymentId');
    if (!req.file) {
      throw new AppError(400, 'Payment proof file (field "proof") is required.', 'FILE_REQUIRED');
    }

    const body = parseBody(uploadProofBodySchema, req.body);
    const customerId = req.user!.userId;

    // P2-04: Validate ownership and eligibility BEFORE uploading bytes to private storage
    const eligibility = await PaymentModel.findProofEligibility(paymentId);
    if (!eligibility || eligibility.customer_id !== customerId) {
      throw new AppError(404, 'Payment record not found.', 'NOT_FOUND');
    }
    if (eligibility.method_type !== 'ONLINE') {
      throw new AppError(400, 'Payment proof uploads apply only to ONLINE payments.');
    }
    if (eligibility.order_status === 'CANCELLED' || eligibility.order_status === 'REJECTED') {
      throw new AppError(400, `Cannot submit proof for a ${eligibility.order_status} order.`);
    }
    if (eligibility.status !== 'UNPAID' && eligibility.status !== 'REJECTED') {
      throw new AppError(
        400,
        `Cannot submit payment proof while payment status is ${eligibility.status}.`
      );
    }

    const stored = await savePrivateFile('payment-proofs', req.file);

    try {
      const result = await withTransaction(customerId, async (client) => {
        const pay = await PaymentModel.findForProofSubmission(client, paymentId);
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

        const proof = await PaymentModel.insertPaymentProof(client, {
          paymentId,
          storageKey: stored.storageKey,
          originalFilename: stored.originalFilename,
          mimeType: stored.mimeType,
          fileSizeBytes: stored.fileSizeBytes,
          referenceNumber: body.reference_number ?? null,
        });

        const updatedPayment = await PaymentModel.markAwaitingVerification(
          client,
          paymentId,
          body.reference_number ?? null
        );

        await notifyRestaurantMembers(client, pay.restaurant_id, {
          title: `Payment Proof Submitted for Order #${pay.order_number}`,
          message: `Customer uploaded an online payment proof awaiting staff verification.`,
          notificationType: 'PAYMENT_PROOF_SUBMITTED',
          relatedEntityType: 'PAYMENT',
          relatedEntityId: paymentId,
        });

        return { payment: updatedPayment, proof };
      });

      res.status(201).json(formatProofSubmission(result.payment, result.proof));
    } catch (err) {
      await deletePrivateFileQuietly(stored.storageKey);
      throw err;
    }
  },

  async downloadProofFile(req: Request, res: Response): Promise<void> {
    const paymentId = parseUuidParam(req.params.paymentId, 'paymentId');
    const proofId = parseUuidParam(req.params.proofId, 'proofId');

    const proof = await PaymentModel.findProofFileAccessInfo(proofId, paymentId);
    if (!proof) {
      throw new AppError(404, 'Payment proof not found.', 'NOT_FOUND');
    }

    const isCustomer = proof.customer_id === req.user!.userId;
    const isAdmin = req.user!.role === 'SYSTEM_ADMIN';
    const isMember =
      !isCustomer && !isAdmin
        ? Boolean(await RestaurantModel.findActiveMembership(proof.restaurant_id, req.user!.userId))
        : false;

    if (!isCustomer && !isAdmin && !isMember) {
      throw new AppError(403, 'Access denied to this payment proof.', 'FORBIDDEN');
    }

    await sendPrivateFile(res, proof.storage_key, {
      mimeType: proof.mime_type,
      privateCache: true,
    });
  },

  async reviewProof(req: Request, res: Response): Promise<void> {
    const proofId = parseUuidParam(req.params.proofId, 'proofId');
    const body = parseBody(reviewProofSchema, req.body);
    const staffUserId = req.user!.userId;

    const result = await withTransaction(staffUserId, async (client) => {
      await PaymentModel.callReviewPaymentProof(client, {
        proofId,
        staffUserId,
        approve: body.approve,
        amountConfirmed: body.amount_confirmed ?? null,
        remarks: body.remarks ?? null,
      });

      const payment = await PaymentModel.findPaymentAndOrderByProofId(client, proofId);
      const proof = await PaymentModel.findProofSummaryById(client, proofId);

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

      return { payment, proof };
    });

    res.json(formatProofReview(result.payment, result.proof));
  },

  async confirmCash(req: Request, res: Response): Promise<void> {
    const paymentId = parseUuidParam(req.params.paymentId, 'paymentId');
    const body = parseBody(confirmCashSchema, req.body);
    const staffUserId = req.user!.userId;

    const updated = await withTransaction(staffUserId, async (client) => {
      const pay = await PaymentModel.findForCashConfirmation(client, paymentId);
      if (!pay) {
        throw new AppError(404, 'Payment not found.', 'NOT_FOUND');
      }

      const member = await RestaurantModel.findActiveMembership(pay.restaurant_id, staffUserId);
      if (!member) {
        throw new AppError(403, 'Active membership for this restaurant is required.', 'FORBIDDEN');
      }
      if (member.restaurantStatus === 'SUSPENDED' || member.restaurantStatus === 'INACTIVE') {
        throw new AppError(
          403,
          `This restaurant is currently ${member.restaurantStatus}. Payment confirmation is disabled.`,
          'RESTAURANT_SUSPENDED'
        );
      }

      if (pay.order_status === 'CANCELLED' || pay.order_status === 'REJECTED') {
        throw new AppError(
          400,
          `Cannot confirm cash payment for a ${pay.order_status} order.`,
          'INVALID_ORDER_STATUS'
        );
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

      const nextRow = await PaymentModel.markCashReceived(client, {
        paymentId,
        amountConfirmed: body.amount_confirmed,
        staffUserId,
        remarks: body.remarks ?? null,
      });

      await createNotification(client, {
        userId: pay.customer_id,
        title: `Cash Payment Confirmed for Order #${pay.order_number}`,
        message: `Restaurant confirmed receipt of PHP ${expected.toFixed(2)} cash payment.`,
        notificationType: 'PAYMENT_CASH_RECEIVED',
        relatedEntityType: 'PAYMENT',
        relatedEntityId: paymentId,
      });

      return nextRow;
    });

    res.json({ payment: formatPaymentRecord(updated) });
  },

  async refund(req: Request, res: Response): Promise<void> {
    const paymentId = parseUuidParam(req.params.paymentId, 'paymentId');
    const body = parseBody(refundSchema, req.body);
    const actorId = req.user!.userId;

    const updated = await withTransaction(actorId, async (client) => {
      const pay = await PaymentModel.findForRefund(client, paymentId);
      if (!pay) {
        throw new AppError(404, 'Payment not found.', 'NOT_FOUND');
      }

      if (req.user!.role !== 'SYSTEM_ADMIN') {
        const member = await RestaurantModel.findActiveMembership(pay.restaurant_id, actorId, [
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

      const nextRow = await PaymentModel.markRefunded(client, paymentId, body.remarks);

      await createNotification(client, {
        userId: pay.customer_id,
        title: `Payment Marked Refunded for Order #${pay.order_number}`,
        message: `Your payment record has been marked as REFUNDED: ${body.remarks}`,
        notificationType: 'PAYMENT_REFUNDED',
        relatedEntityType: 'PAYMENT',
        relatedEntityId: paymentId,
      });

      return nextRow;
    });

    res.json({ payment: formatPaymentRecord(updated) });
  },
};
