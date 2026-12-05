import { formatPagination } from './common.view';

export function formatPaymentRecord<
  T extends { amount_expected: unknown; amount_confirmed?: unknown },
>(payment: T) {
  return {
    ...payment,
    amount_expected: Number(payment.amount_expected),
    amount_confirmed:
      payment.amount_confirmed !== null && payment.amount_confirmed !== undefined
        ? Number(payment.amount_confirmed)
        : null,
  };
}

export function formatPaymentProof<T extends { payment_proof_id: string; payment_id: string }>(
  proof: T
) {
  return {
    ...proof,
    download_url: `/api/v1/payments/${proof.payment_id}/proofs/${proof.payment_proof_id}/file`,
  };
}

export function formatOrderPayments<
  TPayment extends { payment_id: string; amount_expected: unknown; amount_confirmed: unknown },
  TProof extends { payment_proof_id: string; payment_id: string },
  THistory extends { payment_id: string },
>(payments: TPayment[], proofs: TProof[], history: THistory[]) {
  const proofsMap = new Map<string, Array<ReturnType<typeof formatPaymentProof<TProof>>>>();
  const historyMap = new Map<string, THistory[]>();

  for (const proof of proofs) {
    const list = proofsMap.get(proof.payment_id) ?? [];
    list.push(formatPaymentProof(proof));
    proofsMap.set(proof.payment_id, list);
  }

  for (const h of history) {
    const list = historyMap.get(h.payment_id) ?? [];
    list.push(h);
    historyMap.set(h.payment_id, list);
  }

  return {
    payments: payments.map((p) => ({
      ...formatPaymentRecord(p),
      proofs: proofsMap.get(p.payment_id) ?? [],
      status_history: historyMap.get(p.payment_id) ?? [],
    })),
  };
}

export function formatRestaurantPayments<
  TPayment extends { amount_expected: unknown; amount_confirmed: unknown },
>(payments: TPayment[], page: number, limit: number, total: number) {
  return {
    payments: payments.map((p) => formatPaymentRecord(p)),
    pagination: formatPagination(page, limit, total),
  };
}

export function formatProofSubmission<
  TPayment extends { amount_expected: unknown },
  TProof extends { payment_proof_id: string; payment_id: string },
>(payment: TPayment, proof: TProof) {
  return {
    payment: {
      ...payment,
      amount_expected: Number(payment.amount_expected),
    },
    proof: formatPaymentProof(proof),
  };
}

export function formatProofReview<
  TPayment extends { amount_expected: unknown; amount_confirmed: unknown },
>(payment: TPayment, proof: Record<string, unknown>) {
  return {
    payment: formatPaymentRecord(payment),
    proof,
  };
}
