import '@fastify/cookie';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { hash, verify } from '@node-rs/argon2';
import {
  changePasswordRequest,
  LOCKOUT,
  loginRequest,
  resetConfirm,
  resetRequest,
  SESSION_IDLE_MINUTES,
  type Role,
} from '@modaragna/contracts';
import { ACCESS_COOKIE, createMailer, emailLayout, escapeHtml, HttpError, REFRESH_COOKIE, type ServiceContext } from '@modaragna/service-kit';
import { recordAudit } from '../audit.js';
import { newOpaqueToken, sha256, signAccessToken, type Keys } from '../tokens.js';
import type { UserConfig } from '../config.js';

export const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (p: string) => hash(p, ARGON);

type UserRow = {
  id: string;
  email: string;
  fullName: string;
  fullNameAr: string | null;
  role: Role;
  active: boolean;
  locale: string;
  failedAttempts: number;
  lockedUntil: Date | null;
};

export function publicUser(u: Pick<UserRow, 'id' | 'email' | 'fullName' | 'fullNameAr' | 'role' | 'locale'>) {
  return { id: u.id, email: u.email, fullName: u.fullName, fullNameAr: u.fullNameAr, role: u.role, locale: u.locale };
}

// A real hash of a random value, so sign-in for an unknown email takes as long as for a known one.
let dummyHash: Promise<string> | null = null;

