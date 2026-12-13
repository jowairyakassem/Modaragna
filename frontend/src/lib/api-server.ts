import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { serviceUrl, type ServiceName } from '@modaragna/contracts';

export class ServiceError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/**
 * Calls a service from a server component with the signed-in person's access cookie.
 * The services check the token and the role; the web app never decides access on its own.
 */
export async function serverFetch<T>(service: ServiceName, path: string, init: RequestInit = {}): Promise<T> {
  const jar = await cookies();
  const access = jar.get('mod_at')?.value;
  if (!access) redirect('/login');
  const res = await fetch(`${serviceUrl(service)}${path}`, {
    ...init,
    cache: 'no-store',
    headers: { ...(init.headers ?? {}), cookie: `mod_at=${access}`, accept: 'application/json' },
  });
  if (res.status === 401) redirect('/login?expired=1');
  const body = res.headers.get('content-type')?.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    const err = (body as { error?: { code: string; message: string; details?: unknown } } | null)?.error;
    throw new ServiceError(res.status, err?.code ?? 'internal_error', err?.message ?? res.statusText, err?.details);
  }
  return body as T;
}

/** Same as serverFetch, but returns null instead of throwing when the service refuses or fails. */
export async function tryServerFetch<T>(service: ServiceName, path: string): Promise<T | null> {
  try {
    return await serverFetch<T>(service, path);
  } catch (e) {
    if (e instanceof ServiceError) return null;
    throw e;
  }
}
