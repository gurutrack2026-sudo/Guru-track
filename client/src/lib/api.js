// Route production *.vercel.app traffic through the same-origin /api/* proxy defined in
// client/vercel.json so session cookies are always first-party (works on mobile Safari/Chrome/Brave),
// even if a legacy VITE_API_URL pointing at *.onrender.com is still set in Vercel env.
const isVercelHost =
  typeof window !== 'undefined' && /\.vercel\.app$/i.test(window.location.hostname);
const rawBase =
  !import.meta.env.DEV && isVercelHost
    ? ''
    : import.meta.env.VITE_API_URL !== undefined
    ? import.meta.env.VITE_API_URL
    : import.meta.env.DEV
    ? 'http://localhost:5000'
    : '';
export const API_BASE = rawBase.replace(/\/+$/, '');

// Per-session CSRF token kept strictly in JS memory (never in localStorage or sessionStorage)
let inMemoryCsrfToken = '';

export function setCsrfToken(token) {
  inMemoryCsrfToken = typeof token === 'string' ? token : '';
}

export function getCsrfToken() {
  return inMemoryCsrfToken;
}

export function resolveApiAssetUrl(pathOrUrl) {
  if (!pathOrUrl) return null;
  if (/^https?:\/\//i.test(pathOrUrl) || pathOrUrl.startsWith('data:') || pathOrUrl.startsWith('blob:')) {
    return pathOrUrl;
  }
  return `${API_BASE}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

export class ApiError extends Error {
  constructor(message, status, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseErrorResponse(res) {
  try {
    const data = await res.json();
    const err = data?.error || {};
    return new ApiError(
      err.message || `Request failed (${res.status})`,
      res.status,
      err.code || 'API_ERROR',
      err.details
    );
  } catch {
    return new ApiError(`Request failed (${res.status})`, res.status, 'API_ERROR');
  }
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function apiRequest(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const headers = new Headers(options.headers || {});

  if (STATE_CHANGING_METHODS.has(method) && inMemoryCsrfToken && !headers.has('X-CSRF-Token')) {
    headers.set('X-CSRF-Token', inMemoryCsrfToken);
  }

  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body === 'object') {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(body);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    method,
    headers,
    body,
    credentials: 'include',
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (options.responseType === 'blob') {
    const blob = await res.blob();
    const disposition = res.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename =
      res.headers.get('X-Export-Filename') || match?.[1] || 'download';
    return { blob, filename };
  }

  const text = await res.text();
  return text ? JSON.parse(text) : {};
}

export function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
