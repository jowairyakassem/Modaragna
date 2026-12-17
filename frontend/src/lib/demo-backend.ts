/**
 * Demo mode (DEMO_IN_PROCESS=true): every backend service runs inside this web app's own
 * server process, so the whole demo fits on Vercel's free plan. Requests that would go to
 * http://127.0.0.1:<service port> are answered in-process with Fastify's inject(), with no
 * network hop. The services are the same code as in production, bundled by
 * scripts/build-demo-backend.mjs. Never enabled in the Docker deployment.
 */
import 'server-only';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash, createPrivateKey } from 'node:crypto';
import { SERVICES, type ServiceName } from '@modaragna/contracts';

type InjectResponse = { statusCode: number; headers: Record<string, string | string[] | number | undefined>; rawPayload: Buffer };
type App = { inject(o: { method: string; url: string; headers: Record<string, string>; payload?: Buffer }): Promise<InjectResponse> };

const FOLDERS: Record<ServiceName, string> = {
  user: 'user-service', campus: 'campus-service', occupancy: 'occupancy-service', twin: 'twin-service',
  prediction: 'prediction-service', energy: 'energy-service', lecture: 'lecture-service', minutes: 'minutes-service',
  search: 'search-service', notification: 'notification-service', report: 'report-service',
  timetable: 'timetable-service', attendance: 'attendance-service', externals: 'externals-sim',
  allocation: 'allocation-service', access: 'access-service',
};

const byPort = new Map<number, ServiceName>(Object.entries(SERVICES).map(([n, s]) => [s.port, n as ServiceName]));
export const demoMode = process.env.DEMO_IN_PROCESS === 'true';

const g = globalThis as typeof globalThis & { __modaragnaApps?: Promise<Record<ServiceName, App>> };

function root() {
  return path.join(process.cwd(), 'demo');
}
const load = (rel: string) => import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(root(), rel)).href);

const SCHEMAS = ['users', 'campus', 'occupancy', 'twin', 'prediction', 'energy', 'lecture', 'minutes', 'search', 'notification', 'report', 'timetable', 'attendance', 'externals', 'allocation', 'access'];
/** Bump to rebuild the demo database from scratch on the next cold start. */
const LAYOUT_VERSION = 2;
let adminUrl = '';

function prepareEnv() {
  // The integration's owner connection, direct (not pooled): used only to set up roles and schemas.
  const raw = process.env.DATABASE_URL_UNPOOLED ?? process.env.POSTGRES_URL_NON_POOLING ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL ?? '';
  adminUrl = raw.replace('-pooler.', '.');
  // Services connect through Neon's pooler, one role per service as in production. Each role's
  // search_path is a role setting, so it survives transaction pooling, and the pooler keeps the
  // number of real connections small however many function instances run.
  const u = new URL(adminUrl);
  if (u.hostname.endsWith('.neon.tech') && !u.hostname.includes('-pooler.')) u.hostname = u.hostname.replace('.', '-pooler.');
  u.username = '{schema}_svc';
  u.password = servicePassword();
  process.env.DATABASE_URL_TEMPLATE = u.toString().replace('%7Bschema%7D', '{schema}');
  delete process.env.DATABASE_URL;
  process.env.DB_PREPARE = 'false'; // transaction pooling: no named prepared statements
  process.env.DB_ROLE_SEARCH_PATH = 'true'; // the pooler refuses search_path at start-up; the role sets it
  process.env.DB_POOL_MAX ??= '4'; // 2 deadlocks: some requests hold one connection while a nested call needs another
  process.env.RECORDINGS_DIR ??= '/tmp/recordings';
  process.env.SIMULATE_EXTERNALS ??= 'true';
  if (!process.env.JWT_PRIVATE_KEY && process.env.JWT_KEY_SEED) {
    const seed = createHash('sha256').update(process.env.JWT_KEY_SEED).digest();
    const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
    process.env.JWT_PRIVATE_KEY = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }).export({ format: 'pem', type: 'pkcs8' }).toString();
  }
}

function servicePassword() {
  return createHash('sha256').update(`${process.env.JWT_KEY_SEED ?? process.env.INTERNAL_SERVICE_SECRET}:db`).digest('hex');
}

