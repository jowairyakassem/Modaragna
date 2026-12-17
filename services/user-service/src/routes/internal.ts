import { z } from 'zod';
import { notFound, type ServiceContext } from '@modaragna/service-kit';
import { ROLES } from '@modaragna/contracts';
import { recordAudit } from '../audit.js';
import type { UserConfig } from '../config.js';

const auditBody = z.object({
  userId: z.uuid().nullable().optional(),
  userEmail: z.string().max(254).nullable().optional(),
  action: z.string().min(1).max(60),
  result: z.enum(['success', 'failure', 'denied']),
  detail: z.record(z.string(), z.unknown()).optional(),
  ip: z.string().max(64).nullable().optional(),
});

/** IUserService operations used by other services (Table 2.6). Service tokens only. */
export function internalRoutes(ctx: ServiceContext<UserConfig>) {
  const { app, sql } = ctx;
  const guard = { preHandler: ctx.requireService };

  app.post('/internal/audit', guard, async (req) => {
    await recordAudit(sql, ctx.parse(auditBody, req.body));
    return { ok: true };
  });

  /* Recipients by id or by role, with the language each one reads. */
  app.post('/internal/users/lookup', guard, async (req) => {
    const { ids, roles } = ctx.parse(z.object({ ids: z.array(z.uuid()).max(5000).optional(), roles: z.array(z.enum(ROLES)).optional() }), req.body);
    if (!ids?.length && !roles?.length) return { items: [] };
    const items = await sql`
      select id, email, full_name, full_name_ar, role, locale, student_number, department_id from users
      where active and (${ids?.length ? sql`id in ${sql(ids)}` : sql`false`} or ${roles?.length ? sql`role in ${sql(roles)}` : sql`false`})`;
    return { items };
  });

  app.get<{ Params: { id: string } }>('/internal/courses/:id', guard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [c] = await sql`select id, code, title, title_ar, term from courses where id = ${id}`;
    if (!c) throw notFound('course');
    const instructors = await sql`select instructor_id as id from course_instructors where course_id = ${id}`;
    const students = await sql`select e.student_id as id, u.student_number from enrollments e join users u on u.id = e.student_id where e.course_id = ${id}`;
    return { course: c, instructorIds: instructors.map((r) => r.id), students };
  });

  app.post('/internal/courses/lookup', guard, async (req) => {
    const { ids } = ctx.parse(z.object({ ids: z.array(z.uuid()).max(2000) }), req.body);
    if (!ids.length) return { items: [] };
    return {
      items: await sql`
        select c.id, c.code, c.title, c.title_ar, (select count(*)::int from enrollments e where e.course_id = c.id) as enrolled
        from courses c where id in ${sql(ids)}`,
    };
  });

  /* getEnrollment: the courses a user studies or teaches. */
  app.get<{ Params: { id: string } }>('/internal/users/:id/courses', guard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const teaching = await sql`select course_id as id from course_instructors where instructor_id = ${id}`;
    const studying = await sql`select course_id as id from enrollments where student_id = ${id}`;
    return { teaching: teaching.map((r) => r.id), studying: studying.map((r) => r.id) };
  });

  app.get('/internal/courses', guard, async () => ({
    items: await sql`
      select c.id, c.code, c.title, c.title_ar, (select count(*)::int from enrollments e where e.course_id = c.id) as enrolled,
             (select array_agg(instructor_id) from course_instructors ci where ci.course_id = c.id) as instructor_ids
      from courses c order by code`,
  }));

  /* The facts an access or request decision needs, read fresh on every decision. */
  app.get<{ Params: { id: string } }>('/internal/users/:id/profile', guard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [u] = await sql`select id, email, full_name, full_name_ar, role, department_id, active, locale from users where id = ${id}`;
    if (!u) throw notFound('user');
    const capabilities = await sql`select capability, expires_at from user_capabilities where user_id = ${id} and (expires_at is null or expires_at > now())`;
    return { user: u, capabilities };
  });

  /* Instructors and teaching assistants, for dashboard filters and activity. */
  app.get('/internal/users/staff', guard, async (req) => {
    const q = ctx.parse(z.object({ departmentId: z.uuid().optional() }), req.query);
    return {
      items: await sql`
        select id, full_name, full_name_ar, role, department_id, active from users
        where role in ('instructor','teaching_assistant') and (${q.departmentId ?? null}::uuid is null or department_id = ${q.departmentId ?? null})
        order by full_name`,
    };
  });

  /* Department sizes, for the department screens. */
  app.get('/internal/users/department-counts', guard, async () => ({
    items: await sql`select department_id, role, count(*)::int as n from users where active and department_id is not null group by 1, 2`,
  }));
}
