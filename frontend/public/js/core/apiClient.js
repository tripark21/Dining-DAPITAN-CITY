import { resolveApiUrl } from './config.js';
import { store } from './store.js';

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message || 'Request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'API_ERROR';
    this.details = details;
  }
}

let refreshPromise = null;

async function attemptTokenRefresh() {
  const refreshToken = store.state.refreshToken;
  if (!refreshToken) return false;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(resolveApiUrl('/auth/refresh'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        if (!res.ok) {
          store.clearSession();
          return false;
        }
        const data = await res.json();
        if (data?.access_token) {
          store.setTokens(data.access_token, data.refresh_token || refreshToken);
          return true;
        }
        store.clearSession();
        return false;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

function buildQueryString(params) {
  if (!params) return '';
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

export async function apiRequest(path, options = {}) {
  const {
    method = 'GET',
    body = undefined,
    params = undefined,
    auth = true,
    isFormData = false,
    _retried = false,
  } = options;

  const url = `${resolveApiUrl(path)}${buildQueryString(params)}`;
  const headers = {};

  if (!isFormData && body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (auth && store.state.accessToken) {
    headers['Authorization'] = `Bearer ${store.state.accessToken}`;
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body:
        body === undefined
          ? undefined
          : isFormData
          ? body
          : JSON.stringify(body),
    });
  } catch (networkErr) {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the DAPITAN DINE server. Please check that the backend is running.'
    );
  }

  // Handle expired access token transparently via refresh endpoint
  if (response.status === 401 && auth && !_retried && store.state.refreshToken && !path.includes('/auth/login')) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiRequest(path, { ...options, _retried: true });
    }
  }

  if (response.status === 204) {
    return null;
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    data = await response.text();
  }

  if (!response.ok) {
    const errObj = data?.error || {};
    let message = errObj.message || `Request failed with status ${response.status}.`;
    if (errObj.details?.fieldErrors) {
      const firstFields = Object.entries(errObj.details.fieldErrors)
        .filter(([, msgs]) => Array.isArray(msgs) && msgs.length > 0)
        .map(([field, msgs]) => `${field}: ${msgs.join(', ')}`);
      if (firstFields.length > 0) {
        message = `${message} (${firstFields.join('; ')})`;
      }
    }
    throw new ApiError(response.status, errObj.code || 'HTTP_ERROR', message, errObj.details);
  }

  return data;
}

// Fetches images & private documents via CORS fetch + Bearer token so helmet CORP never blocks them
const blobCache = new Map();

export async function fetchAuthorizedBlob(pathOrUrl, { cache = true } = {}) {
  const url = resolveApiUrl(pathOrUrl);
  const scopeId = store.state.accessToken
    ? store.state.user?.user_id || 'auth'
    : 'anon';
  const cacheKey = `${url}::${scopeId}`;

  if (cache && blobCache.has(cacheKey)) {
    return blobCache.get(cacheKey);
  }

  const headers = {};
  if (store.state.accessToken) {
    headers['Authorization'] = `Bearer ${store.state.accessToken}`;
  }

  let res = await fetch(url, { method: 'GET', headers });
  if (res.status === 401 && store.state.refreshToken) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      headers['Authorization'] = `Bearer ${store.state.accessToken}`;
      res = await fetch(url, { method: 'GET', headers });
    }
  }

  if (!res.ok) {
    throw new ApiError(res.status, 'MEDIA_FETCH_ERROR', `Failed to load file (${res.status}).`);
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const entry = { objectUrl, contentType: blob.type || res.headers.get('content-type') || 'application/octet-stream' };

  if (cache) {
    blobCache.set(cacheKey, entry);
  }
  return entry;
}

export function clearMediaCache() {
  for (const entry of blobCache.values()) {
    try {
      URL.revokeObjectURL(entry.objectUrl);
    } catch {
      // ignore
    }
  }
  blobCache.clear();
}
