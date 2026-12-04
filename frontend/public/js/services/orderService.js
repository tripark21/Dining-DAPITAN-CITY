import { apiRequest } from '../core/apiClient.js';

export const orderService = {
  create(payload) {
    return apiRequest('/orders', { method: 'POST', body: payload });
  },

  listMine(params = {}) {
    return apiRequest('/orders/me', { params });
  },

  listForRestaurant(restaurantId, params = {}) {
    return apiRequest(`/orders/restaurant/${restaurantId}`, { params });
  },

  getDetail(orderId) {
    return apiRequest(`/orders/${orderId}`);
  },

  cancelPending(orderId, reason) {
    return apiRequest(`/orders/${orderId}/cancel`, {
      method: 'POST',
      body: { reason },
    });
  },

  updateStatus(orderId, { status, reason }) {
    return apiRequest(`/orders/${orderId}/status`, {
      method: 'PATCH',
      body: reason ? { status, reason } : { status },
    });
  },

  updateDelivery(orderId, payload) {
    return apiRequest(`/orders/${orderId}/delivery`, {
      method: 'PATCH',
      body: payload,
    });
  },

  // Customer Delivery Addresses
  listDeliveryAddresses() {
    return apiRequest('/delivery-addresses');
  },

  createDeliveryAddress(payload) {
    return apiRequest('/delivery-addresses', { method: 'POST', body: payload });
  },

  updateDeliveryAddress(addressId, payload) {
    return apiRequest(`/delivery-addresses/${addressId}`, { method: 'PATCH', body: payload });
  },

  deleteDeliveryAddress(addressId) {
    return apiRequest(`/delivery-addresses/${addressId}`, { method: 'DELETE' });
  },
};
