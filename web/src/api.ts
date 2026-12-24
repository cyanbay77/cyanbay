// API client: keeps the sign-in tokens, refreshes the access token once when it expires,
// and turns errors into readable messages. In production set VITE_API_URL to the API address.
const BASE = (import.meta.env.VITE_API_URL as string | undefined) || '/api';

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

const store = {
  get access() { return localStorage.getItem('cb.access'); },
  get refresh() { return localStorage.getItem('cb.refresh'); },
  set(a: string, r: string) { localStorage.setItem('cb.access', a); localStorage.setItem('cb.refresh', r); },
  clear() { localStorage.removeItem('cb.access'); localStorage.removeItem('cb.refresh'); },
};
export const tokens = store;

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  if (!store.refresh) return false;
  refreshing ??= (async () => {
    try {
      const r = await fetch(BASE + '/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: store.refresh }) });
      if (!r.ok) { store.clear(); return false; }
      const d = await r.json(); store.set(d.accessToken, d.refreshToken); return true;
    } finally { setTimeout(() => (refreshing = null), 0); }
  })();
  return refreshing;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; query?: Record<string, string | number | undefined | null> } = {}, retry = true): Promise<T> {
  const q = opts.query ? '?' + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)])).toString() : '';
  const form = opts.body instanceof FormData; // the browser sets the content type of a file upload itself
  const r = await fetch(BASE + path + q, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), ...(store.access ? { Authorization: 'Bearer ' + store.access } : {}) },
    body: form ? (opts.body as FormData) : opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401 && retry && !path.startsWith('/auth/') && (await refresh())) return api<T>(path, opts, false);
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (!r.ok) {
    const m = data?.message;
    if (r.status === 401) { store.clear(); window.dispatchEvent(new Event('cb:signed-out')); }
    throw new ApiError(Array.isArray(m) ? m.join(' ') : m || 'Something went wrong.', r.status, data?.error);
  }
  return data as T;
}

export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const put = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'PUT', body });
export const del = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });
export const patch = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'PATCH', body });
