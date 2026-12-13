import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import { z } from 'zod';
import { can, type Permission, type Role, type ServiceName } from '@modaragna/contracts';
import { ACCESS_COOKIE, type VerifyKey, verifyAccessToken, verifyServiceToken, type Principal } from './auth.js';
import { createDb, migrate, type Sql } from './db.js';
import { HttpError, forbidden } from './errors.js';
import { createServiceClient, type ServiceClient } from './client.js';
import type { BaseConfig } from './config.js';

declare module 'fastify' {
  interface FastifyRequest {
    principal?: Principal;
    callerService?: string;
  }
}

export type ServiceContext<C extends BaseConfig = BaseConfig> = {
  app: FastifyInstance;
  sql: Sql;
  config: C;
  call: ServiceClient;
  /** preHandler: requires a signed-in user. */
  authenticate: (req: FastifyRequest) => Promise<void>;
  /** preHandler factory: requires a signed-in user whose role has the permission; refusals are audited (FR 2.4). */
  requirePermission: (...perms: Permission[]) => (req: FastifyRequest) => Promise<void>;
  /** preHandler: only other Modaragna services may call /internal routes. */
  requireService: (req: FastifyRequest) => Promise<void>;
  /** Records a refused request in the audit log (FR 2.4). */
  auditDenied: (req: FastifyRequest, action: string) => void;
  user: (req: FastifyRequest) => Principal;
  parse: <T extends z.ZodType>(schema: T, data: unknown) => z.infer<T>;
};

export type ServiceOptions<C extends BaseConfig> = {
  name: ServiceName;
  schema: string;
  config: C;
  migrationsDir: string;
  /** Lets the User Service verify tokens with its own key instead of fetching its JWKS. */
  localVerifyKey?: () => Promise<VerifyKey>;
  /** Lets the User Service, which owns the audit trail, write refused requests directly. */
  localAudit?: (sql: Sql, entry: AuditEntry) => Promise<void>;
  bodyLimit?: number;
};

export type AuditEntry = {
  userId: string | null;
  action: string;
  result: 'success' | 'failure' | 'denied';
  detail: Record<string, unknown>;
  ip: string | null;
};

export async function createService<C extends BaseConfig>(opts: ServiceOptions<C>): Promise<ServiceContext<C>> {
  const { config } = opts;
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    },
    bodyLimit: opts.bodyLimit ?? 1024 * 1024,
    trustProxy: true,
    genReqId: (req) => (req.headers['x-request-id'] as string) ?? crypto.randomUUID(),
  });
  await app.register(cookie);
  await app.register(helmet, { contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'same-site' } });

  const dbUrl = config.DATABASE_URL_TEMPLATE ? config.DATABASE_URL_TEMPLATE.replaceAll('{schema}', opts.schema) : config.DATABASE_URL!;
  const sql = createDb(dbUrl, opts.schema);
  await migrate(sql, opts.schema, opts.migrationsDir, (m) => app.log.info(m));
  const call = createServiceClient(opts.name, config.INTERNAL_SERVICE_SECRET);
  const userServiceUrl = process.env.USER_SERVICE_URL ?? 'http://127.0.0.1:4001';
  const localKey = opts.localVerifyKey ? await opts.localVerifyKey() : undefined;

  const readToken = (req: FastifyRequest): string | undefined => {
    const h = req.headers.authorization;
    if (h?.startsWith('Bearer ')) return h.slice(7);
    return req.cookies[ACCESS_COOKIE];
  };

  const authenticate = async (req: FastifyRequest) => {
    if (req.principal) return;
    const token = readToken(req);
    if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
    try {
      req.principal = await verifyAccessToken(token, userServiceUrl, localKey);
    } catch {
      throw new HttpError(401, 'session_expired', 'Your session has ended. Sign in again.');
    }
  };

  const auditDenied = (req: FastifyRequest, action: string) => {
    const p = req.principal;
    const entry: AuditEntry = {
      userId: p?.userId ?? null,
      action: 'access_denied',
      result: 'denied',
      detail: { service: opts.name, attempted: action, method: req.method, path: req.url.split('?')[0], role: p?.role ?? null },
      ip: req.ip,
    };
    (opts.localAudit ? opts.localAudit(sql, entry) : call('user', '/internal/audit', { body: entry })).catch((err) =>
      app.log.warn({ err }, 'could not record denied request'),
    );
  };

  const requirePermission =
    (...perms: Permission[]) =>
    async (req: FastifyRequest) => {
      await authenticate(req);
      const role = req.principal!.role as Role;
      if (!perms.some((p) => can(role, p))) {
        auditDenied(req, perms.join('|'));
        throw forbidden();
      }
    };

  const requireService = async (req: FastifyRequest) => {
    const h = req.headers.authorization;
    if (!h?.startsWith('Service ')) throw new HttpError(401, 'unauthenticated', 'Service token required');
    try {
      req.callerService = await verifyServiceToken(h.slice(8), config.INTERNAL_SERVICE_SECRET);
    } catch {
      throw new HttpError(401, 'unauthenticated', 'Invalid service token');
    }
  };

  const parse = <T extends z.ZodType>(schema: T, data: unknown): z.infer<T> => {
    const r = schema.safeParse(data);
    if (!r.success) {
      throw new HttpError(400, 'validation_failed', 'Some fields are not valid.', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    }
    return r.data;
  };

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply: FastifyReply) => {
    if (err instanceof HttpError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err.statusCode === 413 || err.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.status(413).send({ error: { code: 'file_too_large', message: 'The file is too large.' } });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: { code: 'bad_request', message: err.message } });
    }
    req.log.error({ err }, 'unhandled error');
    return reply.status(500).send({ error: { code: 'internal_error', message: 'Something went wrong on our side. Try again.' } });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: { code: 'not_found', message: 'Not found' } }));

  app.get('/health', async () => {
    await sql`select 1`;
    return { status: 'ok', service: opts.name };
  });

  app.addHook('onClose', async () => {
    await sql.end({ timeout: 5 });
  });

  return {
    app,
    sql,
    config,
    call,
    authenticate,
    requirePermission,
    requireService,
    auditDenied,
    user: (req) => {
      if (!req.principal) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
      return req.principal;
    },
    parse,
  };
}

export async function start(ctx: ServiceContext) {
  const shutdown = async () => {
    await ctx.app.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  await ctx.app.listen({ port: ctx.config.PORT, host: ctx.config.HOST });
}
