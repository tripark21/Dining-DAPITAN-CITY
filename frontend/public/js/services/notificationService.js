import { apiRequest } from '../core/apiClient.js';
import { store } from '../core/store.js';

export const notificationService = {
  async list(params = {}) {
    const data = await apiRequest('/notifications', { params });
    if (typeof data?.unread_count === 'number') {
      store.setUnreadNotifications(data.unread_count);
    }
    return data;
  },

  async markRead(notificationId) {
    const data = await apiRequest(`/notifications/${notificationId}/read`, { method: 'PATCH' });
    await this.refreshUnreadCount();
    return data;
  },

  async markAllRead() {
    const data = await apiRequest('/notifications/read-all', { method: 'POST' });
    store.setUnreadNotifications(0);
    return data;
  },

  async refreshUnreadCount() {
    if (!store.state.accessToken) return 0;
    try {
      const data = await apiRequest('/notifications', { params: { page: 1, limit: 1 } });
      store.setUnreadNotifications(data?.unread_count ?? 0);
      return data?.unread_count ?? 0;
    } catch {
      return store.state.unreadNotifications;
    }
  },
};
