/**
 * Smart campus additions to the Campus Registry: academic departments, who owns each building and
 * room, room equipment and status, and maintenance tickets that take rooms out of service.
 */
import { z } from 'zod';
import { can, departmentInput, equipmentList, maintenanceInput, maintenanceUpdate, spaceStatusInput, type Role } from '@modaragna/contracts';
import { badRequest, conflict, forbidden, notFound, notify, type ServiceContext } from '@modaragna/service-kit';
import type { FastifyRequest } from 'fastify';

/** Three tickets for one room within this many days point to a recurring fault. */
export const MAINTENANCE_PATTERN = { tickets: 3, days: 30 } as const;

export function smartRoutes(ctx: ServiceContext, spaceSelect: () => unknown) {
  const { app, sql, call } = ctx;
  const read = { preHandler: ctx.requirePermission('campus.read') };
  const deptGuard = { preHandler: ctx.requirePermission('departments.manage') };
  const audit = (req: FastifyRequest, action: string, detail: Record<string, unknown>) =>
    call('user', '/internal/audit', { body: { userId: ctx.user(req).userId, action, result: 'success', detail, ip: req.ip } }).catch(() => {});

  /* ---------------- Departments ---------------- */
  app.get('/departments', read, async () => ({
    items: await sql`
      select d.*,
        (select count(*)::int from buildings b where b.department_id = d.id) as building_count,
        (select count(*)::int from spaces s join buildings b on b.id = s.building_id
          where coalesce(s.department_id, b.department_id) = d.id and s.kind = 'laboratory') as lab_count,
        (select count(*)::int from spaces s join buildings b on b.id = s.building_id
          where coalesce(s.department_id, b.department_id) = d.id and s.kind = 'classroom') as classroom_count
      from departments d order by d.code`,
  }));

  app.post('/departments', deptGuard, async (req, reply) => {
    const d = ctx.parse(departmentInput, req.body);
    const [dup] = await sql`select 1 from departments where lower(code) = lower(${d.code})`;
    if (dup) throw conflict('code_taken', 'Another department already uses this code.');
    const [row] = await sql`insert into departments (code, name, name_ar) values (${d.code.toUpperCase()}, ${d.name}, ${d.nameAr ?? null}) returning *`;
    await audit(req, 'department_created', { id: row!.id, code: row!.code });
    return reply.status(201).send({ department: row });
  });

  app.patch<{ Params: { id: string } }>('/departments/:id', deptGuard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const d = ctx.parse(departmentInput, req.body);
    const [dup] = await sql`select 1 from departments where lower(code) = lower(${d.code}) and id <> ${id}`;
    if (dup) throw conflict('code_taken', 'Another department already uses this code.');
    const [row] = await sql`update departments set code = ${d.code.toUpperCase()}, name = ${d.name}, name_ar = ${d.nameAr ?? null}, updated_at = now() where id = ${id} returning *`;
    if (!row) throw notFound('department');
    await audit(req, 'department_updated', { id });
    return { department: row };
  });

  app.delete<{ Params: { id: string } }>('/departments/:id', deptGuard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [{ n }] = (await sql`
      select (select count(*) from buildings where department_id = ${id}) + (select count(*) from spaces where department_id = ${id}) as n`) as unknown as [{ n: number }];
    if (Number(n) > 0) throw conflict('department_in_use', 'Move this department’s buildings and rooms to another department first.', { count: Number(n) });
    const [row] = await sql`delete from departments where id = ${id} returning code`;
    if (!row) throw notFound('department');
    await audit(req, 'department_deleted', { id, code: row.code });
    return { ok: true };
  });

  /* Department-to-building relationship. */
  app.put<{ Params: { id: string } }>('/buildings/:id/department', deptGuard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const { departmentId } = ctx.parse(z.object({ departmentId: z.uuid().nullable() }), req.body);
    if (departmentId) {
      const [d] = await sql`select 1 from departments where id = ${departmentId}`;
      if (!d) throw badRequest('unknown_department', 'Choose an existing department.');
    }
    const [row] = await sql`update buildings set department_id = ${departmentId}, updated_at = now() where id = ${id} returning id, department_id`;
    if (!row) throw notFound('building');
    await audit(req, 'building_department_set', { id, departmentId });
    return { building: row };
  });

  /* ---------------- Room details: owner department and equipment ---------------- */
  app.patch<{ Params: { id: string } }>('/spaces/:id/details', { preHandler: ctx.requirePermission('campus.manage', 'equipment.manage') }, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const body = ctx.parse(z.object({ departmentId: z.uuid().nullable().optional(), equipment: equipmentList.optional() }), req.body);
    const role = ctx.user(req).role as Role;
    // IT may maintain the equipment list; only an administrator moves a room to another department.
    if (body.departmentId !== undefined && !can(role, 'campus.manage')) {
      ctx.auditDenied(req, 'campus.manage');
      throw forbidden();
    }
    if (body.departmentId) {
      const [d] = await sql`select 1 from departments where id = ${body.departmentId}`;
      if (!d) throw badRequest('unknown_department', 'Choose an existing department.');
    }
    const [s] = await sql`select kind from spaces where id = ${id}`;
    if (!s) throw notFound('space');
    const set: Record<string, unknown> = { updated_at: new Date() };
    if (body.departmentId !== undefined) set.department_id = body.departmentId;
    if (body.equipment !== undefined) set.equipment = [...new Set(body.equipment)];
    const [row] = await sql`update spaces set ${sql(set)} where id = ${id} returning *`;
    await audit(req, 'space_details_updated', { id, fields: Object.keys(set).filter((k) => k !== 'updated_at') });
    return { space: row };
  });

  /** Changes a room's status and tells the allocation service, which flags requests that depended on it. */
  async function setStatus(spaceId: string, status: 'available' | 'unavailable' | 'maintenance', reason: string | null, log: FastifyRequest['log']) {
    const [before] = await sql`select status from spaces where id = ${spaceId}`;
    if (!before) throw notFound('space');
    if (before.status === status) {
      await sql`update spaces set status_reason = ${reason} where id = ${spaceId}`;
      return false;
    }
    await sql`update spaces set status = ${status}, status_reason = ${reason}, status_changed_at = now(), updated_at = now() where id = ${spaceId}`;
    await call('allocation', `/internal/spaces/${spaceId}/status`, { method: 'POST', body: { status, reason } }).catch((err) =>
      log.warn({ err }, 'could not tell the allocation service about a room status change'),
    );
    return true;
  }

  app.patch<{ Params: { id: string } }>('/spaces/:id/status', { preHandler: ctx.requirePermission('campus.manage', 'maintenance.manage') }, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const body = ctx.parse(spaceStatusInput, req.body);
    if (body.status === 'available') {
      const [open] = await sql`select 1 from maintenance_tickets where space_id = ${id} and makes_unavailable and status in ('open','in_progress')`;
      if (open) throw conflict('open_maintenance', 'Resolve the open maintenance tickets that keep this room out of service first.');
    }
    await setStatus(id, body.status, body.reason ?? null, req.log);
    await audit(req, 'space_status_changed', { id, status: body.status, reason: body.reason ?? null });
    const [row] = await sql`${spaceSelect() as never} where s.id = ${id}`;
    return { space: row };
  });

  /* ---------------- Maintenance ---------------- */
  const ticketSelect = () => sql`
    select t.*, s.name as space_name, s.name_ar as space_name_ar, s.kind as space_kind, s.status as space_status,
      b.id as building_id, b.code as building_code, b.name as building_name, b.name_ar as building_name_ar
    from maintenance_tickets t join spaces s on s.id = t.space_id join buildings b on b.id = s.building_id`;

  app.get('/maintenance', { preHandler: ctx.requirePermission('maintenance.report', 'maintenance.manage') }, async (req) => {
    const me = ctx.user(req);
    const q = ctx.parse(
      z.object({
        status: z.enum(['open', 'in_progress', 'resolved', 'cancelled', 'active', 'all']).default('active'),
        spaceId: z.uuid().optional(),
        buildingId: z.uuid().optional(),
        limit: z.coerce.number().int().min(1).max(200).default(100),
      }),
      req.query,
    );
    const mine = !can(me.role as Role, 'maintenance.manage');
    const statusFilter =
      q.status === 'all' ? sql`true` : q.status === 'active' ? sql`t.status in ('open','in_progress')` : sql`t.status = ${q.status}`;
    const items = await sql`
      ${ticketSelect()}
      where ${statusFilter}
        and (${q.spaceId ?? null}::uuid is null or t.space_id = ${q.spaceId ?? null})
        and (${q.buildingId ?? null}::uuid is null or b.id = ${q.buildingId ?? null})
        and (${mine} = false or t.reported_by = ${me.userId})
      order by case t.severity when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end, t.created_at desc
      limit ${q.limit}`;
    return { items };
  });

  app.post('/maintenance', { preHandler: ctx.requirePermission('maintenance.report') }, async (req, reply) => {
    const me = ctx.user(req);
    const t = ctx.parse(maintenanceInput, req.body);
    const [space] = await sql`select id, name, kind from spaces where id = ${t.spaceId}`;
    if (!space) throw badRequest('unknown_space', 'Choose an existing room.');
    // Only maintenance staff can take a room out of service; a reporter describes the fault.
    const blocking = t.makesUnavailable && can(me.role as Role, 'maintenance.manage');
    const [row] = await sql`
      insert into maintenance_tickets (space_id, category, severity, title, description, makes_unavailable, reported_by, reported_role)
      values (${t.spaceId}, ${t.category}, ${t.severity}, ${t.title}, ${t.description ?? null}, ${blocking}, ${me.userId}, ${me.role})
      returning *`;
    if (blocking) await setStatus(t.spaceId, 'maintenance', t.title, req.log);
    await audit(req, 'maintenance_reported', { id: row!.id, spaceId: t.spaceId, severity: t.severity, blocking });
    notify(call, {
      roles: ['it_administrator', ...(t.severity === 'critical' || t.severity === 'high' ? ['administrator'] : [])],
      type: 'maintenance_update',
      titleKey: 'maintenance_new.title',
      bodyKey: 'maintenance_new.body',
      params: { room: String(space.name), title: t.title, severity: t.severity },
      link: '/maintenance',
      dedupeKey: `maintenance:${row!.id}:new`,
    }).catch(() => {});
    await checkPattern(t.spaceId, String(space.name), req.log);
    return reply.status(201).send({ ticket: row });
  });

  app.patch<{ Params: { id: string } }>('/maintenance/:id', { preHandler: ctx.requirePermission('maintenance.manage') }, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const body = ctx.parse(maintenanceUpdate, req.body);
    const [before] = await sql`select * from maintenance_tickets where id = ${id}`;
    if (!before) throw notFound('ticket');
    if (['resolved', 'cancelled'].includes(String(before.status)) && body.status && body.status !== before.status)
      throw conflict('ticket_closed', 'This ticket is already closed.');
    if (body.status === 'resolved' && !(body.resolution ?? before.resolution))
      throw badRequest('resolution_required', 'Describe what was done before resolving the ticket.');
    const closing = body.status === 'resolved' || body.status === 'cancelled';
    const [row] = await sql`
      update maintenance_tickets set
        status = coalesce(${body.status ?? null}, status),
        assigned_to = ${body.assignedTo === undefined ? sql`assigned_to` : body.assignedTo},
        resolution = coalesce(${body.resolution ?? null}, resolution),
        resolved_at = ${closing ? sql`now()` : sql`resolved_at`},
        updated_at = now()
      where id = ${id} returning *`;
    if (closing && before.makesUnavailable) {
      const [stillBlocked] = await sql`select 1 from maintenance_tickets where space_id = ${before.spaceId as string} and makes_unavailable and status in ('open','in_progress')`;
      if (!stillBlocked) await setStatus(String(before.spaceId), 'available', null, req.log);
    }
    await audit(req, 'maintenance_updated', { id, ...body });
    if (closing)
      notify(call, {
        userIds: [String(before.reportedBy)],
        type: 'maintenance_update',
        titleKey: 'maintenance_closed.title',
        bodyKey: 'maintenance_closed.body',
        params: { title: String(before.title), status: String(body.status) },
        link: '/maintenance',
        dedupeKey: `maintenance:${id}:closed`,
      }).catch(() => {});
    return { ticket: row };
  });

  /** Smart alert: a room with repeated faults is reported to IT once a week. */
  async function checkPattern(spaceId: string, name: string, log: FastifyRequest['log']) {
    const [{ n }] = (await sql`
      select count(*)::int as n from maintenance_tickets
      where space_id = ${spaceId} and created_at > now() - make_interval(days => ${MAINTENANCE_PATTERN.days})`) as unknown as [{ n: number }];
    if (n < MAINTENANCE_PATTERN.tickets) return;
    const week = Math.floor(Date.now() / (7 * 86400_000));
    await call('access', '/internal/alerts', {
      body: {
        kind: 'maintenance_pattern',
        severity: n >= MAINTENANCE_PATTERN.tickets * 2 ? 'high' : 'medium',
        spaceId,
        title: `Repeated faults in ${name}`,
        detail: { tickets: n, days: MAINTENANCE_PATTERN.days },
        dedupeKey: `maintenance_pattern:${spaceId}:${week}`,
      },
    }).catch((err) => log.warn({ err }, 'could not raise the maintenance pattern alert'));
  }

  /* ---------------- Internal ---------------- */
  const svc = { preHandler: ctx.requireService };
  app.get('/internal/departments', svc, async () => ({ items: await sql`select * from departments order by code` }));
  app.get<{ Params: { id: string } }>('/internal/departments/:id', svc, async (req) => {
    const [d] = await sql`select * from departments where id = ${ctx.parse(z.uuid(), req.params.id)}`;
    if (!d) throw notFound('department');
    return { department: d };
  });

  /* Counts behind the campus dashboard, with the dashboard's filters. */
  app.get('/internal/stats', svc, async (req) => {
    const q = ctx.parse(
      z.object({ buildingId: z.uuid().optional(), departmentId: z.uuid().optional(), kind: z.enum(['classroom', 'laboratory']).optional() }),
      req.query,
    );
    const where = sql`
      s.kind in ('classroom','laboratory')
      and (${q.buildingId ?? null}::uuid is null or s.building_id = ${q.buildingId ?? null})
      and (${q.departmentId ?? null}::uuid is null or coalesce(s.department_id, b.department_id) = ${q.departmentId ?? null})
      and (${q.kind ?? null}::text is null or s.kind = ${q.kind ?? null})`;
    const rooms = await sql`
      select s.id, s.name, s.name_ar, s.kind, s.capacity, s.status, s.floor, s.equipment, s.building_id,
        coalesce(s.department_id, b.department_id) as department_id, b.code as building_code, b.name as building_name, b.name_ar as building_name_ar
      from spaces s join buildings b on b.id = s.building_id where ${where} order by b.code, s.name`;
    const buildings = await sql`
      select b.id, b.code, b.name, b.name_ar, b.department_id from buildings b
      where (${q.buildingId ?? null}::uuid is null or b.id = ${q.buildingId ?? null})
        and (${q.departmentId ?? null}::uuid is null or b.department_id = ${q.departmentId ?? null}
             or exists (select 1 from spaces s where s.building_id = b.id and s.department_id = ${q.departmentId ?? null}))
      order by b.code`;
    const maintenance = await sql`
      select t.category, t.severity, t.status, count(*)::int as n
      from maintenance_tickets t join spaces s on s.id = t.space_id join buildings b on b.id = s.building_id
      where ${where} and (t.status in ('open','in_progress') or t.created_at > now() - interval '30 days')
      group by 1, 2, 3`;
    return { rooms, buildings, maintenance };
  });
}
