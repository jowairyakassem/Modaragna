import { serviceUrl, type ServiceName } from '@modaragna/contracts';
import { signServiceToken } from './auth.js';
import { HttpError } from './errors.js';

export type ServiceClient = <T = unknown>(
  target: ServiceName,
  path: string,
  init?: { method?: string; body?: unknown; timeoutMs?: number; query?: Record<string, string | number | undefined> },
) => Promise<T>;

/** Calls another service's /internal API with a short-lived service token (Table 2.7 dependencies). */
export function createServiceClient(self: string, secret: string): ServiceClient {
  return async (target, path, init = {}) => {
    const url = new URL(path, serviceUrl(target));
    for (const [k, v] of Object.entries(init.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const token = await signServiceToken(self, secret);
    const res = await fetch(url, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { authorization: `Service ${token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.timeoutMs ?? 5000),
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const err = data?.error ?? {};
      throw new HttpError(res.status === 404 ? 404 : 502, err.code ?? 'upstream_error', `${target}: ${err.message ?? res.statusText}`);
    }
    return data as never;
  };
}
