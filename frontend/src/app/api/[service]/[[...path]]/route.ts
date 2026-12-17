/**
 * Demo mode only (DEMO_IN_PROCESS=true): the browser's /api/<service>/... calls, answered by
 * the in-process services. Mirrors the Caddy gateway: the prefix is removed and
 * /internal routes are refused. Outside demo mode, next.config.ts rewrites these paths
 * before they reach this file (or Caddy handles them in Docker).
 */
import { SERVICES, type ServiceName } from '@modaragna/contracts';
import { callService, demoMode } from '@/lib/demo-backend';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const byPrefix = new Map<string, ServiceName>(Object.entries(SERVICES).map(([n, s]) => [s.prefix, n as ServiceName]));
const notFound = () => Response.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 });

async function handle(req: Request, { params }: { params: Promise<{ service: string; path?: string[] }> }) {
  if (!demoMode) return notFound();
  const { service, path = [] } = await params;
  const name = byPrefix.get(service);
  if (!name || path[0] === 'internal') return notFound();
  const url = new URL(req.url);
  const headers = new Headers(req.headers);
  const ip = req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (ip) headers.set('x-forwarded-for', ip);
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  return callService(name, req.method, `/${path.map(encodeURIComponent).join('/')}${url.search}`, headers, body);
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE, handle as HEAD };
