// API client: keeps the sign-in tokens, refreshes the access token once when it expires, and turns errors into
// readable messages. In production set VITE_API_URL to the API address.
const BASE = (import.meta.env.VITE_API_URL as string | undefined) || '/api';

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

// own names, so this app and the management web app can be signed in side by side
const ACCESS = 'cb.branch.access', REFRESH = 'cb.branch.refresh';
export const tokens = {
  get access() { return localStorage.getItem(ACCESS); },
  get refresh() { return localStorage.getItem(REFRESH); },
  set(a: string, r: string) { localStorage.setItem(ACCESS, a); localStorage.setItem(REFRESH, r); },
  clear() { localStorage.removeItem(ACCESS); localStorage.removeItem(REFRESH); },
};

const send = async (url: string, init: RequestInit) => {
  try { return await fetch(BASE + url, init); } catch { throw new ApiError('No connection. Check the internet and try again.', 0); }
};

let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  if (!tokens.refresh) return Promise.resolve(false);
  refreshing ??= (async () => {
    try {
      const r = await send('/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: tokens.refresh }) });
      if (!r.ok) return false;
      const d = await r.json(); tokens.set(d.accessToken, d.refreshToken); return true;
    } finally { setTimeout(() => (refreshing = null), 0); }
  })();
  return refreshing;
}

type Opts = { method?: string; body?: unknown; query?: Record<string, string | number | undefined> };
export async function api<T = any>(path: string, opts: Opts = {}, retry = true): Promise<T> {
  const q = opts.query ? '?' + new URLSearchParams(Object.entries(opts.query).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)])) : '';
  const r = await send(path + q, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(tokens.access ? { Authorization: 'Bearer ' + tokens.access } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401 && retry && !path.startsWith('/auth/staff') && !path.startsWith('/auth/otp') && (await refresh())) return api<T>(path, opts, false);
  let data: any = null;
  try { const t = await r.text(); data = t ? JSON.parse(t) : null; } catch { /* not JSON: a proxy or server error page */ }
  if (!r.ok) {
    const m = data?.message;
    if (r.status === 401 && tokens.access) { tokens.clear(); window.dispatchEvent(new Event('cb:signed-out')); }
    throw new ApiError(Array.isArray(m) ? m.join(' ') : m || 'The server did not answer. Try again.', r.status, data?.error);
  }
  return data as T;
}

export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body });
export const patch = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: 'PATCH', body });
export const errText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
