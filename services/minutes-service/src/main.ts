import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { minutesContent } from '@modaragna/contracts';
import { badRequest, conflict, createService, every, forbidden, loadConfig, notFound, notify, start } from '@modaragna/service-kit';
import { generateMinutes, transcribe } from './adapters.js';
import { sampleTranscriptFor } from './samples.js';

const here = path.dirname(fileURLToPath(import.meta.url));

type Recording = { id: string; courseId: string; instructorId: string; title: string; lectureDate: string; originalName: string; filePath: string; providedTranscript: string | null };
type Course = { course: { id: string; code: string; title: string }; instructorIds: string[]; students: { id: string }[] };

export async function buildApp(opts: { jobs?: boolean } = {}) {
  const config = loadConfig(4008);
  const ctx = await createService({
    name: 'minutes',
    schema: 'minutes',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
    bodyLimit: 2 * 1024 * 1024,
  });
  const { app, sql, call } = ctx;
  const audit = (req: Parameters<typeof ctx.user>[0], action: string, detail: Record<string, unknown>) =>
    call('user', '/internal/audit', { body: { userId: ctx.user(req).userId, action, result: 'success', detail, ip: req.ip } }).catch(() => {});
  const setStatus = (id: string, status: string, reason: string | null = null) =>
    call('lecture', `/internal/recordings/${id}/status`, { method: 'PATCH', body: { status, reason } });

  /* The pipeline: transcribe (FR 9.1) → generate (9.2, 9.3) → notify (9.4). One job at a time per replica. */
  async function processNext() {
    const [job] = await sql`
      update jobs set state = 'running', attempts = attempts + 1, started_at = now()
      where recording_id = (select recording_id from jobs where state = 'queued' order by queued_at for update skip locked limit 1)
      returning recording_id, attempts`;
    if (!job) return false;
    const id = String(job.recordingId);
    let rec: Recording | null = null;
    let course: Course | null = null;
    try {
      ({ recording: rec } = await call<{ recording: Recording }>('lecture', `/internal/recordings/${id}`));
      course = await call<Course>('user', `/internal/courses/${rec.courseId}`);
      await setStatus(id, 'processing');
      const t = await transcribe({
        filePath: rec.filePath,
        fileName: rec.originalName,
        provided: rec.providedTranscript,
        simulatedText: () => sampleTranscriptFor(course!.course.code),
      });
      await sql`
        insert into transcripts (recording_id, text, language, source) values (${id}, ${t.text}, ${t.language}, ${t.source})
        on conflict (recording_id) do update set text = excluded.text, language = excluded.language, source = excluded.source, created_at = now()`;
      const { content, generator } = await generateMinutes(t.text, { title: rec.title, course: `${course.course.code} ${course.course.title}` });
      await sql`
        insert into minutes (recording_id, course_id, instructor_id, lecture_title, lecture_date, content, generator)
        values (${id}, ${rec.courseId}, ${rec.instructorId}, ${rec.title}, ${rec.lectureDate}, ${sql.json(content as never)}, ${generator})
        on conflict (recording_id) do update set content = excluded.content, generator = excluded.generator, status = 'draft', published_at = null, edited_at = null`;
      await sql`update jobs set state = 'done', finished_at = now(), last_error = null where recording_id = ${id}`;
      await setStatus(id, 'ready');
      await notify(call, {
        userIds: [rec.instructorId],
        type: 'minutes_ready',
        titleKey: 'minutes_ready.title',
        bodyKey: 'minutes_ready.body',
        params: { lecture: rec.title, course: course.course.code },
        link: `/lectures/recordings/${id}`,
        dedupeKey: `minutes_ready:${id}:${Date.now()}`,
      }).catch(() => {});
    } catch (err) {
      const reason = (err as Error).message.slice(0, 280);
      app.log.error({ err, recordingId: id }, 'minutes job failed');
      await sql`update jobs set state = 'failed', finished_at = now(), last_error = ${reason} where recording_id = ${id}`;
      await setStatus(id, 'failed', reason).catch(() => {});
      if (rec)
        await notify(call, {
          userIds: [rec.instructorId],
          type: 'minutes_ready',
          titleKey: 'minutes_failed.title',
          bodyKey: 'minutes_failed.body',
          params: { lecture: rec.title, course: course?.course.code ?? '' },
          link: `/lectures/recordings/${id}`,
          dedupeKey: `minutes_failed:${id}:${Date.now()}`,
        }).catch(() => {});
    }
    return true;
  }

  const svc = { preHandler: ctx.requireService };
  app.post('/internal/jobs', svc, async (req) => {
    const { recordingId } = ctx.parse(z.object({ recordingId: z.uuid() }), req.body);
    await sql`
      insert into jobs (recording_id) values (${recordingId})
      on conflict (recording_id) do update set state = 'queued', queued_at = now(), last_error = null`;
    setImmediate(() => void drain());
    return { queued: true };
  });

  /* FR 8.4: deleting a recording removes its transcript and minutes everywhere */
  app.delete<{ Params: { id: string } }>('/internal/recordings/:id', svc, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [m] = await sql`select id from minutes where recording_id = ${id}`;
    if (m) await call('search', `/internal/index/${m.id}`, { method: 'DELETE' });
    await sql`delete from minutes where recording_id = ${id}`;
    await sql`delete from transcripts where recording_id = ${id}`;
    await sql`delete from jobs where recording_id = ${id}`;
    return { ok: true };
  });

  let draining = false;
  async function drain() {
    if (draining) return;
    draining = true;
    try {
      while (await processNext());
    } finally {
      draining = false;
    }
  }

  /* ---------------- Instructor: review, edit, publish (FR 9.5, 9.6) ---------------- */
  const editor = { preHandler: ctx.requirePermission('minutes.edit') };
  const ownMinutes = async (recordingId: string, userId: string) => {
    const [m] = await sql`select * from minutes where recording_id = ${recordingId}`;
    if (!m) throw notFound('minutes');
    if (m.instructorId !== userId) throw forbidden();
    return m;
  };

  app.get<{ Params: { recordingId: string } }>('/recordings/:recordingId', editor, async (req) => {
    const me = ctx.user(req);
    const recordingId = ctx.parse(z.uuid(), req.params.recordingId);
    const [m] = await sql`select * from minutes where recording_id = ${recordingId}`;
    const [t] = await sql`select language, source, length(text) as length, text from transcripts where recording_id = ${recordingId}`;
    const [job] = await sql`select state, attempts, last_error, queued_at, started_at, finished_at from jobs where recording_id = ${recordingId}`;
    // Before minutes exist, ownership comes from the recording itself.
    const owner = m
      ? String(m.instructorId)
      : await call<{ recording: { instructorId: string } }>('lecture', `/internal/recordings/${recordingId}`)
          .then((r) => r.recording.instructorId)
          .catch(() => null);
    if (owner !== me.userId) throw forbidden();
    return { minutes: m ?? null, transcript: t ?? null, job: job ?? null };
  });

  app.put<{ Params: { recordingId: string } }>('/recordings/:recordingId', editor, async (req) => {
    const me = ctx.user(req);
    const m = await ownMinutes(ctx.parse(z.uuid(), req.params.recordingId), me.userId);
    if (m.status === 'published') throw conflict('published', 'Unpublish the minutes before editing them, so students never see a half-edited version.');
    const content = ctx.parse(minutesContent, req.body);
    for (const q of content.quiz) if (q.answerIndex >= q.options.length) throw badRequest('validation_failed', 'Each quiz question needs its correct answer among the options.');
    await sql`insert into minutes_versions (minutes_id, content, saved_by, note) values (${m.id as string}, ${sql.json(m.content as never)}, ${me.userId}, 'before edit')`;
    const [row] = await sql`update minutes set content = ${sql.json(content as never)}, edited_at = now() where id = ${m.id as string} returning *`;
    await audit(req, 'minutes_edited', { minutesId: m.id });
    return { minutes: row };
  });

  app.post<{ Params: { recordingId: string } }>('/recordings/:recordingId/publish', editor, async (req) => {
    const me = ctx.user(req);
    const m = await ownMinutes(ctx.parse(z.uuid(), req.params.recordingId), me.userId);
    const [t] = await sql`select text from transcripts where recording_id = ${m.recordingId as string}`;
    await call('search', '/internal/index', {
      body: {
        minutesId: m.id,
        recordingId: m.recordingId,
        courseId: m.courseId,
        lectureTitle: m.lectureTitle,
        lectureDate: (m.lectureDate as Date).toISOString().slice(0, 10),
        content: m.content,
        transcript: t?.text ?? '',
      },
      timeoutMs: 20000,
    });
    const [row] = await sql`update minutes set status = 'published', published_at = now() where id = ${m.id as string} returning *`;
    await audit(req, 'minutes_published', { minutesId: m.id, courseId: m.courseId });
    return { minutes: row };
  });

  app.post<{ Params: { recordingId: string } }>('/recordings/:recordingId/unpublish', editor, async (req) => {
    const me = ctx.user(req);
    const m = await ownMinutes(ctx.parse(z.uuid(), req.params.recordingId), me.userId);
    await call('search', `/internal/index/${m.id}`, { method: 'DELETE' });
    const [row] = await sql`update minutes set status = 'draft', published_at = null where id = ${m.id as string} returning *`;
    await audit(req, 'minutes_unpublished', { minutesId: m.id });
    return { minutes: row };
  });

  /* Instructor dashboard: minutes waiting for review */
  app.get('/review-queue', editor, async (req) => {
    const me = ctx.user(req);
    return { items: await sql`select id, recording_id, course_id, lecture_title, lecture_date, generator, created_at from minutes where instructor_id = ${me.userId} and status = 'draft' order by created_at desc` };
  });

  /* ---------------- Students and instructors: published minutes (FR 10.1) ---------------- */
  const reader = { preHandler: ctx.requirePermission('minutes.read') };
  const myCourses = async (userId: string, role: string) => {
    const r = await call<{ teaching: string[]; studying: string[] }>('user', `/internal/users/${userId}/courses`);
    return role === 'instructor' ? r.teaching : r.studying;
  };

  app.get('/published', reader, async (req) => {
    const me = ctx.user(req);
    const q = ctx.parse(z.object({ courseId: z.uuid().optional(), from: z.iso.date().optional(), to: z.iso.date().optional() }), req.query);
    const courses = await myCourses(me.userId, me.role);
    if (q.courseId && !courses.includes(q.courseId)) {
      ctx.auditDenied(req, 'minutes.read');
      throw forbidden('You can only read minutes of your own courses.');
    }
    const ids = q.courseId ? [q.courseId] : courses;
    if (!ids.length) return { items: [] };
    return {
      items: await sql`
        select id, recording_id, course_id, lecture_title, lecture_date, published_at, generator,
               left(content->>'summary', 260) as excerpt, jsonb_array_length(content->'quiz') as quiz_count
        from minutes where status = 'published' and course_id in ${sql(ids)}
          and (${q.from ?? null}::date is null or lecture_date >= ${q.from ?? null})
          and (${q.to ?? null}::date is null or lecture_date <= ${q.to ?? null})
        order by lecture_date desc, published_at desc`,
    };
  });

  app.get<{ Params: { id: string } }>('/published/:id', reader, async (req) => {
    const me = ctx.user(req);
    const [m] = await sql`select id, recording_id, course_id, lecture_title, lecture_date, published_at, content, generator from minutes where id = ${ctx.parse(z.uuid(), req.params.id)} and status = 'published'`;
    if (!m) throw notFound('minutes');
    const courses = await myCourses(me.userId, me.role);
    if (!courses.includes(String(m.courseId))) {
      ctx.auditDenied(req, 'minutes.read');
      throw forbidden('You can only read minutes of your own courses.');
    }
    return { minutes: m };
  });

  if (opts.jobs !== false) {
    // Picks up anything queued while the service was down, and recovers jobs stuck by a crash.
    every(sql, 'minutes.recover', 60, async () => {
      await sql`update jobs set state = 'queued' where state = 'running' and started_at < now() - interval '20 minutes' and attempts < 3`;
      await drain();
    }, app.log);
  }
  return Object.assign(ctx, { processNext, drain });
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
