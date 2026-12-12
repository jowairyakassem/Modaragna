import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { z } from 'zod';
import { correctionRequest, submitQrRequest, type Role } from '@modaragna/contracts';
import { badRequest, conflict, createService, every, forbidden, loadConfig, notFound, start, type ServiceContext } from '@modaragna/service-kit';
import { checkCode, codeFor, newSecret } from './qr.js';
import { matchFace } from './faces.js';
import { instant, local } from './clock.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const OPEN_BEFORE_MIN = 10;

type Session = { id: string; courseId: string; instructorId: string; roomId: string; weekday: string; startMin: number; endMin: number; deleted: boolean };
type Space = { id: string; name: string; nameAr: string | null; buildingCode: string; kind: string; capacity: number; hasAttendanceCamera: boolean };
type Camera = { id: string; purpose: string; active: boolean; spaceId: string };
type CourseInfo = { course: { id: string; code: string; title: string; titleAr: string | null }; instructorIds: string[]; students: { id: string; studentNumber: string | null }[] };
type Occurrence = { id: string; sessionId: string; courseId: string; roomId: string; heldOn: Date; startsAt: Date; endsAt: Date; method: 'face_recognition' | 'qr_code'; qrSecret: string; closedAt: Date | null; peakDetected: number; adHoc: boolean };