export function authRoutes(ctx: ServiceContext<UserConfig>, keys: Keys) {
  const { app, sql, config } = ctx;
  const mailer = createMailer();
  const secure = config.COOKIE_SECURE === 'true';

  const setSessionCookies = (reply: FastifyReply, access: string, refresh?: string) => {
    reply.setCookie(ACCESS_COOKIE, access, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure,
      maxAge: config.ACCESS_TOKEN_MINUTES * 60,
    });
    if (refresh)
      reply.setCookie(REFRESH_COOKIE, refresh, {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
        secure,
        maxAge: 12 * 60 * 60,
      });
  };
  const clearCookies = (reply: FastifyReply) => {
    reply.clearCookie(ACCESS_COOKIE, { path: '/' });
    reply.clearCookie(REFRESH_COOKIE, { path: '/' });
  };

  /* FR 1.1, 1.2 — sign in, lock after 5 failures for 15 minutes */
  app.post(
    '/auth/login',
    { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const body = ctx.parse(loginRequest, req.body);
      const [user] = (await sql`
        select u.id, u.email, u.full_name, u.full_name_ar, u.role, u.active, u.locale, u.failed_attempts, u.locked_until,
               c.password_hash
        from users u left join credentials c on c.user_id = u.id
        where u.email = ${body.email}`) as unknown as (UserRow & { passwordHash: string | null })[];

      if (!user || !user.passwordHash) {
        dummyHash ??= hashPassword(newOpaqueToken());
        await verify(await dummyHash, body.password).catch(() => false);
        await recordAudit(sql, { userEmail: body.email, action: 'sign_in', result: 'failure', detail: { reason: 'unknown_email' }, ip: req.ip });
        throw new HttpError(401, 'invalid_credentials', 'The email or password is not correct.');
      }

      if (user.lockedUntil && user.lockedUntil > new Date()) {
        const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
        await recordAudit(sql, { userId: user.id, action: 'sign_in', result: 'failure', detail: { reason: 'locked' }, ip: req.ip });
        throw new HttpError(423, 'account_locked', `This account is locked. Try again in ${minutes} minutes.`, { minutes });
      }

      const ok = await verify(user.passwordHash, body.password).catch(() => false);
      if (!ok) {
        const attempts = user.failedAttempts + 1;
        const lock = attempts >= LOCKOUT.attempts;
        await sql`
          update users set
            failed_attempts = ${lock ? 0 : attempts},
            locked_until = ${lock ? sql`now() + make_interval(mins => ${LOCKOUT.minutes})` : null}
          where id = ${user.id}`;
        await recordAudit(sql, {
          userId: user.id,
          action: lock ? 'account_locked' : 'sign_in',
          result: 'failure',
          detail: { reason: 'wrong_password', attempt: attempts },
          ip: req.ip,
        });
        if (lock)
          throw new HttpError(423, 'account_locked', `Too many failed attempts. This account is locked for ${LOCKOUT.minutes} minutes.`, {
            minutes: LOCKOUT.minutes,
          });
        throw new HttpError(401, 'invalid_credentials', 'The email or password is not correct.', {
          remaining: LOCKOUT.attempts - attempts,
        });
      }

      if (!user.active) {
        await recordAudit(sql, { userId: user.id, action: 'sign_in', result: 'failure', detail: { reason: 'inactive' }, ip: req.ip });
        throw new HttpError(403, 'account_inactive', 'This account has been deactivated. Contact IT.');
      }

      const refresh = newOpaqueToken();
      const [session] = await sql`
        insert into sessions (user_id, token_hash, user_agent, ip)
        values (${user.id}, ${sha256(refresh)}, ${String(req.headers['user-agent'] ?? '').slice(0, 300)}, ${req.ip})
        returning id`;
      await sql`update users set failed_attempts = 0, locked_until = null where id = ${user.id}`;
      const access = await signAccessToken(keys, { id: user.id, role: user.role, email: user.email, name: user.fullName }, String(session!.id), config.ACCESS_TOKEN_MINUTES);
      await recordAudit(sql, { userId: user.id, action: 'sign_in', result: 'success', ip: req.ip });
      setSessionCookies(reply, access, refresh);
      return { user: publicUser(user), accessToken: access, refreshToken: refresh, expiresInMinutes: config.ACCESS_TOKEN_MINUTES };
    },
  );

  /* FR 1.4 — refresh while active; refuse after 30 minutes of inactivity */
  app.post('/auth/refresh', async (req, reply) => {
    const token = req.cookies[REFRESH_COOKIE] ?? (req.body as { refreshToken?: string } | undefined)?.refreshToken;
    if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in to continue.');
    const [row] = (await sql`
      select s.id as session_id, s.last_active_at, s.revoked_at, u.id, u.email, u.full_name, u.full_name_ar, u.role, u.active, u.locale
      from sessions s join users u on u.id = s.user_id
      where s.token_hash = ${sha256(token)}`) as unknown as (UserRow & { sessionId: string; lastActiveAt: Date; revokedAt: Date | null })[];
    const idleMs = SESSION_IDLE_MINUTES * 60_000;
    if (!row || row.revokedAt || !row.active || Date.now() - row.lastActiveAt.getTime() > idleMs) {
      if (row && !row.revokedAt) await sql`update sessions set revoked_at = now() where id = ${row.sessionId}`;
      clearCookies(reply);
      throw new HttpError(401, 'session_expired', 'Your session ended after 30 minutes without activity. Sign in again.');
    }
    await sql`update sessions set last_active_at = now() where id = ${row.sessionId}`;
    const access = await signAccessToken(keys, { id: row.id, role: row.role, email: row.email, name: row.fullName }, row.sessionId, config.ACCESS_TOKEN_MINUTES);
    setSessionCookies(reply, access);
    return { user: publicUser(row), accessToken: access, expiresInMinutes: config.ACCESS_TOKEN_MINUTES };
  });

  /* FR 1.5 — sign out from this device */
  app.post('/auth/logout', async (req, reply) => {
    const token = req.cookies[REFRESH_COOKIE] ?? (req.body as { refreshToken?: string } | undefined)?.refreshToken;
    if (token) {
      const [s] = await sql`update sessions set revoked_at = now() where token_hash = ${sha256(token)} and revoked_at is null returning user_id`;
      if (s) await recordAudit(sql, { userId: String(s.userId), action: 'sign_out', result: 'success', ip: req.ip });
    }
    clearCookies(reply);
    return { ok: true };
  });

  /* FR 1.3 — reset by emailed link. Always answers the same way, so it cannot reveal which emails exist. */
  app.post('/auth/password-reset', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { email } = ctx.parse(resetRequest, req.body);
    const [user] = await sql`select id, full_name, locale from users where email = ${email} and active`;
    if (user) {
      const token = newOpaqueToken();
      await sql`insert into password_resets (token_hash, user_id, expires_at) values (${sha256(token)}, ${user.id as string}, now() + interval '30 minutes')`;
      const url = `${config.PUBLIC_APP_URL}/reset-password?token=${token}`;
      const ar = user.locale === 'ar';
      const subject = ar ? 'إعادة تعيين كلمة المرور في مدرجنا' : 'Reset your Modaragna password';
      const text = ar
        ? `لإعادة تعيين كلمة المرور افتح هذا الرابط خلال 30 دقيقة: ${url}`
        : `Open this link within 30 minutes to choose a new password: ${url}\n\nIf you did not ask for this, ignore this email.`;
      const html = emailLayout(
        subject,
        `<p>${escapeHtml(ar ? 'استخدم الزر أدناه خلال 30 دقيقة لاختيار كلمة مرور جديدة.' : 'Use the button below within 30 minutes to choose a new password. If you did not ask for this, you can ignore this email.')}</p>`,
        { label: ar ? 'اختيار كلمة مرور جديدة' : 'Choose a new password', url },
      );
      mailer.send(email, subject, text, html).catch((err) => req.log.error({ err }, 'reset email failed'));
      await recordAudit(sql, { userId: String(user.id), action: 'password_reset_requested', result: 'success', ip: req.ip });
    }
    return reply.status(202).send({ ok: true });
  });

  app.post('/auth/password-reset/confirm', async (req) => {
    const { token, password } = ctx.parse(resetConfirm, req.body);
    const done = await sql.begin(async (tx) => {
      const [r] = await tx`
        update password_resets set used_at = now()
        where token_hash = ${sha256(token)} and used_at is null and expires_at > now()
        returning user_id`;
      if (!r) return null;
      const h = await hashPassword(password);
      await tx`insert into credentials (user_id, password_hash) values (${r.userId as string}, ${h})
               on conflict (user_id) do update set password_hash = excluded.password_hash, updated_at = now()`;
      await tx`update users set failed_attempts = 0, locked_until = null, password_changed_at = now() where id = ${r.userId as string}`;
      await tx`update sessions set revoked_at = now() where user_id = ${r.userId as string} and revoked_at is null`;
      return String(r.userId);
    });
    if (!done) throw new HttpError(400, 'invalid_token', 'This reset link has expired or was already used. Ask for a new one.');
    await recordAudit(sql, { userId: done, action: 'password_reset', result: 'success', ip: req.ip });
    return { ok: true };
  });

  app.post('/auth/change-password', { preHandler: ctx.authenticate }, async (req) => {
    const me = ctx.user(req);
    const body = ctx.parse(changePasswordRequest, req.body);
    const [c] = await sql`select password_hash from credentials where user_id = ${me.userId}`;
    if (!c || !(await verify(String(c.passwordHash), body.currentPassword).catch(() => false)))
      throw new HttpError(400, 'invalid_credentials', 'Your current password is not correct.');
    await sql`update credentials set password_hash = ${await hashPassword(body.newPassword)}, updated_at = now() where user_id = ${me.userId}`;
    await sql`update sessions set revoked_at = now() where user_id = ${me.userId} and id <> ${me.sessionId} and revoked_at is null`;
    await recordAudit(sql, { userId: me.userId, action: 'password_changed', result: 'success', ip: req.ip });
    return { ok: true };
  });

  app.get('/me', { preHandler: ctx.authenticate }, async (req: FastifyRequest) => {
    const me = ctx.user(req);
    const [u] = (await sql`select id, email, full_name, full_name_ar, role, locale, active from users where id = ${me.userId}`) as unknown as UserRow[];
    if (!u || !u.active) throw new HttpError(401, 'session_expired', 'Sign in again.');
    return { user: publicUser(u) };
  });

  app.patch('/me', { preHandler: ctx.authenticate }, async (req) => {
    const me = ctx.user(req);
    const { locale } = ctx.parse(z.object({ locale: z.enum(['en', 'ar']) }), req.body);
    await sql`update users set locale = ${locale}, updated_at = now() where id = ${me.userId}`;
    return { ok: true };
  });
}
