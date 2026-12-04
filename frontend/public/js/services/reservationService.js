import { apiRequest } from '../core/apiClient.js';

export const reservationService = {
  create(payload) {
    return apiRequest('/reservations', { method: 'POST', body: payload });
  },

  listMine(params = {}) {
    return apiRequest('/reservations/me', { params });
  },

  listForRestaurant(restaurantId, params = {}) {
    return apiRequest(`/reservations/restaurant/${restaurantId}`, { params });
  },

  getDetail(reservationId) {
    return apiRequest(`/reservations/${reservationId}`);
  },

  cancelPending(reservationId, reason) {
    return apiRequest(`/reservations/${reservationId}/cancel`, {
      method: 'POST',
      body: { reason },
    });
  },

  updateStatus(reservationId, { status, reason }) {
    return apiRequest(`/reservations/${reservationId}/status`, {
      method: 'PATCH',
      body: reason ? { status, reason } : { status },
    });
  },
};
