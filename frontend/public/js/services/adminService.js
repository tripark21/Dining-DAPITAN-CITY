import { apiRequest } from '../core/apiClient.js';

export const adminService = {
  listUsers(params = {}) {
    return apiRequest('/admin/users', { params });
  },

  updateUserStatus(userId, is_active) {
    return apiRequest(`/admin/users/${userId}/status`, {
      method: 'PATCH',
      body: { is_active },
    });
  },

  listVerifications(params = {}) {
    return apiRequest('/admin/verifications', { params });
  },

  reviewVerification(verificationRecordId, { status, review_remarks }) {
    return apiRequest(`/admin/verifications/${verificationRecordId}/review`, {
      method: 'POST',
      body: {
        status,
        ...(review_remarks ? { review_remarks } : {}),
      },
    });
  },

  listRestaurants(params = {}) {
    return apiRequest('/admin/restaurants', { params });
  },

  decideRestaurant(restaurantId, { decision, business_document_id, remarks }) {
    return apiRequest(`/admin/restaurants/${restaurantId}/decision`, {
      method: 'POST',
      body: {
        decision,
        ...(business_document_id ? { business_document_id } : {}),
        ...(remarks ? { remarks } : {}),
      },
    });
  },

  emergencyCancel({ target, record_id, reason }) {
    return apiRequest('/admin/emergency-cancel', {
      method: 'POST',
      body: { target, record_id, reason },
    });
  },

  expirePendingReservations() {
    return apiRequest('/admin/reservations/expire-pending', { method: 'POST' });
  },

  moderateReview(reviewType, reviewId, { status, reason }) {
    return apiRequest(`/admin/reviews/${reviewType}/${reviewId}/moderate`, {
      method: 'POST',
      body: { status, reason },
    });
  },

  listAuditLogs(params = {}) {
    return apiRequest('/admin/audit-logs', { params });
  },
};
