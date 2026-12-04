import { apiRequest } from '../core/apiClient.js';

export const reviewService = {
  submitRestaurantReview(payload) {
    return apiRequest('/reviews/restaurants', { method: 'POST', body: payload });
  },

  listRestaurantReviews(restaurantId, params = {}) {
    return apiRequest(`/reviews/restaurants/${restaurantId}`, { params, auth: false });
  },

  submitFoodReview(payload) {
    return apiRequest('/reviews/food', { method: 'POST', body: payload });
  },

  listFoodReviews(menuItemId, params = {}) {
    return apiRequest(`/reviews/menu-items/${menuItemId}`, { params, auth: false });
  },
};
