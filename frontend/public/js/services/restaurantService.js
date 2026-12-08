import { apiRequest } from '../core/apiClient.js';

export const restaurantService = {
  listPublic(params = {}) {
    return apiRequest('/restaurants', { params, auth: false });
  },

  listMine() {
    return apiRequest('/restaurants/mine');
  },

  getDetail(restaurantId) {
    return apiRequest(`/restaurants/${restaurantId}`);
  },

  create(payload) {
    return apiRequest('/restaurants', { method: 'POST', body: payload });
  },

  update(restaurantId, payload) {
    return apiRequest(`/restaurants/${restaurantId}`, { method: 'PATCH', body: payload });
  },

  resubmit(restaurantId) {
    return apiRequest(`/restaurants/${restaurantId}/resubmit`, { method: 'POST' });
  },

  uploadImage(restaurantId, { file, image_type = 'GALLERY', caption = '', display_order = 0 }) {
    const fd = new FormData();
    fd.append('image', file);
    fd.append('image_type', image_type);
    if (caption) fd.append('caption', caption);
    fd.append('display_order', String(display_order));
    return apiRequest(`/restaurants/${restaurantId}/images`, {
      method: 'POST',
      body: fd,
      isFormData: true,
    });
  },

  deleteImage(restaurantId, imageId) {
    return apiRequest(`/restaurants/${restaurantId}/images/${imageId}`, { method: 'DELETE' });
  },

  listBusinessDocuments(restaurantId) {
    return apiRequest(`/restaurants/${restaurantId}/business-documents`);
  },

  uploadBusinessDocument(restaurantId, { document_type, file }) {
    const fd = new FormData();
    fd.append('document_type', document_type);
    fd.append('document', file);
    return apiRequest(`/restaurants/${restaurantId}/business-documents`, {
      method: 'POST',
      body: fd,
      isFormData: true,
    });
  },

  getOperatingHours(restaurantId) {
    return apiRequest(`/restaurants/${restaurantId}/operating-hours`);
  },

  replaceOperatingHours(restaurantId, hours) {
    return apiRequest(`/restaurants/${restaurantId}/operating-hours`, {
      method: 'PUT',
      body: { hours },
    });
  },

  listClosures(restaurantId) {
    return apiRequest(`/restaurants/${restaurantId}/closures`);
  },

  createClosure(restaurantId, payload) {
    return apiRequest(`/restaurants/${restaurantId}/closures`, {
      method: 'POST',
      body: payload,
    });
  },

  deleteClosure(restaurantId, closureId) {
    return apiRequest(`/restaurants/${restaurantId}/closures/${closureId}`, { method: 'DELETE' });
  },

  listStaff(restaurantId) {
    return apiRequest(`/restaurants/${restaurantId}/staff`);
  },

  addStaff(restaurantId, payload) {
    return apiRequest(`/restaurants/${restaurantId}/staff`, { method: 'POST', body: payload });
  },

  updateStaff(restaurantId, membershipId, payload) {
    return apiRequest(`/restaurants/${restaurantId}/staff/${membershipId}`, {
      method: 'PATCH',
      body: payload,
    });
  },

  listPaymentMethods(restaurantId, params = {}) {
    return apiRequest(`/restaurants/${restaurantId}/payment-methods`, { params });
  },

  createPaymentMethod(restaurantId, payload, qrFile = null) {
    if (qrFile) {
      const fd = new FormData();
      fd.append('provider_name', payload.provider_name);
      if (payload.account_name) fd.append('account_name', payload.account_name);
      if (payload.account_number_masked) fd.append('account_number_masked', payload.account_number_masked);
      if (payload.payment_instructions) fd.append('payment_instructions', payload.payment_instructions);
      fd.append('is_active', String(payload.is_active ?? true));
      fd.append('qr_image', qrFile);
      return apiRequest(`/restaurants/${restaurantId}/payment-methods`, {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
    }
    return apiRequest(`/restaurants/${restaurantId}/payment-methods`, {
      method: 'POST',
      body: payload,
    });
  },

  updatePaymentMethod(restaurantId, methodId, payload, qrFile = null) {
    if (qrFile) {
      const fd = new FormData();
      for (const [k, v] of Object.entries(payload)) {
        if (v !== undefined && v !== null) fd.append(k, String(v));
      }
      fd.append('qr_image', qrFile);
      return apiRequest(`/restaurants/${restaurantId}/payment-methods/${methodId}`, {
        method: 'PATCH',
        body: fd,
        isFormData: true,
      });
    }
    return apiRequest(`/restaurants/${restaurantId}/payment-methods/${methodId}`, {
      method: 'PATCH',
      body: payload,
    });
  },
};
