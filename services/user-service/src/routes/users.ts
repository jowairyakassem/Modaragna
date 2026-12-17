import { z } from 'zod';
import { capabilityGrantInput, CAPABILITIES, createUserRequest, roleSchema, updateUserRequest } from '@modaragna/contracts';
import { badRequest, conflict, notFound, type ServiceContext } from '@modaragna/service-kit';
import { recordAudit } from '../audit.js';
import type { UserConfig } from '../config.js';
import { hashPassword } from './auth.js';
import { newOpaqueToken } from '../tokens.js';
import { sendPasswordLink } from '../password-link.js';

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  role: roleSchema.optional(),
  status: z.enum(['active', 'inactive', 'all']).default('all'),
  departmentId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
});

/**
 * FR 2.1, 2.2 — the Administrator manages accounts, roles, departments and capabilities.
 * The IT administrator can look accounts up and unlock them for technical support.
 */
export function userRoutes(ctx: ServiceContext<UserConfig>) {
  const { app, sql, call } = ctx;
  const guard = { preHandler: ctx.requirePermission('users.manage') };
  const support = { preHandler: ctx.requirePermission('users.manage', 'users.support') };

  /** Departments live in the Campus Registry: an unknown id is refused before it is stored. */
  const checkDepartment = async (id: string | null | undefined) => {
    if (!id) return;
    try {
      await call('campus', `/internal/departments/${id}`);
    } catch (e) {
      if ((e as { status?: number }).status === 404) throw badRequest('unknown_department', 'Choose an existing department.');
      throw e;
    }
  };

  app.get('/users', support, async (req) => {
    const q = ctx.parse(listQuery, req.query);
    const term = q.q ? `%${q.q.toLowerCase()}%` : null;
    const where = sql`
      where (${term}::text is null or lower(full_name) like ${term} or lower(email::text) like ${term} or student_number ilike ${term})
        and (${q.role ?? null}::text is null or role = ${q.role ?? null})
        and (${q.status} = 'all' or (${q.status} = 'active') = active)
        and (${q.departmentId ?? null}::uuid is null or department_id = ${q.departmentId ?? null})`;
    const rows = await sql`
      select id, email, full_name, full_name_ar, role, student_number, department_id, active, locked_until, created_at,
             (select max(occurred_at) from audit_events a where a.user_id = users.id and a.action = 'sign_in' and a.result = 'success') as last_sign_in
      from users ${where}
      order by full_name
      limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`;
    const [{ total }] = (await sql`select count(*)::int as total from users ${where}`) as unknown as [{ total: number }];
    return { items: rows, total, page: q.page, pageSize: q.pageSize };
  });

  app.get<{ Params: { id: string } }>('/users/:id', support, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [u] = await sql`select id, email, full_name, full_name_ar, role, student_number, department_id, active, locked_until, created_at from users where id = ${id}`;
    if (!u) throw notFound('user');
    const courses = await sql`
      select c.id, c.code, c.title, 'instructor' as relation from course_instructors ci join courses c on c.id = ci.course_id where ci.instructor_id = ${id}
      union all
      select c.id, c.code, c.title, 'student' from enrollments e join courses c on c.id = e.course_id where e.student_id = ${id}
      order by code`;
    const capabilities = await sql`
      select c.capability, c.granted_at, c.expires_at, g.full_name as granted_by_name
      from user_capabilities c left join users g on g.id = c.granted_by where c.user_id = ${id} order by c.capability`;
    return { user: u, courses, capabilities };
  });

  /* Creating an account sends a set-password link, so IT never handles passwords. */
  app.post('/users', guard, async (req, reply) => {
    const me = ctx.user(req);
    const body = ctx.parse(createUserRequest, req.body);
    const [exists] = await sql`select 1 from users where email = ${body.email}`;
    if (exists) throw conflict('email_taken', 'An account with this email already exists.');
    await checkDepartment(body.departmentId);
    const [u] = await sql`
      insert into users (email, full_name, full_name_ar, role, student_number, department_id)
      values (${body.email}, ${body.fullName}, ${body.fullNameAr ?? null}, ${body.role}, ${body.studentNumber ?? null}, ${body.departmentId ?? null})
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
    if (body.departmentId) await checkDepartment(body.departmentId);
    const set: Record<string, unknown> = {};
    if (body.departmentId !== undefined) set.department_id = body.departmentId;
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

  app.post<{ Params: { id: string } }>('/users/:id/unlock', support, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const [u] = await sql`update users set locked_until = null, failed_attempts = 0 where id = ${id} returning id`;
    if (!u) throw notFound('user');
    await recordAudit(sql, { userId: me.userId, action: 'user_unlocked', result: 'success', detail: { targetId: id }, ip: req.ip });
    return { ok: true };
  });

  /* Capabilities: extra rights an administrator grants to one person, optionally until a date. */
  app.put<{ Params: { id: string } }>('/users/:id/capabilities', guard, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const body = ctx.parse(capabilityGrantInput, req.body);
    if (body.expiresAt && Date.parse(body.expiresAt) <= Date.now()) throw badRequest('end_in_past', 'Choose an end date in the future.');
    const [u] = await sql`select role from users where id = ${id} and active`;
    if (!u) throw notFound('user');
    if (!['instructor', 'teaching_assistant'].includes(String(u.role)))
      throw badRequest('capability_not_applicable', 'Only instructors and teaching assistants can hold these rights.');
    await sql`
      insert into user_capabilities (user_id, capability, granted_by, expires_at)
      values (${id}, ${body.capability}, ${me.userId}, ${body.expiresAt ?? null})
      on conflict (user_id, capability) do update set granted_by = excluded.granted_by, granted_at = now(), expires_at = excluded.expires_at`;
    await recordAudit(sql, { userId: me.userId, action: 'capability_granted', result: 'success', detail: { targetId: id, capability: body.capability, expiresAt: body.expiresAt ?? null }, ip: req.ip });
    return { ok: true };
  });

  app.delete<{ Params: { id: string; cap: string } }>('/users/:id/capabilities/:cap', guard, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const cap = ctx.parse(z.enum(CAPABILITIES), req.params.cap);
    const [row] = await sql`delete from user_capabilities where user_id = ${id} and capability = ${cap} returning user_id`;
    if (!row) throw notFound('capability');
    await recordAudit(sql, { userId: me.userId, action: 'capability_revoked', result: 'success', detail: { targetId: id, capability: cap }, ip: req.ip });
    return { ok: true };
  });
}
