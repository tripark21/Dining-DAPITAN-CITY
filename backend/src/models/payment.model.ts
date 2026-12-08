import { PoolClient } from 'pg';
import { query } from '../db/pool';
import { PaymentMethodType } from '../types/domain';
import { ListRestaurantPaymentsQuery } from '../validators/payment.validator';

export interface PaymentMonetaryRow {
  payment_id: string;
  amount_expected: string | number;
  amount_confirmed: string | number | null;
  [key: string]: unknown;
}

export const PaymentModel = {
  async insertPayment(
    client: PoolClient,
    input: {
      orderId: string;
      restaurantId: string;
      restaurantPaymentMethodId: string | null;
      methodType: PaymentMethodType;
      amountExpected: string | number;
    }
  ) {
    const insertRes = await client.query<PaymentMonetaryRow>(
      `INSERT INTO payments
         (order_id, restaurant_id, restaurant_payment_method_id, method_type, amount_expected, status)
       VALUES ($1, $2, $3, $4::payment_method_type, $5, 'UNPAID')
       RETURNING *`,
      [
        input.orderId,
        input.restaurantId,
        input.restaurantPaymentMethodId,
        input.methodType,
        input.amountExpected,
      ]
    );
    return insertRes.rows[0];
  },

  async findOrderForPaymentCreation(client: PoolClient, orderId: string) {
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
    return orderRes.rows[0] ?? null;
  },

  async hasActivePaymentForOrder(client: PoolClient, orderId: string): Promise<boolean> {
    const existingActive = await client.query(
      `SELECT 1 FROM payments
       WHERE order_id = $1 AND status IN ('UNPAID', 'AWAITING_VERIFICATION', 'VERIFIED', 'CASH_RECEIVED')
       LIMIT 1`,
      [orderId]
    );
    return Boolean(existingActive.rowCount && existingActive.rowCount > 0);
  },

  async findOrderOwnership(orderId: string) {
    const orderRes = await query<{ customer_id: string; restaurant_id: string }>(
      `SELECT customer_id, restaurant_id FROM orders WHERE order_id = $1`,
      [orderId]
    );
    return orderRes.rows[0] ?? null;
  },

  async findLatestActiveForOrder(client: PoolClient, orderId: string) {
    const res = await client.query<{
      payment_id: string;
      method_type: PaymentMethodType;
      status: string;
    }>(
      `SELECT payment_id, method_type, status
       FROM payments
       WHERE order_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [orderId]
    );
    return res.rows[0] ?? null;
  },

  async findProofEligibility(paymentId: string) {
    const res = await query<{
      payment_id: string;
      customer_id: string;
      method_type: string;
      status: string;
      order_status: string;
    }>(
      `SELECT p.payment_id, o.customer_id, p.method_type, p.status, o.status AS order_status
       FROM payments p
       JOIN orders o ON o.order_id = p.order_id
       WHERE p.payment_id = $1`,
      [paymentId]
    );
    return res.rows[0] ?? null;
  },

  async findByOrderId(orderId: string) {
    const paymentsRes = await query<PaymentMonetaryRow>(
      `SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at DESC`,
      [orderId]
    );
    return paymentsRes.rows;
  },

  async findProofsByPaymentIds(paymentIds: string[]) {
    if (paymentIds.length === 0) return [];
    const proofsRes = await query<
      { payment_proof_id: string; payment_id: string } & Record<string, unknown>
    >(
      `SELECT payment_proof_id, payment_id, original_filename, mime_type, file_size_bytes,
              reference_number, submitted_at, status, reviewed_by, reviewed_at, review_remarks
       FROM payment_proofs
       WHERE payment_id = ANY($1::uuid[])
       ORDER BY submitted_at DESC`,
      [paymentIds]
    );
    return proofsRes.rows;
  },

  async findStatusHistoryByPaymentIds(paymentIds: string[]) {
    if (paymentIds.length === 0) return [];
    const histRes = await query<{ payment_id: string } & Record<string, unknown>>(
      `SELECT * FROM payment_status_history
       WHERE payment_id = ANY($1::uuid[])
       ORDER BY changed_at ASC`,
      [paymentIds]
    );
    return histRes.rows;
  },

  async listByRestaurant(restaurantId: string, q: ListRestaurantPaymentsQuery) {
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

    const listRes = await query<PaymentMonetaryRow>(
      `SELECT v.*, o.order_number, o.status AS order_status
       FROM vw_restaurant_payment_summary v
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

  async findForProofSubmission(client: PoolClient, paymentId: string) {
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
    return payRes.rows[0] ?? null;
  },

  async insertPaymentProof(
    client: PoolClient,
    input: {
      paymentId: string;
      storageKey: string;
      originalFilename: string;
      mimeType: string;
      fileSizeBytes: number;
      referenceNumber: string | null;
    }
  ) {
    const proofRes = await client.query<
      { payment_proof_id: string; payment_id: string } & Record<string, unknown>
    >(
      `INSERT INTO payment_proofs
         (payment_id, storage_key, original_filename, mime_type, file_size_bytes, reference_number, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'SUBMITTED')
       RETURNING payment_proof_id, payment_id, original_filename, mime_type, file_size_bytes,
                 reference_number, submitted_at, status`,
      [
        input.paymentId,
        input.storageKey,
        input.originalFilename,
        input.mimeType,
        input.fileSizeBytes,
        input.referenceNumber,
      ]
    );
    return proofRes.rows[0];
  },

  async markAwaitingVerification(
    client: PoolClient,
    paymentId: string,
    referenceNumber: string | null
  ) {
    const updPay = await client.query<PaymentMonetaryRow>(
      `UPDATE payments
       SET status = 'AWAITING_VERIFICATION',
           reference_number = COALESCE($1, reference_number),
           updated_at = now()
       WHERE payment_id = $2
       RETURNING *`,
      [referenceNumber, paymentId]
    );
    return updPay.rows[0];
  },

  async findProofFileAccessInfo(proofId: string, paymentId: string) {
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
    return proofRes.rows[0] ?? null;
  },

  async callReviewPaymentProof(
    client: PoolClient,
    input: {
      proofId: string;
      staffUserId: string;
      approve: boolean;
      amountConfirmed: number | null;
      remarks: string | null;
    }
  ): Promise<void> {
    await client.query(
      `CALL dapitan_dine.sp_review_payment_proof($1::uuid, $2::uuid, $3::boolean, $4::numeric, $5::text)`,
      [
        input.proofId,
        input.staffUserId,
        input.approve,
        input.amountConfirmed,
        input.remarks,
      ]
    );
  },

  async findPaymentAndOrderByProofId(client: PoolClient, proofId: string) {
    const detailRes = await client.query<
      PaymentMonetaryRow & { customer_id: string; order_number: string }
    >(
      `SELECT p.*, o.customer_id, o.order_number
       FROM payment_proofs pp
       JOIN payments p ON p.payment_id = pp.payment_id
       JOIN orders o ON o.order_id = p.order_id
       WHERE pp.payment_proof_id = $1`,
      [proofId]
    );
    return detailRes.rows[0];
  },

  async findProofSummaryById(client: PoolClient, proofId: string) {
    const proofRes = await client.query(
      `SELECT payment_proof_id, payment_id, original_filename, mime_type, reference_number,
              submitted_at, status, reviewed_by, reviewed_at, review_remarks
       FROM payment_proofs WHERE payment_proof_id = $1`,
      [proofId]
    );
    return proofRes.rows[0];
  },

  async findForCashConfirmation(client: PoolClient, paymentId: string) {
    const payRes = await client.query<{
      payment_id: string;
      restaurant_id: string;
      method_type: string;
      status: string;
      amount_expected: string;
      customer_id: string;
      order_number: string;
      order_status: string;
    }>(
      `SELECT p.payment_id, p.restaurant_id, p.method_type, p.status, p.amount_expected,
              o.customer_id, o.order_number, o.status AS order_status
       FROM payments p
       JOIN orders o ON o.order_id = p.order_id
       WHERE p.payment_id = $1
       FOR UPDATE OF p, o`,
      [paymentId]
    );
    return payRes.rows[0] ?? null;
  },

  async markCashReceived(
    client: PoolClient,
    input: {
      paymentId: string;
      amountConfirmed: number;
      staffUserId: string;
      remarks: string | null;
    }
  ) {
    const updRes = await client.query<PaymentMonetaryRow>(
      `UPDATE payments
       SET status = 'CASH_RECEIVED',
           amount_confirmed = $1,
           verified_by = $2,
           verified_at = now(),
           review_remarks = $3,
           updated_at = now()
       WHERE payment_id = $4
       RETURNING *`,
      [input.amountConfirmed, input.staffUserId, input.remarks, input.paymentId]
    );
    return updRes.rows[0];
  },

  async findForRefund(client: PoolClient, paymentId: string) {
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
    return payRes.rows[0] ?? null;
  },

  async markRefunded(client: PoolClient, paymentId: string, remarks: string) {
    const updRes = await client.query<PaymentMonetaryRow>(
      `UPDATE payments
       SET status = 'REFUNDED',
           review_remarks = $1,
           updated_at = now()
       WHERE payment_id = $2
       RETURNING *`,
      [remarks, paymentId]
    );
    return updRes.rows[0];
  },
};