export async function buildApp(opts: { jobs?: boolean } = {}) {
  const config = loadConfig(4013);
  const ctx = await createService({
    name: 'attendance',
    schema: 'attendance',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
  });
  const { app, sql, call } = ctx;
  const audit = (req: Parameters<typeof ctx.user>[0], action: string, detail: Record<string, unknown>) =>
    call('user', '/internal/audit', { body: { userId: ctx.user(req).userId, action, result: 'success', detail, ip: req.ip } }).catch(() => {});

  const camerasIn = async (roomId: string) =>
    (await call<{ items: Camera[] }>('campus', '/internal/cameras', { query: { purpose: 'attendance' } })).items.filter((c) => c.spaceId === roomId && c.active);

  /** Opens an occurrence; the method depends on whether the room has an active attendance camera (FR 15.3, 15.5). */
  async function openOccurrence(s: Session, date: string, adHoc = false, now = new Date()) {
    const cams = await camerasIn(s.roomId);
    const method = cams.length ? 'face_recognition' : 'qr_code';
    const startsAt = adHoc ? now : instant(date, s.startMin);
    const endsAt = adHoc ? new Date(now.getTime() + (s.endMin - s.startMin) * 60_000) : instant(date, s.endMin);
    const [o] = await sql`
      insert into occurrences (session_id, course_id, room_id, held_on, starts_at, ends_at, method, qr_secret, ad_hoc)
      values (${s.id}, ${s.courseId}, ${s.roomId}, ${date}, ${startsAt}, ${endsAt}, ${method}, ${newSecret()}, ${adHoc})
      on conflict (session_id, held_on) do update set
        closed_at = case when ${adHoc} then null else occurrences.closed_at end,
        ends_at = case when ${adHoc} then excluded.ends_at else occurrences.ends_at end
      returning *`;
    return o as unknown as Occurrence;
  }

  /* Opens today's sessions 10 minutes before they start and closes them at the end. */
  async function scheduleCycle(now = new Date()) {
    const l = local(now);
    const due = (await sql`
      select * from sessions where not deleted and weekday = ${l.weekday}
        and start_min - ${OPEN_BEFORE_MIN} <= ${l.minutes} and end_min > ${l.minutes}`) as unknown as Session[];
    for (const s of due) {
      const [exists] = await sql`select 1 from occurrences where session_id = ${s.id} and held_on = ${l.date}`;
      if (!exists) await openOccurrence(s, l.date, false, now);
    }
    await sql`update occurrences set closed_at = now() where closed_at is null and ends_at < now()`;
  }

  /* FR 15.2–15.4: match faces from the attendance camera against portal photos of enrolled students */
  const rosterCache = new Map<string, { at: number; roster: { studentId: string; studentNumber: string; signature: number[] }[] }>();
  async function roster(o: Occurrence) {
    const hit = rosterCache.get(o.id);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.roster;
    const course = await call<CourseInfo>('user', `/internal/courses/${o.courseId}`);
    const numbers = course.students.map((s) => s.studentNumber).filter((n): n is string => !!n);
    const photos = numbers.length ? await call<{ items: { studentNumber: string; signature: number[] }[] }>('externals', '/internal/portal/photos', { body: { studentNumbers: numbers } }) : { items: [] };
    const r = photos.items
      .map((p) => ({ studentNumber: p.studentNumber, signature: p.signature, studentId: course.students.find((s) => s.studentNumber === p.studentNumber)?.id ?? '' }))
      .filter((x) => x.studentId);
    rosterCache.set(o.id, { at: Date.now(), roster: r });
    return r;
  }

  async function faceCycle() {
    const open = (await sql`select * from occurrences where closed_at is null and method = 'face_recognition' and starts_at - interval '10 minutes' <= now()`) as unknown as Occurrence[];
    for (const o of open) {
      const cams = await camerasIn(o.roomId);
      const r = await roster(o);
      for (const cam of cams) {
        try {
          // `expected` only drives the simulator; a real camera ignores it.
          let frame: { detections: { label: string; embedding?: number[] }[] } | null = await call('externals', `/internal/cameras/${cam.id}/frame`, {
            query: { expected: r.map((x) => x.studentNumber).join(',') },
          });
          const matched = new Set<string>();
          for (const d of frame!.detections) {
            if (d.label !== 'face' || !d.embedding) continue;
            const id = matchFace(d.embedding, r);
            if (id) matched.add(id);
          }
          frame = null; // NFR19: the frame is discarded after matching and never stored.
          for (const studentId of matched)
            await sql`
              insert into records (occurrence_id, session_id, course_id, student_id, method)
              values (${o.id}, ${o.sessionId}, ${o.courseId}, ${studentId}, 'face_recognition')
              on conflict (occurrence_id, student_id) do nothing`;
          await sql`update occurrences set peak_detected = greatest(peak_detected, ${matched.size}) where id = ${o.id}`;
        } catch (err) {
          app.log.warn({ err, cameraId: cam.id }, 'attendance frame failed');
        }
      }
    }
  }

  /* ---------------- Instructor (FR 15.12–15.15) ---------------- */
  const teacher = { preHandler: ctx.requirePermission('attendance.session') };
  const ownOcc = async (id: string, userId: string, req: Parameters<typeof ctx.user>[0]) => {
    const [o] = await sql`select o.*, s.instructor_id from occurrences o join sessions s on s.id = o.session_id where o.id = ${id}`;
    if (!o) throw notFound('session');
    if (o.instructorId !== userId) {
      ctx.auditDenied(req, 'attendance.session');
      throw forbidden('You can only manage attendance for your own sessions.');
    }
    return o as unknown as Occurrence & { instructorId: string };
  };

  app.get('/teaching', teacher, async (req) => {
    const me = ctx.user(req);
    const l = local();
    const sessions = await sql`select * from sessions where instructor_id = ${me.userId} and not deleted`;
    const occ = await sql`
      select o.id, o.session_id, o.held_on, o.starts_at, o.ends_at, o.method, o.closed_at, o.ad_hoc, o.peak_detected,
             (select count(*)::int from records r where r.occurrence_id = o.id and r.status = 'present') as present
      from occurrences o join sessions s on s.id = o.session_id
      where s.instructor_id = ${me.userId} order by o.starts_at desc limit 60`;
    return { today: l, sessions, occurrences: occ };
  });

  /* Start attendance now (a make-up class or an early start). */
  app.post<{ Params: { sessionId: string } }>('/sessions/:sessionId/open', teacher, async (req) => {
    const me = ctx.user(req);
    const [s] = (await sql`select * from sessions where id = ${ctx.parse(z.uuid(), req.params.sessionId)} and not deleted`) as unknown as Session[];
    if (!s) throw notFound('session');
    if (s.instructorId !== me.userId) {
      ctx.auditDenied(req, 'attendance.open');
      throw forbidden();
    }
    const o = await openOccurrence(s, local().date, true);
    await audit(req, 'attendance_opened', { occurrenceId: o.id, sessionId: s.id, method: o.method });
    return { occurrence: { id: o.id, method: o.method, endsAt: o.endsAt } };
  });

  app.post<{ Params: { id: string } }>('/occurrences/:id/close', teacher, async (req) => {
    const o = await ownOcc(ctx.parse(z.uuid(), req.params.id), ctx.user(req).userId, req);
    await sql`update occurrences set closed_at = now() where id = ${o.id} and closed_at is null`;
    return { ok: true };
  });

  /* The rotating QR shown on the instructor's screen (FR 15.5) */
  app.get<{ Params: { id: string } }>('/occurrences/:id/qr', teacher, async (req) => {
    const o = await ownOcc(ctx.parse(z.uuid(), req.params.id), ctx.user(req).userId, req);
    if (o.closedAt) throw conflict('session_closed', 'Attendance for this session is closed.');
    const c = codeFor(o.qrSecret, o.id);
    const url = `${config.PUBLIC_APP_URL}/attendance/scan?o=${o.id}&c=${encodeURIComponent(c.code)}`;
    const svg = await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1, color: { dark: '#0F1E36', light: '#FFFFFF' } });
    return { svg, short: c.short, expiresAt: c.expiresAt, url };
  });

  app.get<{ Params: { id: string } }>('/occurrences/:id', teacher, async (req) => {
    const o = await ownOcc(ctx.parse(z.uuid(), req.params.id), ctx.user(req).userId, req);
    const course = await call<CourseInfo>('user', `/internal/courses/${o.courseId}`);
    const people = course.students.length
      ? (await call<{ items: { id: string; fullName: string; fullNameAr: string | null; studentNumber: string | null }[] }>('user', '/internal/users/lookup', { body: { ids: course.students.map((s) => s.id) } })).items
      : [];
    const recs = await sql`select * from records where occurrence_id = ${o.id}`;
    const corr = await sql`select * from corrections where occurrence_id = ${o.id} order by corrected_at desc`;
    const students = people
      .map((p) => {
        const r = recs.find((x) => x.studentId === p.id);
        return {
          studentId: p.id, fullName: p.fullName, fullNameAr: p.fullNameAr, studentNumber: p.studentNumber,
          status: r?.status ?? 'absent', recordedAt: r?.recordedAt ?? null, method: r?.method ?? null,
          corrections: corr.filter((c) => c.studentId === p.id),
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    const { qrSecret: _s, ...safe } = o;
    return { occurrence: safe, course: course.course, enrolled: course.students.length, present: students.filter((s) => s.status === 'present').length, students };
  });

  app.post<{ Params: { id: string; studentId: string } }>('/occurrences/:id/students/:studentId/correction', teacher, async (req) => {
    const me = ctx.user(req);
    const o = await ownOcc(ctx.parse(z.uuid(), req.params.id), me.userId, req);
    const studentId = ctx.parse(z.uuid(), req.params.studentId);
    const body = ctx.parse(correctionRequest, req.body); // FR 15.14: a written reason is required
    const course = await call<CourseInfo>('user', `/internal/courses/${o.courseId}`);
    if (!course.students.some((s) => s.id === studentId)) throw badRequest('not_enrolled', 'This student is not enrolled in the course.');
    const result = await sql.begin(async (tx) => {
      const [r] = await tx`select * from records where occurrence_id = ${o.id} and student_id = ${studentId} for update`;
      const previous = r?.status ?? 'absent';
      if (previous === body.status) return null;
      if (r) await tx`update records set status = ${body.status} where id = ${r.id as string}`;
      else
        await tx`insert into records (occurrence_id, session_id, course_id, student_id, method, status)
                 values (${o.id}, ${o.sessionId}, ${o.courseId}, ${studentId}, 'instructor_correction', ${body.status})`;
      const [c] = await tx`
        insert into corrections (occurrence_id, student_id, instructor_id, previous_status, updated_status, reason)
        values (${o.id}, ${studentId}, ${me.userId}, ${previous}, ${body.status}, ${body.reason}) returning *`;
      return c;
    });
    if (!result) throw conflict('no_change', `The student is already marked ${body.status}.`);
    await audit(req, 'attendance_corrected', { occurrenceId: o.id, studentId, to: body.status });
    return { correction: result };
  });

  /* ---------------- Students (FR 15.6, 15.10, 15.11, 15.16, 15.17) ---------------- */
  const student = { preHandler: ctx.requirePermission('attendance.submit') };
  app.post('/submit-qr', student, async (req) => {
    const me = ctx.user(req);
    const b = ctx.parse(submitQrRequest, req.body);
    const fail = async (reason: string, occurrenceId: string | null = b.sessionOccurrenceId) => {
      await sql`insert into attempts (occurrence_id, student_id, method, accepted, reason) values (${occurrenceId}, ${me.userId}, 'qr_code', false, ${reason})`;
      return { accepted: false, reason };
    };
    const [o] = (await sql`select * from occurrences where id = ${b.sessionOccurrenceId}`) as unknown as Occurrence[];
    if (!o) return fail('invalid_code', null);
    const check = checkCode(o.qrSecret, o.id, b.code);
    if (check === 'invalid') {
      // Is it the live code of a different open session? Then the student is in the wrong session.
      const others = (await sql`select id, qr_secret from occurrences where closed_at is null and id <> ${o.id}`) as unknown as Occurrence[];
      return fail(others.some((x) => checkCode(x.qrSecret, x.id, b.code) === 'valid') ? 'wrong_session' : 'invalid_code');
    }
    if (check === 'expired') return fail('expired_code');
    if (o.closedAt || o.endsAt < new Date()) return fail('session_not_open');
    if (o.method !== 'qr_code') return fail('camera_room');
    const course = await call<CourseInfo>('user', `/internal/courses/${o.courseId}`); // FR 15.1: SIS enrolment
    if (!course.students.some((s) => s.id === me.userId)) return fail('not_enrolled');
    const [rec] = await sql`
      insert into records (occurrence_id, session_id, course_id, student_id, method)
      values (${o.id}, ${o.sessionId}, ${o.courseId}, ${me.userId}, 'qr_code')
      on conflict (occurrence_id, student_id) do nothing returning recorded_at`;
    if (!rec) return fail('duplicate');
    await sql`insert into attempts (occurrence_id, student_id, method, accepted) values (${o.id}, ${me.userId}, 'qr_code', true)`;
    return { accepted: true, recordedAt: rec.recordedAt, course: course.course };
  });

  /* The student's sessions happening now, and whether they are already marked present */
  app.get('/now', student, async (req) => {
    const me = ctx.user(req);
    const { studying } = await call<{ studying: string[] }>('user', `/internal/users/${me.userId}/courses`);
    if (!studying.length) return { items: [] };
    const open = await sql`
      select o.id, o.course_id, o.room_id, o.method, o.starts_at, o.ends_at,
             (select status from records r where r.occurrence_id = o.id and r.student_id = ${me.userId}) as status
      from occurrences o where o.closed_at is null and o.ends_at > now() and o.course_id in ${sql(studying)}`;
    return { items: open };
  });

  const ownRecords = async (studentId: string) =>
    sql`
      select r.id, r.course_id, r.session_id, r.recorded_at, r.method, r.status, o.held_on, o.starts_at
      from records r join occurrences o on o.id = r.occurrence_id
      where r.student_id = ${studentId} order by o.starts_at desc limit 200`;

  app.get('/mine', { preHandler: ctx.requirePermission('attendance.own') }, async (req) => {
    const me = ctx.user(req);
    const { studying } = await call<{ studying: string[] }>('user', `/internal/users/${me.userId}/courses`);
    const held = studying.length
      ? await sql`select course_id, count(*)::int as held from occurrences where course_id in ${sql(studying)} and (closed_at is not null or starts_at < now()) group by course_id`
      : [];
    const attempts = await sql`select attempted_at, accepted, reason, method from attempts where student_id = ${me.userId} order by attempted_at desc limit 10`;
    return { records: await ownRecords(me.userId), heldPerCourse: held, attempts };
  });

  /* A direct request for someone else's records is refused and audited (FR 15.17, NFR20). */
  app.get<{ Params: { id: string } }>('/students/:id/records', { preHandler: ctx.requirePermission('attendance.own', 'attendance.session') }, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    if ((me.role as Role) === 'student' && id !== me.userId) {
      ctx.auditDenied(req, 'attendance.other_student');
      throw forbidden('You can only see your own attendance.');
    }
    if (me.role === 'instructor') {
      const { teaching } = await call<{ teaching: string[] }>('user', `/internal/users/${me.userId}/courses`);
      const rows = await ownRecords(id);
      return { records: rows.filter((r) => teaching.includes(String(r.courseId))) };
    }
    return { records: await ownRecords(id) };
  });

  internal(ctx, sql);

  if (opts.jobs !== false) {
    every(sql, 'attendance.schedule', 30, () => scheduleCycle(), app.log);
    every(sql, 'attendance.faces', 60, faceCycle, app.log, false);
  }
  return Object.assign(ctx, { scheduleCycle, faceCycle, openOccurrence });
}

function internal(ctx: ServiceContext, sql: ServiceContext['sql']) {
  const { app } = ctx;
  const svc = { preHandler: ctx.requireService };
  const sessionBody = z.union([
    z.object({ id: z.uuid(), deleted: z.literal(true) }),
    z.object({ id: z.uuid(), courseId: z.uuid(), instructorId: z.uuid(), roomId: z.uuid(), weekday: z.string(), startMin: z.number().int(), endMin: z.number().int() }),
  ]);
  /* IAttendance.registerSession — pushed by the Timetable service */
  app.post('/internal/sessions', svc, async (req) => {
    const b = ctx.parse(sessionBody, req.body);
    if ('deleted' in b) {
      await sql`update sessions set deleted = true, updated_at = now() where id = ${b.id}`;
      return { ok: true };
    }
    await sql`
      insert into sessions (id, course_id, instructor_id, room_id, weekday, start_min, end_min)
      values (${b.id}, ${b.courseId}, ${b.instructorId}, ${b.roomId}, ${b.weekday}, ${b.startMin}, ${b.endMin})
      on conflict (id) do update set course_id = excluded.course_id, instructor_id = excluded.instructor_id, room_id = excluded.room_id,
        weekday = excluded.weekday, start_min = excluded.start_min, end_min = excluded.end_min, deleted = false, updated_at = now()`;
    return { ok: true };
  });

  /* getAverageAttendance(roomId, day, time) — FR 14.7 */
  app.post('/internal/average-attendance', svc, async (req) => {
    const b = ctx.parse(z.object({ roomId: z.uuid(), weekday: z.string(), startMin: z.number().int(), endMin: z.number().int() }), req.body);
    const [r] = await sql`
      select avg(present)::float as average, count(*)::int as sessions from (
        select o.id, (select count(*) from records r where r.occurrence_id = o.id and r.status = 'present') as present
        from occurrences o join sessions s on s.id = o.session_id
        where o.room_id = ${b.roomId} and s.weekday = ${b.weekday}
          and int4range(s.start_min, s.end_min) && int4range(${b.startMin}, ${b.endMin})
          and o.starts_at < now() and o.held_on > current_date - 120
      ) x`;
    return { average: r?.average ?? null, sessions: r?.sessions ?? 0 };
  });

  /* getPeakAttendance(sessionId) — FR 14.12 */
  app.get<{ Params: { id: string } }>('/internal/sessions/:id/peaks', svc, async (req) => ({
    items: await sql`
      select o.held_on::text as date, o.method, o.peak_detected,
             (select count(*)::int from records r where r.occurrence_id = o.id and r.status = 'present') as present
      from occurrences o where o.session_id = ${ctx.parse(z.uuid(), req.params.id)} and o.starts_at < now()
      order by o.held_on desc limit 30`,
  }));

  app.get<{ Params: { id: string } }>('/internal/rooms/:id/history-size', svc, async (req) => {
    const [r] = await sql`select count(*)::int as records from occurrences where room_id = ${ctx.parse(z.uuid(), req.params.id)}`;
    return { records: r!.records };
  });

  app.get('/internal/privacy', svc, async () => ({
    tables: await sql`select table_name, array_agg(column_name::text order by ordinal_position) as columns
      from information_schema.columns where table_schema = current_schema() group by table_name order by table_name`,
    storesFrames: false,
  }));
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
