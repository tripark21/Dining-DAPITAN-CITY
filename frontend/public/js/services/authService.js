import { apiRequest, clearMediaCache } from '../core/apiClient.js';
import { store } from '../core/store.js';

export const authService = {
  getHealth() {
    return apiRequest('/health', { auth: false });
  },

  async loadPolicies() {
    const data = await apiRequest('/policies', { auth: false });
    if (data?.policies) {
      store.setPolicies(data.policies);
    }
    return data?.policies ?? null;
  },

  async register(payload) {
    const data = await apiRequest('/auth/register', {
      method: 'POST',
      body: payload,
      auth: false,
    });
    store.setTokens(data.access_token, data.refresh_token);
    await this.hydrateMe();
    return data;
  },

  async login(payload) {
    const data = await apiRequest('/auth/login', {
      method: 'POST',
      body: payload,
      auth: false,
    });
    store.setTokens(data.access_token, data.refresh_token);
    await this.hydrateMe();
    return data;
  },

  async hydrateMe() {
    if (!store.state.accessToken) {
      store.setSessionProfile(null);
      return null;
    }
    try {
      const me = await apiRequest('/auth/me');
      store.setSessionProfile(me);
      return me;
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        store.clearSession();
        clearMediaCache();
      }
      return null;
    }
  },

  async updateMe(payload) {
    const data = await apiRequest('/auth/me', {
      method: 'PATCH',
      body: payload,
    });
    await this.hydrateMe();
    return data;
  },

  changePassword(current_password, new_password) {
    return apiRequest('/auth/change-password', {
      method: 'POST',
      body: { current_password, new_password },
    });
  },

  logout() {
    store.clearSession();
    clearMediaCache();
  },
};
