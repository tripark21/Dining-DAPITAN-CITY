import { apiRequest } from '../core/apiClient.js';

export const tableService = {
  list(restaurantId, params = {}) {
    return apiRequest(`/restaurants/${restaurantId}/tables`, { params });
  },

  create(restaurantId, payload) {
    return apiRequest(`/restaurants/${restaurantId}/tables`, { method: 'POST', body: payload });
  },

  update(restaurantId, tableId, payload) {
    return apiRequest(`/restaurants/${restaurantId}/tables/${tableId}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  deactivate(restaurantId, tableId) {
    return apiRequest(`/restaurants/${restaurantId}/tables/${tableId}`, { method: 'DELETE' });
  },

  uploadImage(restaurantId, tableId, { file, caption = '', display_order = 0 }) {
    const fd = new FormData();
    fd.append('image', file);
    if (caption) fd.append('caption', caption);
    fd.append('display_order', String(display_order));
    return apiRequest(`/restaurants/${restaurantId}/tables/${tableId}/images`, {
      method: 'POST',
      body: fd,
      isFormData: true,
    });
  },

  deleteImage(restaurantId, tableId, imageId) {
    return apiRequest(`/restaurants/${restaurantId}/tables/${tableId}/images/${imageId}`, {
      method: 'DELETE',
    });
  },
};
