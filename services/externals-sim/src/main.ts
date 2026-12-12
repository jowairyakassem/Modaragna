import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createService, HttpError, loadConfig, notFound, start } from '@modaragna/service-kit';
import { expectedPeople } from './curves.js';
import { avatarSvg, observed, randomSignature, seedOf, signatureFor } from './signatures.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function buildApp() {
  const config = loadConfig(4100);
  const ctx = await createService({
    name: 'externals',
    schema: 'externals',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
  });
  const { app, sql } = ctx;
  const svc = { preHandler: ctx.requireService };

  /* ---------------- ISIS: getEnrollment (read-only) ---------------- */
  app.get('/internal/sis/enrollments', svc, async () => {
    const courses = await sql`
      select c.sis_id, c.code, c.title, c.title_ar, c.term,
             coalesce(array_agg(e.student_number order by e.student_number) filter (where e.student_number is not null), '{}') as student_numbers
      from sis_courses c left join sis_enrollments e on e.sis_id = c.sis_id
      group by c.sis_id order by c.code`;
    return { simulated: true, courses };
  });

  /* ---------------- IPortal: getStudentPhoto ---------------- */
  app.post('/internal/portal/photos', svc, async (req) => {
    const { studentNumbers } = ctx.parse(z.object({ studentNumbers: z.array(z.string().max(32)).max(2000) }), req.body);
    if (!studentNumbers.length) return { items: [] };
    const rows = await sql`select student_number, signature from portal_students where student_number in ${sql(studentNumbers)}`;
    return { simulated: true, items: rows };
  });

  app.get<{ Params: { number: string } }>('/portal/photos/:number.svg', { preHandler: ctx.authenticate }, async (req, reply) => {
    const [s] = await sql`select student_number, full_name from portal_students where student_number = ${req.params.number}`;
    if (!s) throw notFound('photo');
    return reply.type('image/svg+xml').header('cache-control', 'private, max-age=3600').send(avatarSvg(String(s.fullName), String(s.studentNumber)));
  });

  /* ---------------- ICameraFeed: readFrame ---------------- */
  app.put<{ Params: { id: string } }>('/internal/cameras/:id/profile', svc, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const p = ctx.parse(
      z.object({ capacity: z.number().int().min(1), areaType: z.string().nullable().optional(), purpose: z.enum(['occupancy', 'attendance']) }),
      req.body,
    );
    await sql`
      insert into camera_sim (camera_id, capacity, area_type, purpose) values (${id}, ${p.capacity}, ${p.areaType ?? null}, ${p.purpose})
      on conflict (camera_id) do update set capacity = excluded.capacity, area_type = excluded.area_type, purpose = excluded.purpose`;
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/internal/cameras/:id', svc, async (req) => {
    await sql`delete from camera_sim where camera_id = ${ctx.parse(z.uuid(), req.params.id)}`;
    return { ok: true };
  });

  /**
   * A frame is a list of person detections (what an on-camera detector reports).
   * The frame only exists in this response; nothing about it is stored.
   */
  app.get<{ Params: { id: string }; Querystring: { expected?: string; at?: string } }>('/internal/cameras/:id/frame', svc, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [cam] = await sql`select * from camera_sim where camera_id = ${id}`;
    if (!cam) throw notFound('camera');
    if (!cam.online) throw new HttpError(503, 'camera_offline', 'The camera is not sending frames.');
    const at = req.query.at ? new Date(req.query.at) : new Date();
    const width = 1920;
    const height = 1080;
    if (cam.purpose === 'occupancy') {
      const people = expectedPeople(id, Number(cam.capacity), (cam.areaType as string) ?? null, at);
      const seed = seedOf(`${id}:${Math.floor(at.getTime() / 60000)}`);
      const detections = Array.from({ length: people }, (_, i) => {
        const r = ((seed + i * 7919) % 1000) / 1000;
        return { label: 'person', confidence: 0.55 + r * 0.44, box: [Math.round(r * width * 0.9), Math.round(((i * 37) % 100) / 100 * height * 0.8), 60, 160] };
      });
      // A few low-confidence false positives that a real counter must ignore.
      const noise = Array.from({ length: seed % 3 }, (_, i) => ({ label: 'person', confidence: 0.2 + i * 0.1, box: [10 * i, 10, 40, 80] }));
      return { simulated: true, cameraId: id, capturedAt: at.toISOString(), width, height, detections: [...detections, ...noise] };
    }
    // Attendance camera: faces of the students who are in the room right now.
    const expected = (req.query.expected ?? '').split(',').filter(Boolean).slice(0, 500);
    const rows = expected.length ? await sql`select student_number, signature from portal_students where student_number in ${sql(expected)}` : [];
    const minute = Math.floor(at.getTime() / 60000);
    const faces = rows
      .filter((r) => (seedOf(`${r.studentNumber}:${minute}`) % 100) < 78) // ~78% of the class is visible in a given frame
      .map((r) => ({ label: 'face', confidence: 0.9, embedding: observed(r.signature as number[], 0.12, seedOf(`${r.studentNumber}:${minute}:o`)) }));
    if (minute % 4 === 0) faces.push({ label: 'face', confidence: 0.85, embedding: randomSignature(minute) }); // a visitor not on the roster
    return { simulated: true, cameraId: id, capturedAt: at.toISOString(), width, height, detections: faces };
  });

  /* ---------------- Simulator controls (IT administrator) ---------------- */
  app.get('/sim/cameras', { preHandler: ctx.requirePermission('simulator.control') }, async () => ({
    items: await sql`select camera_id, online, capacity, area_type, purpose, changed_at from camera_sim`,
  }));
  app.post<{ Params: { id: string } }>('/sim/cameras/:id', { preHandler: ctx.requirePermission('simulator.control') }, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const { online } = ctx.parse(z.object({ online: z.boolean() }), req.body);
    const [r] = await sql`update camera_sim set online = ${online}, changed_at = now() where camera_id = ${id} returning camera_id`;
    if (!r) throw notFound('camera');
    return { ok: true };
  });
  app.get('/sim/status', { preHandler: ctx.authenticate }, async () => {
    const [c] = await sql`select (select count(*) from sis_courses)::int as courses, (select count(*) from portal_students)::int as students, (select count(*) from camera_sim)::int as cameras`;
    return {
      simulated: process.env.SIMULATE_EXTERNALS !== 'false',
      systems: { sis: 'simulated', portal: 'simulated', cameras: 'simulated', email: 'mailpit' },
      counts: c,
    };
  });

  return ctx;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
