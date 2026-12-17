/**
 * Demo host runner: every service in one Node process, behind one public port.
 *
 * Small hosts (for example Render's free plan: one port, 512 MB) cannot run 14 containers.
 * This starts each service on its usual local port and puts a small gateway in front that
 * does what infra/caddy/Caddyfile does: /api/<prefix>/... goes to that service with the
 * prefix removed, and /api/<prefix>/internal/... is refused. Not for production: use the
 * Docker Compose stack there.
 *
 * Settings, on top of the usual ones (docs/environment.md):
 *   PORT              public port (the host sets it)
 *   DATABASE_URL      one database for every service; each still uses only its own schema
 *   SEED_ON_START     "true" loads the labelled demo data when the database has no users
 *   DB_POOL_MAX       connections per service (default 3 here)
 *   JWT_KEY_SEED      any long random string; used to derive the Ed25519 signing key when
 *                     JWT_PRIVATE_KEY is not set (hosts can generate a string, not a PEM key)
 */
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createHash, createPrivateKey } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SERVICES, type ServiceName } from '@modaragna/contracts';
import { createDb } from '@modaragna/service-kit';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const publicPort = Number(process.env.PORT ?? 10000);
// Each service reads PORT for its own port; here every service keeps its default.
delete process.env.PORT;
process.env.HOST = '127.0.0.1';
process.env.DB_POOL_MAX ??= '3';
if (!process.env.JWT_PRIVATE_KEY && process.env.JWT_KEY_SEED) {
  // PKCS#8 wrapper for a raw 32-byte Ed25519 seed (RFC 8410).
  const seed = createHash('sha256').update(process.env.JWT_KEY_SEED).digest();
  const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
  process.env.JWT_PRIVATE_KEY = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }).export({ format: 'pem', type: 'pkcs8' }).toString();
}

const FOLDERS: Record<ServiceName, string> = {
  user: 'user-service', campus: 'campus-service', occupancy: 'occupancy-service', twin: 'twin-service',
  prediction: 'prediction-service', energy: 'energy-service', lecture: 'lecture-service', minutes: 'minutes-service',
  search: 'search-service', notification: 'notification-service', report: 'report-service',
  timetable: 'timetable-service', attendance: 'attendance-service', externals: 'externals-sim',
  allocation: 'allocation-service', access: 'access-service',
};
const byPrefix = new Map<string, number>(Object.entries(SERVICES).map(([name, s]) => [s.prefix, s.port]));
let ready = false;

/* ---------- gateway: starts first so the host sees the port open during start-up ---------- */
const gateway = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://local');
  if (url.pathname === '/healthz') {
    res.writeHead(ready ? 200 : 503, { 'content-type': 'text/plain' }).end(ready ? 'ok' : 'starting');
    return;
  }
  const m = /^\/api\/([a-z]+)(\/.*)?$/.exec(url.pathname);
  const port = m ? byPrefix.get(m[1]!) : undefined;
  const rest = m?.[2] ?? '/';
  if (!m || !port || /^\/internal(\/|$)/.test(rest)) {
    res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not_found"}');
    return;
  }
  if (!ready) {
    res.writeHead(503, { 'content-type': 'application/json', 'retry-after': '5' }).end('{"error":"starting"}');
    return;
  }
  const forwarded = [req.headers['x-forwarded-for'], req.socket.remoteAddress].filter(Boolean).join(', ');
  const upstream = http.request(
    { host: '127.0.0.1', port, method: req.method, path: rest + url.search, headers: { ...req.headers, 'x-forwarded-for': forwarded } },
    (up) => {
      res.writeHead(up.statusCode ?? 502, up.headers);
      up.pipe(res);
    },
  );
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    res.end('{"error":"service_unavailable"}');
  });
  req.pipe(upstream); // streams uploads; nothing is buffered here
});
gateway.listen(publicPort, '0.0.0.0', () => console.log(`gateway on :${publicPort}`));

/* ---------- database: the shared extensions infra/postgres/01-service-roles.sh would create ---------- */
async function prepareDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) return;
  const sql = createDb(url, 'public', 1);
  try {
    // All three are trusted extensions, so the database owner can create them without superuser rights.
    await sql.unsafe('create extension if not exists citext; create extension if not exists pg_trgm; create extension if not exists btree_gist;');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/* ---------- demo data ---------- */
async function seed() {
  if (process.env.SEED_ON_START !== 'true') return;
  const env = { ...process.env, DATABASE_URL_TEMPLATE: process.env.DATABASE_URL_TEMPLATE ?? process.env.DATABASE_URL };
  await new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', path.join(root, 'tools/seed/src/seed.ts')], { env, stdio: 'inherit', cwd: path.join(root, 'tools/all-in-one') });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`seed exited with ${code}`))));
  });
}

/* ---------- services ---------- */
type Ctx = { app: { listen(o: { port: number; host: string }): Promise<string> }; config: { PORT: number } };
async function load(name: ServiceName): Promise<Ctx> {
  const dir = path.join(root, 'services', FOLDERS[name], 'src');
  if (name === 'user') {
    const { config } = await import(path.join(dir, 'config.ts'));
    const { buildApp } = await import(path.join(dir, 'app.ts'));
    return buildApp(config());
  }
  const { buildApp } = await import(path.join(dir, 'main.ts'));
  return buildApp();
}

await prepareDatabase();
await seed();
// The user service first: the others fetch its signing key.
const order: ServiceName[] = ['user', ...(Object.keys(FOLDERS) as ServiceName[]).filter((n) => n !== 'user')];
for (const name of order) {
  const ctx = await load(name);
  await ctx.app.listen({ port: SERVICES[name].port, host: '127.0.0.1' });
  console.log(`${name} on 127.0.0.1:${SERVICES[name].port}`);
}
ready = true;
console.log('all services ready');

const stop = () => {
  gateway.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