/** What infra/postgres/01-service-roles.sh does in Docker, then the demo data on first use. */
async function prepareDatabase() {
  const { default: postgres } = await import('postgres');
  const sql = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    await sql`select pg_advisory_lock(424242)`; // one instance sets up; the others wait
    await sql.unsafe('create extension if not exists citext; create extension if not exists pg_trgm; create extension if not exists btree_gist;');
    await sql`create table if not exists public.demo_meta (version int not null)`;
    const [meta] = await sql`select version from public.demo_meta`;
    const fresh = (meta?.version ?? 0) < LAYOUT_VERSION;
    const pw = servicePassword();
    for (const s of SCHEMAS) {
      const role = `${s}_svc`;
      const [exists] = await sql`select 1 from pg_roles where rolname = ${role}`;
      await sql.unsafe(exists ? `alter role ${role} login password '${pw}'` : `create role ${role} login password '${pw}'`);
      await sql.unsafe(`grant ${role} to current_user`);
      await sql.unsafe(`alter role ${role} set search_path = ${s}, public`);
      if (fresh) await sql.unsafe(`drop schema if exists ${s} cascade`);
      await sql.unsafe(`create schema if not exists ${s} authorization ${role}`);
      await sql.unsafe(`grant usage on schema public to ${role}`);
    }
    if (fresh) {
      await sql`delete from public.demo_meta`;
      await sql`insert into public.demo_meta values (${LAYOUT_VERSION})`;
    }
    const [users] = await sql`select to_regclass('users.users') as t`;
    const empty = !users?.t || (await sql`select count(*)::int as n from users.users`)[0]!.n === 0;
    // A demo seeded before the smart campus features gets only the new data added; nothing is wiped.
    const [dept] = await sql`select to_regclass('campus.departments') as t`;
    const noDepartments = !dept?.t || (await sql`select count(*)::int as n from campus.departments`)[0]!.n === 0;
    const [reqs] = await sql`select to_regclass('allocation.room_requests') as t`;
    const noHistory = !reqs?.t || (await sql`select count(*)::int as n from allocation.room_requests`)[0]!.n === 0;
    if (empty || noDepartments || noHistory) await load('tools/seed/src/index.mjs');
    await sql`select pg_advisory_unlock(424242)`;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

async function start(): Promise<Record<ServiceName, App>> {
  prepareEnv();
  // Packages the bundles take from the web app (see scripts/build-demo-backend.mjs).
  (globalThis as Record<string, unknown>).__modaragnaHostDeps = {
    '@node-rs/argon2': await import('@node-rs/argon2'),
    pdfkit: await import('pdfkit'),
    nodemailer: await import('nodemailer'),
    postgres: await import('postgres'),
  };
  await prepareDatabase();
  const apps = {} as Record<ServiceName, App>;
  const { config } = await load('services/user-service/src/config.mjs');
  apps.user = (await (await load('services/user-service/src/index.mjs')).buildApp(config())).app;
  await Promise.all(
    (Object.keys(FOLDERS) as ServiceName[])
      .filter((n) => n !== 'user')
      .map(async (n) => {
        apps[n] = (await (await load(`services/${FOLDERS[n]}/src/index.mjs`)).buildApp()).app;
      }),
  );
  return apps;
}

export function demoApps() {
  g.__modaragnaApps ??= start().catch((err) => {
    g.__modaragnaApps = undefined;
    throw err;
  });
  return g.__modaragnaApps;
}

/** Answers a request for one service in-process. */
export async function callService(name: ServiceName, method: string, pathAndQuery: string, headers: Headers, body?: ArrayBuffer): Promise<Response> {
  const apps = await demoApps();
  const h: Record<string, string> = {};
  headers.forEach((v, k) => {
    if (k !== 'host' && k !== 'content-length' && k !== 'connection') h[k] = v;
  });
  const res = await apps[name].inject({ method, url: pathAndQuery, headers: h, payload: body && body.byteLength ? Buffer.from(body) : undefined });
  const out = new Headers();
  for (const [k, v] of Object.entries(res.headers)) {
    if (v === undefined || k === 'content-length' || k === 'transfer-encoding' || k === 'connection') continue;
    for (const one of Array.isArray(v) ? v : [String(v)]) out.append(k, one);
  }
  const noBody = res.statusCode === 204 || res.statusCode === 304 || method === 'HEAD';
  return new Response(noBody ? null : new Uint8Array(res.rawPayload), { status: res.statusCode, headers: out });
}

/** Routes server-side fetches to http://127.0.0.1:<service port> into the in-process services. */
export function installFetchBridge() {
  const original = globalThis.fetch;
  if ((original as { __modaragna?: boolean }).__modaragna) return;
  const bridged = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const name = url.hostname === '127.0.0.1' ? byPort.get(Number(url.port)) : undefined;
    if (!name) return original(input, init);
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
    return callService(name, req.method, url.pathname + url.search, req.headers, body);
  };
  (bridged as unknown as { __modaragna: boolean }).__modaragna = true;
  globalThis.fetch = bridged as typeof fetch;
}
