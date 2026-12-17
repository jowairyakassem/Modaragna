'use client';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

let refreshing: Promise<boolean> | null = null;

/** Updated by the idle guard on every key press, click, scroll or touch. */
let lastActivity = Date.now();
export const IDLE_LIMIT_MS = 30 * 60_000;
export function markActivity() {
  lastActivity = Date.now();
}
export function idleFor() {
  return Date.now() - lastActivity;
}

/** Asks the user service for a new access token. Shared so parallel calls refresh once. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch('/api/users/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      setTimeout(() => (refreshing = null), 0);
    });
  return refreshing;
}

/** background: a poll the person did not ask for; on an ended session it fails quietly instead of going to sign-in. */
type Opts = Omit<RequestInit, 'body'> & { body?: unknown; raw?: boolean; background?: boolean };

/**
 * Browser calls go to /api/<service>/..., which the gateway routes to the service.
 * An expired access token is refreshed once; if that fails the person is sent to sign in.
 */
export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const { body, raw, background, ...rest } = opts;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const init: RequestInit = {
    ...rest,
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}),
      ...(rest.headers ?? {}),
    },
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  };
  let res = await fetch(`/api${path}`, init);
  if (res.status === 401 && !path.startsWith('/users/auth/')) {
    // Background polling must not keep an idle session alive, so only refresh after recent activity.
    if (idleFor() < IDLE_LIMIT_MS && (await refreshSession())) res = await fetch(`/api${path}`, init);
    if (res.status === 401) {
      if (background) throw new ApiError(401, 'session_expired', 'Session expired');
      window.location.assign(`/login?expired=1&next=${encodeURIComponent(location.pathname + location.search)}`);
      throw new ApiError(401, 'session_expired', 'Session expired');
    }
  }
  if (raw) return res as unknown as T;
  const isJson = res.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await res.json() : null;
  if (!res.ok) {
    const err = (data as { error?: { code: string; message: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'internal_error', err?.message ?? res.statusText, err?.details);
  }
  return data as T;
}
