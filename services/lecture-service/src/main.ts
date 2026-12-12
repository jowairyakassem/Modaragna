import path from 'node:path';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { fileURLToPath } from 'node:url';
import multipart from '@fastify/multipart';
import { z } from 'zod';
import { MAX_RECORDING_BYTES, RECORDING_FORMATS, RECORDING_STATUSES } from '@modaragna/contracts';
import { badRequest, createService, forbidden, HttpError, loadConfig, notFound, start } from '@modaragna/service-kit';
import { formatFromName, matches, MIME, sniffFormat, type Format } from './media.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function buildApp() {
  const config = loadConfig(4007, { RECORDINGS_DIR: z.string().default('./data/recordings') });
  const ctx = await createService({
    name: 'lecture',
    schema: 'lecture',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
  });
  const { app, sql, call } = ctx;
  // A relative directory is taken from the repository root, so the service and the seed agree.
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const dir = path.resolve(repoRoot, config.RECORDINGS_DIR);
  await mkdir(dir, { recursive: true });
  await app.register(multipart, { limits: { fileSize: MAX_RECORDING_BYTES, files: 1, fields: 10, fieldSize: 2 * 1024 * 1024 } });

  const teaches = async (userId: string, courseId: string) => {
    const r = await call<{ teaching: string[] }>('user', `/internal/users/${userId}/courses`);
    return r.teaching.includes(courseId);
  };
  const audit = (req: Parameters<typeof ctx.user>[0], action: string, detail: Record<string, unknown>) =>
    call('user', '/internal/audit', { body: { userId: ctx.user(req).userId, action, result: 'success', detail, ip: req.ip } }).catch(() => {});

  const guard = { preHandler: ctx.requirePermission('lecture.manage') };

  /* FR 8.5: list own recordings by course and date */
  app.get('/recordings', guard, async (req) => {
    const me = ctx.user(req);
    const q = ctx.parse(
      z.object({ courseId: z.uuid().optional(), from: z.iso.date().optional(), to: z.iso.date().optional(), status: z.enum(RECORDING_STATUSES).optional() }),
      req.query,
    );
    return {
      items: await sql`
        select id, course_id, title, lecture_date, original_name, format, size_bytes, status, failure_reason, created_at, status_changed_at,
               provided_transcript is not null as has_transcript
        from recordings
        where instructor_id = ${me.userId}
          and (${q.courseId ?? null}::uuid is null or course_id = ${q.courseId ?? null})
          and (${q.from ?? null}::date is null or lecture_date >= ${q.from ?? null})
          and (${q.to ?? null}::date is null or lecture_date <= ${q.to ?? null})
          and (${q.status ?? null}::text is null or status = ${q.status ?? null})
        order by lecture_date desc, created_at desc`,
    };
  });

  /* FR 8.1, 8.2: upload to one of my courses; refuse > 2 GB or other formats with the reason */
  app.post('/recordings', guard, async (req, reply) => {
    const me = ctx.user(req);
    const fields: Record<string, string> = {};
    let saved: { key: string; size: number; format: Format; name: string } | null = null;
    try {
      for await (const part of req.parts()) {
        if (part.type === 'field') {
          fields[part.fieldname] = String(part.value);
          continue;
        }
        // The file must come after the course field so ownership is checked before anything is written.
        const courseId = ctx.parse(z.uuid(), fields.courseId);
        if (!(await teaches(me.userId, courseId))) {
          part.file.resume();
          ctx.auditDenied(req, 'lecture.upload');
          throw forbidden('You can only upload recordings to courses you teach.');
        }
        const format = formatFromName(part.filename);
        if (!format) {
          part.file.resume();
          throw new HttpError(415, 'unsupported_format', `“${part.filename}” is not a supported format. Use MP3, MP4, WAV or M4A, up to 2 GB.`, {
            allowed: RECORDING_FORMATS,
            maxBytes: MAX_RECORDING_BYTES,
          });
        }
        const key = `${crypto.randomUUID()}.${format}`;
        const target = path.join(dir, key);
        let head = Buffer.alloc(0);
        let size = 0;
        const inspect = new Transform({
          transform(chunk: Buffer, _enc, cb) {
            if (head.length < 16) head = Buffer.concat([head, chunk.subarray(0, 16 - head.length)]);
            size += chunk.length;
            cb(null, chunk);
          },
        });
        await pipeline(part.file, inspect, createWriteStream(target));
        if (part.file.truncated) {
          await rm(target, { force: true });
          throw new HttpError(413, 'file_too_large', 'The file is larger than 2 GB. Split the recording or compress it, then upload again.', { maxBytes: MAX_RECORDING_BYTES });
        }
        if (!matches(format, sniffFormat(head))) {
          await rm(target, { force: true });
          throw new HttpError(415, 'unsupported_format', `“${part.filename}” does not contain ${format.toUpperCase()} audio or video. Use MP3, MP4, WAV or M4A.`, {
            allowed: RECORDING_FORMATS,
          });
        }
        saved = { key, size, format, name: part.filename.slice(0, 200) };
      }
    } catch (err) {
      if (saved) await rm(path.join(dir, saved.key), { force: true });
      if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE')
        throw new HttpError(413, 'file_too_large', 'The file is larger than 2 GB. Split the recording or compress it, then upload again.', { maxBytes: MAX_RECORDING_BYTES });
      throw err;
    }
    if (!saved) throw badRequest('file_missing', 'Choose a recording to upload.');
    const meta = ctx.parse(
      z.object({
        courseId: z.uuid(),
        title: z.string().trim().min(2).max(160),
        lectureDate: z.iso.date(),
        transcript: z.string().trim().max(1_000_000).optional(),
      }),
      fields,
    );
    const [row] = await sql`
      insert into recordings (course_id, instructor_id, title, lecture_date, original_name, format, size_bytes, storage_key, provided_transcript)
      values (${meta.courseId}, ${me.userId}, ${meta.title}, ${meta.lectureDate}, ${saved.name}, ${saved.format}, ${saved.size}, ${saved.key}, ${meta.transcript || null})
      returning id, course_id, title, lecture_date, format, size_bytes, status, created_at`;
    // Transcription Trigger: hand the recording to the Minutes service.
    await call('minutes', '/internal/jobs', { body: { recordingId: row!.id } }).catch((err) => req.log.error({ err }, 'could not queue minutes job'));
    await audit(req, 'recording_uploaded', { id: row!.id, courseId: meta.courseId, size: saved.size });
    return reply.status(201).send({ recording: row });
  });

  const own = async (id: string, userId: string) => {
    const [r] = await sql`select * from recordings where id = ${id}`;
    if (!r) throw notFound('recording');
    if (r.instructorId !== userId) throw forbidden();
    return r;
  };

  app.get<{ Params: { id: string } }>('/recordings/:id', guard, async (req) => {
    const r = await own(ctx.parse(z.uuid(), req.params.id), ctx.user(req).userId);
    delete r.storageKey;
    return { recording: { ...r, hasTranscript: !!r.providedTranscript, providedTranscript: undefined } };
  });

  app.get<{ Params: { id: string } }>('/recordings/:id/media', guard, async (req, reply) => {
    const r = await own(ctx.parse(z.uuid(), req.params.id), ctx.user(req).userId);
    const file = path.join(dir, String(r.storageKey));
    const { size } = await stat(file);
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    reply.header('accept-ranges', 'bytes').type(MIME[r.format as Format]);
    if (range) {
      const startB = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), size - 1) : Math.min(startB + 4 * 1024 * 1024, size - 1);
      if (startB >= size) return reply.status(416).header('content-range', `bytes */${size}`).send();
      reply.status(206).header('content-range', `bytes ${startB}-${end}/${size}`).header('content-length', end - startB + 1);
      return reply.send(createReadStream(file, { start: startB, end }));
    }
    reply.header('content-length', size);
    return reply.send(createReadStream(file));
  });

  /* FR 8.4: delete my recording with its transcript and minutes */
  app.delete<{ Params: { id: string } }>('/recordings/:id', guard, async (req) => {
    const me = ctx.user(req);
    const r = await own(ctx.parse(z.uuid(), req.params.id), me.userId);
    await call('minutes', `/internal/recordings/${r.id}`, { method: 'DELETE' });
    await sql`delete from recordings where id = ${r.id as string}`;
    await rm(path.join(dir, String(r.storageKey)), { force: true });
    await audit(req, 'recording_deleted', { id: r.id, courseId: r.courseId });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/recordings/:id/retry', guard, async (req) => {
    const r = await own(ctx.parse(z.uuid(), req.params.id), ctx.user(req).userId);
    if (r.status !== 'failed') throw badRequest('not_failed', 'Only failed recordings can be processed again.');
    await sql`update recordings set status = 'uploaded', failure_reason = null, status_changed_at = now() where id = ${r.id as string}`;
    await call('minutes', '/internal/jobs', { body: { recordingId: r.id } });
    return { ok: true };
  });

  /* ILecture for the Minutes service */
  const svc = { preHandler: ctx.requireService };
  app.get<{ Params: { id: string } }>('/internal/recordings/:id', svc, async (req) => {
    const [r] = await sql`select * from recordings where id = ${ctx.parse(z.uuid(), req.params.id)}`;
    if (!r) throw notFound('recording');
    return { recording: { ...r, filePath: path.join(dir, String(r.storageKey)) } };
  });
  app.get<{ Params: { id: string } }>('/internal/recordings/:id/file', svc, async (req, reply) => {
    const [r] = await sql`select storage_key, format from recordings where id = ${ctx.parse(z.uuid(), req.params.id)}`;
    if (!r) throw notFound('recording');
    return reply.type(MIME[r.format as Format]).send(createReadStream(path.join(dir, String(r.storageKey))));
  });
  app.patch<{ Params: { id: string } }>('/internal/recordings/:id/status', svc, async (req) => {
    const b = ctx.parse(z.object({ status: z.enum(RECORDING_STATUSES), reason: z.string().max(300).nullable().optional() }), req.body);
    await sql`update recordings set status = ${b.status}, failure_reason = ${b.reason ?? null}, status_changed_at = now() where id = ${ctx.parse(z.uuid(), req.params.id)}`;
    return { ok: true };
  });

  return ctx;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
