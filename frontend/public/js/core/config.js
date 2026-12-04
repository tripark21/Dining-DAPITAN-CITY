export function getApiBaseUrl() {
  if (typeof globalThis !== 'undefined' && globalThis.__DAPITAN_API_BASE_URL__) {
    return String(globalThis.__DAPITAN_API_BASE_URL__).replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.__DAPITAN_CONFIG__?.API_BASE_URL) {
    return String(window.__DAPITAN_CONFIG__.API_BASE_URL).replace(/\/+$/, '');
  }
  return 'http://localhost:4000/api/v1';
}

export function resolveApiUrl(pathOrUrl) {
  const base = getApiBaseUrl();
  if (!pathOrUrl) return '';
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  // Backend returns paths starting with /api/v1/...
  if (pathOrUrl.startsWith('/api/v1/')) {
    return `${base}${pathOrUrl.slice('/api/v1'.length)}`;
  }
  if (pathOrUrl.startsWith('/')) {
    return `${base}${pathOrUrl}`;
  }
  return `${base}/${pathOrUrl}`;
}
