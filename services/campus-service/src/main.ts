import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { buildingInput, cameraInput, spaceInput } from '@modaragna/contracts';
import { badRequest, conflict, createService, HttpError, loadConfig, notFound, start, type ServiceContext, type Sql } from '@modaragna/service-kit';
import { smartRoutes } from './smart.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const simulate = () => process.env.SIMULATE_EXTERNALS !== 'false';

export async function buildApp() {
  const config = loadConfig(4002);
  const ctx = await createService({
    name: 'campus',
    schema: 'campus',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
  });
  const { app, sql, call } = ctx;
  const read = { preHandler: ctx.requirePermission('campus.read') };
  const manage = { preHandler: ctx.requirePermission('campus.manage') };
  const audit = (req: Parameters<typeof ctx.user>[0], action: string, detail: Record<string, unknown>) =>
    call('user', '/internal/audit', { body: { userId: ctx.user(req).userId, action, result: 'success', detail, ip: req.ip } }).catch(() => {});

  /* ---------------- Buildings (FR 3.1) ---------------- */
  app.get('/buildings', read, async () => ({
    items: await sql`
      select b.*,
        (select count(*)::int from spaces s where s.building_id = b.id) as space_count,
        (select count(*)::int from spaces s where s.building_id = b.id and s.kind = 'shared_area') as shared_area_count,
        (select coalesce(sum(capacity), 0)::int from spaces s where s.building_id = b.id and s.kind = 'shared_area') as shared_capacity
      from buildings b order by b.code`,
  }));

  app.get<{ Params: { id: string } }>('/buildings/:id', read, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [b] = await sql`select * from buildings where id = ${id}`;
    if (!b) throw notFound('building');
    const spaces = await sql`
      select s.*, (select count(*)::int from cameras c where c.space_id = s.id) as camera_count
      from spaces s where s.building_id = ${id} order by s.floor, s.name`;
    return { building: b, spaces };
  });

  app.post('/buildings', manage, async (req, reply) => {
    const b = ctx.parse(buildingInput, req.body);
    const [dup] = await sql`select 1 from buildings where code = ${b.code}`;
    if (dup) throw conflict('code_taken', 'Another building already uses this code.');
    const [row] = await sql`
      insert into buildings (code, name, name_ar, latitude, longitude, plan_x, plan_y, plan_w, plan_h)
      values (${b.code}, ${b.name}, ${b.nameAr ?? null}, ${b.latitude}, ${b.longitude}, ${b.planX}, ${b.planY}, ${b.planW}, ${b.planH})
      returning *`;
    await audit(req, 'building_created', { id: row!.id, code: b.code });
    return reply.status(201).send({ building: row });
  });

  app.patch<{ Params: { id: string } }>('/buildings/:id', manage, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const b = ctx.parse(buildingInput, req.body);
    const [dup] = await sql`select 1 from buildings where code = ${b.code} and id <> ${id}`;
    if (dup) throw conflict('code_taken', 'Another building already uses this code.');
    const [row] = await sql`
      update buildings set code = ${b.code}, name = ${b.name}, name_ar = ${b.nameAr ?? null}, latitude = ${b.latitude}, longitude = ${b.longitude},
        plan_x = ${b.planX}, plan_y = ${b.planY}, plan_w = ${b.planW}, plan_h = ${b.planH}, updated_at = now()
      where id = ${id} returning *`;
    if (!row) throw notFound('building');
    await audit(req, 'building_updated', { id });
    return { building: row };
  });

  app.delete<{ Params: { id: string } }>('/buildings/:id', manage, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [{ n }] = (await sql`select count(*)::int as n from spaces where building_id = ${id}`) as unknown as [{ n: number }];
    if (n > 0) throw conflict('building_has_spaces', 'Remove or move this building’s spaces first.', { spaces: n });
    const [row] = await sql`delete from buildings where id = ${id} returning code`;
    if (!row) throw notFound('building');
    await audit(req, 'building_deleted', { id, code: row.code });
    return { ok: true };
  });

  /* ---------------- Spaces (FR 3.2, 3.5) ---------------- */
  const spaceSelect = () => sql`
    select s.*, b.name as building_name, b.name_ar as building_name_ar, b.code as building_code,
      coalesce(s.department_id, b.department_id) as effective_department_id,
      exists (select 1 from cameras c where c.space_id = s.id and c.purpose = 'attendance' and c.active) as has_attendance_camera,
      exists (select 1 from cameras c where c.space_id = s.id and c.purpose = 'occupancy' and c.active) as has_occupancy_camera
    from spaces s join buildings b on b.id = s.building_id`;

  app.get('/spaces', read, async (req) => {
    const q = ctx.parse(z.object({ buildingId: z.uuid().optional(), kind: z.enum(['classroom', 'laboratory', 'shared_area', 'teaching']).optional() }), req.query);
    const kindFilter = q.kind === 'teaching' ? sql`s.kind in ('classroom','laboratory')` : q.kind ? sql`s.kind = ${q.kind}` : sql`true`;
    return {
      items: await sql`${spaceSelect()} where (${q.buildingId ?? null}::uuid is null or s.building_id = ${q.buildingId ?? null}) and ${kindFilter} order by b.code, s.floor, s.name`,
    };
  });

  app.get<{ Params: { id: string } }>('/spaces/:id', read, async (req) => {
    const [s] = await sql`${spaceSelect()} where s.id = ${ctx.parse(z.uuid(), req.params.id)}`;
    if (!s) throw notFound('space');
    return { space: s };
  });

  app.post('/spaces', manage, async (req, reply) => {
    const s = ctx.parse(spaceInput, req.body);
    const [b] = await sql`select 1 from buildings where id = ${s.buildingId}`;
    if (!b) throw badRequest('unknown_building', 'Choose an existing building.');
    const [dup] = await sql`select 1 from spaces where building_id = ${s.buildingId} and name = ${s.name}`;
    if (dup) throw conflict('name_taken', 'This building already has a space with this name.');
    const [row] = await sql`
      insert into spaces (building_id, name, name_ar, kind, area_type, floor, capacity)
      values (${s.buildingId}, ${s.name}, ${s.nameAr ?? null}, ${s.kind}, ${s.kind === 'shared_area' ? s.areaType! : null}, ${s.floor}, ${s.capacity})
      returning *`;
    await audit(req, 'space_created', { id: row!.id, name: s.name, kind: s.kind });
    return reply.status(201).send({ space: row });
  });

  app.patch<{ Params: { id: string } }>('/spaces/:id', manage, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const s = ctx.parse(spaceInput, req.body);
    const [before] = await sql`select kind from spaces where id = ${id}`;
    if (!before) throw notFound('space');
    if (before.kind !== s.kind) {
      const [cam] = await sql`select 1 from cameras where space_id = ${id}`;
      if (cam) throw conflict('kind_has_cameras', 'Remove this space’s cameras before changing its type, because camera purposes depend on it.');
    }
    const [dup] = await sql`select 1 from spaces where building_id = ${s.buildingId} and name = ${s.name} and id <> ${id}`;
    if (dup) throw conflict('name_taken', 'This building already has a space with this name.');
    const [row] = await sql`
      update spaces set building_id = ${s.buildingId}, name = ${s.name}, name_ar = ${s.nameAr ?? null}, kind = ${s.kind},
        area_type = ${s.kind === 'shared_area' ? s.areaType! : null}, floor = ${s.floor}, capacity = ${s.capacity}, updated_at = now()
      where id = ${id} returning *`;
    // Keep the simulated camera's notion of capacity in step.
    if (simulate()) {
      const cams = await sql`select id, purpose from cameras where space_id = ${id}`;
      for (const c of cams)
        await call('externals', `/internal/cameras/${c.id}/profile`, { method: 'PUT', body: { capacity: s.capacity, areaType: row!.areaType ?? null, purpose: c.purpose } }).catch(() => {});
    }
    await audit(req, 'space_updated', { id });
    return { space: row };
  });

  /* FR 3.5: a space with occupancy or attendance history needs explicit confirmation. */
  app.delete<{ Params: { id: string }; Querystring: { confirm?: string } }>('/spaces/:id', manage, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [s] = await sql`select id, name, kind from spaces where id = ${id}`;
    if (!s) throw notFound('space');
    const [occ, att] = await Promise.all([
      s.kind === 'shared_area'
        ? call<{ records: number }>('occupancy', `/internal/areas/${id}/history-size`).catch(() => ({ records: -1 }))
        : Promise.resolve({ records: 0 }),
      s.kind !== 'shared_area'
        ? call<{ records: number }>('attendance', `/internal/rooms/${id}/history-size`).catch(() => ({ records: -1 }))
        : Promise.resolve({ records: 0 }),
    ]);
    const hasHistory = occ.records !== 0 || att.records !== 0;
    if (hasHistory && req.query.confirm !== 'true') {
      throw new HttpError(409, 'confirmation_required', 'This space has history. Confirm to delete it.', {
        occupancyRecords: occ.records,
        attendanceRecords: att.records,
      });
    }
    const cams = await sql`select id from cameras where space_id = ${id}`;
    await sql`delete from spaces where id = ${id}`;
    for (const c of cams) await call('externals', `/internal/cameras/${c.id}`, { method: 'DELETE' }).catch(() => {});
    await audit(req, 'space_deleted', { id, name: s.name, hadHistory: hasHistory });
    return { ok: true };
  });

  /* ---------------- Cameras (FR 3.3, 3.4) ---------------- */
  const camGuard = { preHandler: ctx.requirePermission('cameras.manage') };
  app.get('/cameras', camGuard, async () => {
    const items = await sql`
      select c.*, s.name as space_name, s.name_ar as space_name_ar, s.kind as space_kind, b.code as building_code, b.name as building_name
      from cameras c join spaces s on s.id = c.space_id join buildings b on b.id = s.building_id
      order by b.code, s.name, c.label`;
    const health = await call<{ items: { cameraId: string; online: boolean; lastSeenAt: string | null; offlineSince: string | null }[] }>(
      'occupancy',
      '/internal/camera-health',
    ).catch(() => ({ items: [] }));
    const byId = new Map(health.items.map((h) => [h.cameraId, h]));
    return {
      items: items.map((c) => ({ ...c, health: byId.get(String(c.id)) ?? { online: null, lastSeenAt: null, offlineSince: null } })),
      healthAvailable: health.items.length > 0 || items.length === 0,
    };
  });

  app.post('/cameras', camGuard, async (req, reply) => {
    const c = ctx.parse(cameraInput, req.body);
    const [space] = await sql`select id, kind, capacity, area_type from spaces where id = ${c.spaceId}`;
    if (!space) throw badRequest('unknown_space', 'Choose an existing space.');
    // FR 4.7: no occupancy counting in classrooms or laboratories; attendance cameras only in teaching rooms.
    if (c.purpose === 'occupancy' && space.kind !== 'shared_area')
      throw badRequest('purpose_not_allowed', 'Occupancy cameras can only be placed in shared areas. Classrooms and laboratories are never counted.');
    if (c.purpose === 'attendance' && space.kind === 'shared_area')
      throw badRequest('purpose_not_allowed', 'Attendance cameras can only be placed in classrooms or laboratories.');
    const [row] = await sql`
      insert into cameras (space_id, label, purpose, stream_url) values (${c.spaceId}, ${c.label}, ${c.purpose}, ${c.streamUrl ?? null}) returning *`;
    if (simulate())
      await call('externals', `/internal/cameras/${row!.id}/profile`, {
        method: 'PUT',
        body: { capacity: space.capacity, areaType: space.areaType ?? null, purpose: c.purpose },
      }).catch((err) => req.log.warn({ err }, 'could not provision simulated camera'));
    await audit(req, 'camera_registered', { id: row!.id, purpose: c.purpose, spaceId: c.spaceId });
    return reply.status(201).send({ camera: row });
  });

  app.patch<{ Params: { id: string } }>('/cameras/:id', camGuard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const body = ctx.parse(z.object({ label: z.string().trim().min(1).max(60).optional(), active: z.boolean().optional(), streamUrl: z.string().max(300).nullable().optional() }), req.body);
    const [row] = await sql`
      update cameras set label = coalesce(${body.label ?? null}, label), active = coalesce(${body.active ?? null}, active),
        stream_url = ${body.streamUrl === undefined ? sql`stream_url` : body.streamUrl}
      where id = ${id} returning *`;
    if (!row) throw notFound('camera');
    await audit(req, 'camera_updated', { id, ...body });
    return { camera: row };
  });

  app.delete<{ Params: { id: string } }>('/cameras/:id', camGuard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [row] = await sql`delete from cameras where id = ${id} returning id`;
    if (!row) throw notFound('camera');
    await call('externals', `/internal/cameras/${id}`, { method: 'DELETE' }).catch(() => {});
    await audit(req, 'camera_removed', { id });
    return { ok: true };
  });

  /* ---------------- Smart campus: departments, room details, status, maintenance ---------------- */
  smartRoutes(ctx, spaceSelect);

  /* ---------------- ICampus for other services ---------------- */
  internal(ctx, spaceSelect);
  return ctx;
}

function internal(ctx: ServiceContext, spaceSelect: () => unknown) {
  const { app, sql } = ctx;
  const svc = { preHandler: ctx.requireService };
  app.get('/internal/buildings', svc, async () => ({ items: await sql`select * from buildings order by code` }));
  app.get('/internal/spaces', svc, async () => ({ items: await sql`${spaceSelect() as never} order by b.code, s.floor, s.name` }));
  app.get<{ Params: { id: string } }>('/internal/spaces/:id', svc, async (req) => {
    const [s] = await sql`${spaceSelect() as never} where s.id = ${ctx.parse(z.uuid(), req.params.id)}`;
    if (!s) throw notFound('space');
    return { space: s };
  });
  app.get<{ Querystring: { purpose?: string } }>('/internal/cameras', svc, async (req) => {
    const purpose = req.query.purpose ?? null;
    return {
      items: await sql`
        select c.id, c.label, c.purpose, c.active, c.space_id, s.name as space_name, s.kind as space_kind, s.capacity, s.area_type, s.building_id
        from cameras c join spaces s on s.id = c.space_id
        where (${purpose}::text is null or c.purpose = ${purpose})`,
    };
  });
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
