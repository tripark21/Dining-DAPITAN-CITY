import { apiRequest } from '../core/apiClient.js';

export const paymentService = {
  createForOrder(orderId, payload) {
    return apiRequest(`/payments/orders/${orderId}`, { method: 'POST', body: payload });
  },

  listForOrder(orderId) {
    return apiRequest(`/payments/orders/${orderId}`);
  },

  listForRestaurant(restaurantId, params = {}) {
    return apiRequest(`/payments/restaurant/${restaurantId}`, { params });
  },

  uploadProof(paymentId, { file, reference_number }) {
    const fd = new FormData();
    fd.append('proof', file);
    if (reference_number && reference_number.trim()) {
      fd.append('reference_number', reference_number.trim());
    }
    return apiRequest(`/payments/${paymentId}/proofs`, {
      method: 'POST',
      body: fd,
      isFormData: true,
    });
  },

  reviewProof(proofId, { approve, amount_confirmed, remarks }) {
    const body = { approve };
    if (amount_confirmed !== undefined && amount_confirmed !== null && amount_confirmed !== '') {
      body.amount_confirmed = Number(amount_confirmed);
    }
    if (remarks && remarks.trim()) {
      body.remarks = remarks.trim();
    }
    return apiRequest(`/payments/proofs/${proofId}/review`, {
      method: 'POST',
      body,
    });
  },

  confirmCash(paymentId, { amount_confirmed, remarks }) {
    return apiRequest(`/payments/${paymentId}/confirm-cash`, {
      method: 'POST',
      body: {
        amount_confirmed: Number(amount_confirmed),
        ...(remarks ? { remarks } : {}),
      },
    });
  },

  refund(paymentId, remarks) {
    return apiRequest(`/payments/${paymentId}/refund`, {
      method: 'POST',
      body: { remarks },
    });
  },
};
