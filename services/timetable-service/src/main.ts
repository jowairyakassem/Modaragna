import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { sessionInput, simulationInput, WEEKDAYS } from '@modaragna/contracts';
import { badRequest, conflict, createService, forbidden, HttpError, loadConfig, notFound, notify, start, type Sql } from '@modaragna/service-kit';
import { toMin, toTime } from './time.js';

const here = path.dirname(fileURLToPath(import.meta.url));

type Space = { id: string; name: string; nameAr: string | null; kind: string; capacity: number; buildingCode: string; buildingName: string; hasAttendanceCamera: boolean };
type CourseInfo = { course: { id: string; code: string; title: string; titleAr: string | null }; instructorIds: string[]; students: { id: string }[] };
type Session = { id: string; courseId: string; instructorId: string; roomId: string; weekday: string; startMin: number; endMin: number };

export async function buildApp() {
  const config = loadConfig(4012);
  const ctx = await createService({
    name: 'timetable',
    schema: 'timetable',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
  });
  const { app, sql, call } = ctx;
  const audit = (req: Parameters<typeof ctx.user>[0], action: string, detail: Record<string, unknown>) =>
    call('user', '/internal/audit', { body: { userId: ctx.user(req).userId, action, result: 'success', detail, ip: req.ip } }).catch(() => {});

  const spaces = async () => (await call<{ items: Space[] }>('campus', '/internal/spaces')).items;
  const teachingRoom = async (roomId: string) => {
    const s = (await spaces()).find((x) => x.id === roomId);
    if (!s) throw badRequest('unknown_room', 'Choose an existing room.');
    if (s.kind === 'shared_area') throw badRequest('not_teaching_room', 'Sessions can only be held in classrooms or laboratories.');
    return s;
  };

  /** FR 14.2: explain any room or instructor clash before the database would refuse it. */
  async function findClashes(tx: Sql, s: { roomId: string; instructorId: string; weekday: string; startMin: number; endMin: number }, excludeId?: string) {
    return tx`
      select id, course_id, instructor_id, room_id, weekday, start_min, end_min,
             case when room_id = ${s.roomId} then 'room' else 'instructor' end as kind
      from sessions
      where weekday = ${s.weekday} and int4range(start_min, end_min) && int4range(${s.startMin}, ${s.endMin})
        and (room_id = ${s.roomId} or instructor_id = ${s.instructorId})
        and (${excludeId ?? null}::uuid is null or id <> ${excludeId ?? null})`;
  }

  async function describeClash(clashes: Record<string, unknown>[]) {
    const c = clashes[0]!;
    const course = await call<CourseInfo>('user', `/internal/courses/${c.courseId}`).catch(() => null);
    const room = (await spaces()).find((s) => s.id === c.roomId);
    const code = c.kind === 'room' ? 'room_clash' : 'instructor_clash';
    const when = `${c.weekday} ${toTime(Number(c.startMin))}–${toTime(Number(c.endMin))}`;
    const msg =
      c.kind === 'room'
        ? `${room?.buildingCode ?? ''} ${room?.name ?? 'This room'} is already booked for ${course?.course.code ?? 'another course'} on ${when}.`
        : `The instructor already teaches ${course?.course.code ?? 'another course'} on ${when}.`;
    return new HttpError(409, code, msg.trim(), { clashes: clashes.map((x) => ({ ...x, course: course?.course.code })) });
  }

  /** Timetable sends sessions to Attendance (Table 2.7), so Attendance never calls back. */
  const pushToAttendance = (s: Session | { id: string; deleted: true }) =>
    call('attendance', '/internal/sessions', { body: s }).catch((err) => app.log.error({ err }, 'could not register session with attendance'));

  const manage = { preHandler: ctx.requirePermission('timetable.manage') };
  const readG = { preHandler: ctx.requirePermission('timetable.read') };

  const enrich = async (rows: Session[]) => {
    const [sp, courses] = await Promise.all([
      spaces(),
      rows.length ? call<{ items: { id: string; code: string; title: string; titleAr: string | null; enrolled: number }[] }>('user', '/internal/courses/lookup', { body: { ids: [...new Set(rows.map((r) => r.courseId))] } }) : { items: [] },
    ]);
    const instructors = rows.length
      ? (await call<{ items: { id: string; fullName: string; fullNameAr: string | null }[] }>('user', '/internal/users/lookup', { body: { ids: [...new Set(rows.map((r) => r.instructorId))] } })).items
      : [];
    return rows.map((r) => {
      const room = sp.find((s) => s.id === r.roomId);
      const c = courses.items.find((x) => x.id === r.courseId);
      const ins = instructors.find((i) => i.id === r.instructorId);
      return {
        id: r.id, courseId: r.courseId, instructorId: r.instructorId, roomId: r.roomId, weekday: r.weekday,
        startTime: toTime(r.startMin), endTime: toTime(r.endMin),
        course: c ? { code: c.code, title: c.title, titleAr: c.titleAr, enrolled: c.enrolled } : null,
        instructor: ins ? { fullName: ins.fullName, fullNameAr: ins.fullNameAr } : null,
        room: room ? { name: room.name, nameAr: room.nameAr, building: room.buildingCode, capacity: room.capacity, kind: room.kind, hasAttendanceCamera: room.hasAttendanceCamera } : null,
      };
    });
  };

  /* FR 14.3, 14.4: weekly timetable of a room, instructor or course; students and instructors see their own */
  app.get('/sessions', readG, async (req) => {
    const me = ctx.user(req);
    const q = ctx.parse(z.object({ roomId: z.uuid().optional(), instructorId: z.uuid().optional(), courseId: z.uuid().optional() }), req.query);
    let rows: Session[];
    if (me.role === 'administrator') {
      rows = (await sql`
        select * from sessions
        where (${q.roomId ?? null}::uuid is null or room_id = ${q.roomId ?? null})
          and (${q.instructorId ?? null}::uuid is null or instructor_id = ${q.instructorId ?? null})
          and (${q.courseId ?? null}::uuid is null or course_id = ${q.courseId ?? null})
        order by array_position(${sql.array([...WEEKDAYS])}::text[], weekday), start_min`) as unknown as Session[];
    } else {
      const mine = await call<{ teaching: string[]; studying: string[] }>('user', `/internal/users/${me.userId}/courses`);
      const ids = me.role === 'instructor' ? mine.teaching : mine.studying;
      rows = ids.length
        ? ((await sql`
            select * from sessions where course_id in ${sql(ids)} ${me.role === 'instructor' ? sql`or instructor_id = ${me.userId}` : sql``}
            order by array_position(${sql.array([...WEEKDAYS])}::text[], weekday), start_min`) as unknown as Session[])
        : [];
    }
    return { items: await enrich(rows) };
  });

  /* FR 14.1, 14.2 */
  app.post('/sessions', manage, async (req, reply) => {
    const me = ctx.user(req);
    const b = ctx.parse(sessionInput, req.body);
    await teachingRoom(b.roomId);
    const course = await call<CourseInfo>('user', `/internal/courses/${b.courseId}`).catch(() => null);
    if (!course) throw badRequest('unknown_course', 'Choose an existing course.');
    if (!course.instructorIds.includes(b.instructorId)) throw badRequest('instructor_not_assigned', 'This instructor is not assigned to the course. Assign them first.');
    const s = { roomId: b.roomId, instructorId: b.instructorId, weekday: b.weekday, startMin: toMin(b.startTime), endMin: toMin(b.endTime) };
    const clashes = await findClashes(sql, s);
    if (clashes.length) throw await describeClash(clashes);
    let row: Session;
    try {
      [row] = (await sql`
        insert into sessions (course_id, instructor_id, room_id, weekday, start_min, end_min)
        values (${b.courseId}, ${b.instructorId}, ${b.roomId}, ${b.weekday}, ${s.startMin}, ${s.endMin}) returning *`) as unknown as [Session];
    } catch (err) {
      // A concurrent insert won the race; the exclusion constraint has the final word.
      if ((err as { code?: string }).code === '23P01') throw await describeClash(await findClashes(sql, s));
      throw err;
    }
    await sql`insert into changes (session_id, after, changed_by, source) values (${row.id}, ${sql.json(row as never)}, ${me.userId}, 'create')`;
    await pushToAttendance(row);
    await audit(req, 'session_created', { id: row.id, courseId: b.courseId });
    return reply.status(201).send({ session: (await enrich([row]))[0] });
  });

  app.patch<{ Params: { id: string } }>('/sessions/:id', manage, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const b = ctx.parse(sessionInput, req.body);
    const [before] = (await sql`select * from sessions where id = ${id}`) as unknown as Session[];
    if (!before) throw notFound('session');
    await teachingRoom(b.roomId);
    const s = { roomId: b.roomId, instructorId: b.instructorId, weekday: b.weekday, startMin: toMin(b.startTime), endMin: toMin(b.endTime) };
    const clashes = await findClashes(sql, s, id);
    if (clashes.length) throw await describeClash(clashes);
    const [row] = (await sql`
      update sessions set course_id = ${b.courseId}, instructor_id = ${b.instructorId}, room_id = ${b.roomId}, weekday = ${b.weekday},
        start_min = ${s.startMin}, end_min = ${s.endMin}, updated_at = now()
      where id = ${id} returning *`) as unknown as [Session];
    await sql`insert into changes (session_id, before, after, changed_by, source) values (${id}, ${sql.json(before as never)}, ${sql.json(row as never)}, ${me.userId}, 'edit')`;
    await pushToAttendance(row);
    await notifyChange(row, before);
    await audit(req, 'session_updated', { id });
    return { session: (await enrich([row]))[0] };
  });

  app.delete<{ Params: { id: string } }>('/sessions/:id', manage, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const [row] = await sql`delete from sessions where id = ${id} returning *`;
    if (!row) throw notFound('session');
    await sql`insert into changes (session_id, before, changed_by, source) values (${id}, ${sql.json(row as never)}, ${me.userId}, 'delete')`;
    await pushToAttendance({ id, deleted: true });
    await audit(req, 'session_deleted', { id });
    return { ok: true };
  });

  /* FR 14.10, 14.11: tell the instructor and the enrolled students */
  async function notifyChange(after: Session, before: Session) {
    const course = await call<CourseInfo>('user', `/internal/courses/${after.courseId}`).catch(() => null);
    const room = (await spaces()).find((s) => s.id === after.roomId);
    const userIds = [...new Set([after.instructorId, before.instructorId, ...(course?.students.map((s) => s.id) ?? [])])];
    await notify(call, {
      userIds,
      type: 'timetable_change',
      titleKey: 'timetable_change.title',
      bodyKey: 'timetable_change.body',
      params: { course: course?.course.code ?? '', room: `${room?.buildingCode ?? ''} ${room?.name ?? ''}`.trim(), day: after.weekday, start: toTime(after.startMin), end: toTime(after.endMin) },
      link: '/timetable',
      dedupeKey: `timetable:${after.id}:${Date.now()}`,
    }).catch((err) => app.log.error({ err }, 'timetable notification failed'));
  }

  /* FR 14.5–14.8, 14.7: simulate a move without touching the real timetable */
  app.post('/simulations', manage, async (req, reply) => {
    const me = ctx.user(req);
    const b = ctx.parse(simulationInput, req.body);
    const [session] = (await sql`select * from sessions where id = ${b.sessionId}`) as unknown as Session[];
    if (!session) throw notFound('session');
    const room = await teachingRoom(b.roomId);
    const s = { roomId: b.roomId, instructorId: session.instructorId, weekday: b.weekday, startMin: toMin(b.startTime), endMin: toMin(b.endTime) };
    const clashes = await findClashes(sql, s, session.id);
    const course = await call<CourseInfo>('user', `/internal/courses/${session.courseId}`);
    const enrolled = course.students.length;
    const avg = await call<{ average: number | null; sessions: number }>('attendance', '/internal/average-attendance', {
      body: { roomId: b.roomId, weekday: b.weekday, startMin: s.startMin, endMin: s.endMin },
    }).catch(() => ({ average: null, sessions: 0 }));
    const clashList = await Promise.all(
      clashes.map(async (c) => {
        const cc = await call<CourseInfo>('user', `/internal/courses/${c.courseId}`).catch(() => null);
        return { kind: c.kind, course: cc?.course.code ?? null, weekday: c.weekday, startTime: toTime(Number(c.startMin)), endTime: toTime(Number(c.endMin)) };
      }),
    );
    const result = {
      room: { id: room.id, name: room.name, nameAr: room.nameAr, building: room.buildingCode, capacity: room.capacity },
      enrolled,
      overCapacity: enrolled > room.capacity,
      averageAttendance: avg.average === null ? null : Math.round(avg.average * 10) / 10,
      averageBasedOn: avg.sessions,
      clashes: clashList,
      canApply: clashList.length === 0,
    };
    const [sim] = await sql`
      insert into simulations (session_id, room_id, weekday, start_min, end_min, result, created_by)
      values (${session.id}, ${b.roomId}, ${b.weekday}, ${s.startMin}, ${s.endMin}, ${sql.json(result as never)}, ${me.userId})
      returning id, created_at`;
    return reply.status(201).send({ simulation: { id: sim!.id, sessionId: session.id, weekday: b.weekday, startTime: b.startTime, endTime: b.endTime, ...result } });
  });

  /* FR 14.9: apply an approved simulation */
  app.post<{ Params: { id: string } }>('/simulations/:id/apply', manage, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const [sim] = await sql`select * from simulations where id = ${id}`;
    if (!sim) throw notFound('simulation');
    if (sim.status !== 'draft') throw conflict('already_applied', 'This simulation was already applied or discarded.');
    const [before] = (await sql`select * from sessions where id = ${sim.sessionId as string}`) as unknown as Session[];
    if (!before) throw notFound('session');
    const s = { roomId: String(sim.roomId), instructorId: before.instructorId, weekday: String(sim.weekday), startMin: Number(sim.startMin), endMin: Number(sim.endMin) };
    const clashes = await findClashes(sql, s, before.id);
    if (clashes.length) throw await describeClash(clashes); // the timetable changed since the simulation ran
    const [row] = (await sql`
      update sessions set room_id = ${s.roomId}, weekday = ${s.weekday}, start_min = ${s.startMin}, end_min = ${s.endMin}, updated_at = now()
      where id = ${before.id} returning *`) as unknown as [Session];
    await sql`update simulations set status = 'applied', applied_at = now() where id = ${id}`;
    await sql`insert into changes (session_id, before, after, changed_by, source) values (${row.id}, ${sql.json(before as never)}, ${sql.json(row as never)}, ${me.userId}, 'simulation')`;
    await pushToAttendance(row);
    await notifyChange(row, before);
    await audit(req, 'timetable_change_applied', { sessionId: row.id, simulationId: id });
    return { session: (await enrich([row]))[0] };
  });

  app.post<{ Params: { id: string } }>('/simulations/:id/discard', manage, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    await sql`update simulations set status = 'discarded' where id = ${id} and status = 'draft'`;
    return { ok: true };
  });

  /* FR 14.12: peak attendance of past occurrences next to enrolment */
  app.get<{ Params: { id: string } }>('/sessions/:id/attendance', { preHandler: ctx.requirePermission('timetable.manage', 'attendance.session') }, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const [s] = (await sql`select * from sessions where id = ${id}`) as unknown as Session[];
    if (!s) throw notFound('session');
    if (me.role === 'instructor' && s.instructorId !== me.userId) {
      ctx.auditDenied(req, 'timetable.attendance');
      throw forbidden();
    }
    const course = await call<CourseInfo>('user', `/internal/courses/${s.courseId}`);
    const peaks = await call<{ items: { date: string; present: number; peak: number }[] }>('attendance', `/internal/sessions/${id}/peaks`);
    return { enrolled: course.students.length, occurrences: peaks.items, session: (await enrich([s]))[0] };
  });

  app.get('/internal/sessions', { preHandler: ctx.requireService }, async () => ({ items: await sql`select * from sessions` }));

  app.get<{ Params: { id: string } }>('/internal/sessions/:id', { preHandler: ctx.requireService }, async (req) => {
    const [row] = (await sql`select * from sessions where id = ${ctx.parse(z.uuid(), req.params.id)}`) as unknown as Session[];
    if (!row) throw notFound('session');
    return { session: (await enrich([row]))[0] };
  });

  /*
   * An approved room request moves a weekly session to another room. The exclusion constraint
   * on sessions still guards against a clash, so two approvals can never take the same slot.
   */
  app.post<{ Params: { id: string } }>('/internal/sessions/:id/move', { preHandler: ctx.requireService }, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const b = ctx.parse(z.object({ roomId: z.uuid(), changedBy: z.uuid(), requestId: z.uuid() }), req.body);
    const [before] = (await sql`select * from sessions where id = ${id}`) as unknown as Session[];
    if (!before) throw notFound('session');
    await teachingRoom(b.roomId);
    let row: Session;
    try {
      [row] = (await sql`update sessions set room_id = ${b.roomId}, updated_at = now() where id = ${id} returning *`) as unknown as [Session];
    } catch (err) {
      if ((err as { code?: string }).code === '23P01') throw conflict('room_clash', 'Another session already uses this room at that time.');
      throw err;
    }
    await sql`insert into changes (session_id, before, after, changed_by, source) values (${id}, ${sql.json(before as never)}, ${sql.json({ ...row, requestId: b.requestId } as never)}, ${b.changedBy}, 'room_request')`;
    await pushToAttendance(row);
    await notifyChange(row, before);
    return { session: row };
  });

  return ctx;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
