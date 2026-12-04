import { apiRequest } from '../core/apiClient.js';

export const menuService = {
  listCategories(restaurantId, params = {}) {
    return apiRequest(`/restaurants/${restaurantId}/menu/categories`, { params });
  },

  createCategory(restaurantId, payload) {
    return apiRequest(`/restaurants/${restaurantId}/menu/categories`, {
      method: 'POST',
      body: payload,
    });
  },

  updateCategory(restaurantId, categoryId, payload) {
    return apiRequest(`/restaurants/${restaurantId}/menu/categories/${categoryId}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  deactivateCategory(restaurantId, categoryId) {
    return apiRequest(`/restaurants/${restaurantId}/menu/categories/${categoryId}`, {
      method: 'DELETE',
    });
  },

  listItems(restaurantId, params = {}) {
    return apiRequest(`/restaurants/${restaurantId}/menu/items`, { params });
  },

  getItem(restaurantId, menuItemId) {
    return apiRequest(`/restaurants/${restaurantId}/menu/items/${menuItemId}`);
  },

  createItem(restaurantId, payload) {
    return apiRequest(`/restaurants/${restaurantId}/menu/items`, {
      method: 'POST',
      body: payload,
    });
  },

  updateItem(restaurantId, menuItemId, payload) {
    return apiRequest(`/restaurants/${restaurantId}/menu/items/${menuItemId}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  deleteItem(restaurantId, menuItemId) {
    return apiRequest(`/restaurants/${restaurantId}/menu/items/${menuItemId}`, {
      method: 'DELETE',
    });
  },

  uploadItemImage(restaurantId, menuItemId, { file, caption = '', display_order = 0 }) {
    const fd = new FormData();
    fd.append('image', file);
    if (caption) fd.append('caption', caption);
    fd.append('display_order', String(display_order));
    return apiRequest(`/restaurants/${restaurantId}/menu/items/${menuItemId}/images`, {
      method: 'POST',
      body: fd,
      isFormData: true,
    });
  },

  deleteItemImage(restaurantId, menuItemId, imageId) {
    return apiRequest(
      `/restaurants/${restaurantId}/menu/items/${menuItemId}/images/${imageId}`,
      { method: 'DELETE' }
    );
  },
};
