import { apiRequest } from '../core/apiClient.js';

export const verificationService = {
  getMyVerifications() {
    return apiRequest('/verifications/me');
  },

  uploadDocument({ document_type, document_number, file }) {
    const fd = new FormData();
    fd.append('document_type', document_type);
    if (document_number && document_number.trim()) {
      fd.append('document_number', document_number.trim());
    }
    fd.append('document', file);
    return apiRequest('/verifications/documents', {
      method: 'POST',
      body: fd,
      isFormData: true,
    });
  },
};
