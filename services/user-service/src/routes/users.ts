import { z } from 'zod';
import { createUserRequest, roleSchema, updateUserRequest } from '@modaragna/contracts';
import { conflict, notFound, type ServiceContext } from '@modaragna/service-kit';
import { recordAudit } from '../audit.js';
import type { UserConfig } from '../config.js';
import { hashPassword } from './auth.js';
import { newOpaqueToken } from '../tokens.js';
import { sendPasswordLink } from '../password-link.js';

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  role: roleSchema.optional(),
  status: z.enum(['active', 'inactive', 'all']).default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
});

/** FR 2.1, 2.2 — IT administrators manage accounts and roles. */
export function userRoutes(ctx: ServiceContext<UserConfig>) {
  const { app, sql } = ctx;
  const guard = { preHandler: ctx.requirePermission('users.manage') };

  app.get('/users', guard, async (req) => {
    const q = ctx.parse(listQuery, req.query);
    const term = q.q ? `%${q.q.toLowerCase()}%` : null;
    const where = sql`
      where (${term}::text is null or lower(full_name) like ${term} or lower(email::text) like ${term} or student_number ilike ${term})
        and (${q.role ?? null}::text is null or role = ${q.role ?? null})
        and (${q.status} = 'all' or (${q.status} = 'active') = active)`;
    const rows = await sql`
      select id, email, full_name, full_name_ar, role, student_number, active, locked_until, created_at,
             (select max(occurred_at) from audit_events a where a.user_id = users.id and a.action = 'sign_in' and a.result = 'success') as last_sign_in
      from users ${where}
      order by full_name
      limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`;
    const [{ total }] = (await sql`select count(*)::int as total from users ${where}`) as unknown as [{ total: number }];
    return { items: rows, total, page: q.page, pageSize: q.pageSize };
  });

  app.get<{ Params: { id: string } }>('/users/:id', guard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [u] = await sql`select id, email, full_name, full_name_ar, role, student_number, active, locked_until, created_at from users where id = ${id}`;
    if (!u) throw notFound('user');
    const courses = await sql`
      select c.id, c.code, c.title, 'instructor' as relation from course_instructors ci join courses c on c.id = ci.course_id where ci.instructor_id = ${id}
      union all
      select c.id, c.code, c.title, 'student' from enrollments e join courses c on c.id = e.course_id where e.student_id = ${id}
      order by code`;
    return { user: u, courses };
  });

  /* Creating an account sends a set-password link, so IT never handles passwords. */
  app.post('/users', guard, async (req, reply) => {
    const me = ctx.user(req);
    const body = ctx.parse(createUserRequest, req.body);
    const [exists] = await sql`select 1 from users where email = ${body.email}`;
    if (exists) throw conflict('email_taken', 'An account with this email already exists.');
    const [u] = await sql`
      insert into users (email, full_name, full_name_ar, role, student_number)
      values (${body.email}, ${body.fullName}, ${body.fullNameAr ?? null}, ${body.role}, ${body.studentNumber ?? null})
      returning id, email, full_name, role, locale`;
    // An unusable random password until the person sets their own through the reset flow.
    await sql`insert into credentials (user_id, password_hash) values (${u!.id as string}, ${await hashPassword(newOpaqueToken())})`;
    await sendPasswordLink(ctx, { id: u!.id as string, email: body.email, locale: u!.locale as string }, 'welcome');
    await recordAudit(sql, { userId: me.userId, action: 'user_created', result: 'success', detail: { targetId: u!.id, role: body.role }, ip: req.ip });
    await recordAudit(sql, { userId: me.userId, action: 'role_changed', result: 'success', detail: { targetId: u!.id, from: null, to: body.role }, ip: req.ip });
    return reply.status(201).send({ user: u });
  });

  app.patch<{ Params: { id: string } }>('/users/:id', guard, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const body = ctx.parse(updateUserRequest, req.body);
    const [before] = await sql`select id, role, active, email from users where id = ${id}`;
    if (!before) throw notFound('user');
    if (id === me.userId && (body.active === false || (body.role && body.role !== before.role)))
      throw conflict('self_change', 'You cannot deactivate your own account or change your own role.');
    if (body.email && body.email !== before.email) {
      const [taken] = await sql`select 1 from users where email = ${body.email} and id <> ${id}`;
      if (taken) throw conflict('email_taken', 'An account with this email already exists.');
    }
    const set: Record<string, unknown> = {};
    if (body.email !== undefined) set.email = body.email;
    if (body.fullName !== undefined) set.full_name = body.fullName;
    if (body.fullNameAr !== undefined) set.full_name_ar = body.fullNameAr;
    if (body.role !== undefined) set.role = body.role;
    if (body.studentNumber !== undefined) set.student_number = body.studentNumber;
    if (body.active !== undefined) set.active = body.active;
    if (Object.keys(set).length === 0) return { user: before };
    const [u] = await sql`update users set ${sql(set)}, updated_at = now() where id = ${id} returning id, email, full_name, role, active`;

    if (body.role && body.role !== before.role) {
      // A role change takes effect at the next sign-in (US6): end the user's current sessions.
      await sql`update sessions set revoked_at = now() where user_id = ${id} and revoked_at is null`;
      await recordAudit(sql, { userId: me.userId, action: 'role_changed', result: 'success', detail: { targetId: id, from: before.role, to: body.role }, ip: req.ip });
    }
    if (body.active === false && before.active) {
      await sql`update sessions set revoked_at = now() where user_id = ${id} and revoked_at is null`;
      await recordAudit(sql, { userId: me.userId, action: 'user_deactivated', result: 'success', detail: { targetId: id }, ip: req.ip });
    } else if (body.active === true && !before.active) {
      await recordAudit(sql, { userId: me.userId, action: 'user_reactivated', result: 'success', detail: { targetId: id }, ip: req.ip });
    } else {
      await recordAudit(sql, { userId: me.userId, action: 'user_updated', result: 'success', detail: { targetId: id, fields: Object.keys(set) }, ip: req.ip });
    }
    return { user: u };
  });

  app.post<{ Params: { id: string } }>('/users/:id/unlock', guard, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const [u] = await sql`update users set locked_until = null, failed_attempts = 0 where id = ${id} returning id`;
    if (!u) throw notFound('user');
    await recordAudit(sql, { userId: me.userId, action: 'user_unlocked', result: 'success', detail: { targetId: id }, ip: req.ip });
    return { ok: true };
  });
}
