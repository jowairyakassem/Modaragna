/**
 * Demo data loader. Everything it writes is demo data: invented people, a fictional
 * campus, simulated camera history and sample lectures. Run with --reset to start over.
 *
 *   pnpm seed            # load into an empty database
 *   pnpm seed --reset    # wipe every service's tables first
 *   pnpm seed --first-admin it.office@university.edu "Full Name"
 *                        # real deployments: create only one IT administrator, no demo data
 */
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { createDb, migrate, type Sql } from '@modaragna/service-kit';
import { expectedPeople } from '../../../services/externals-sim/src/curves.ts';
import { signatureFor } from '../../../services/externals-sim/src/signatures.ts';
import { predictNextHour, type Point } from '../../../services/prediction-service/src/model.ts';
import { generateBuiltin } from '../../../services/minutes-service/src/builtin.ts';
import { sampleTranscriptFor } from '../../../services/minutes-service/src/samples.ts';
import { normalizedTerms } from '../../../services/search-service/src/retrieval.ts';
import { sentences } from '../../../services/search-service/src/text.ts';
import { instant, local } from '../../../services/attendance-service/src/clock.ts';
import { seedSmartCampus } from './smart-campus.ts';
import { seedDemoHistory } from './demo-history.ts';
import { BUILDINGS, COURSES, OFFLINE_AREA, PASSWORD, SESSIONS, SPACES, STAFF, STUDENTS } from './data.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SCHEMAS: Record<string, string> = {
  users: 'user-service', campus: 'campus-service', occupancy: 'occupancy-service', twin: 'twin-service', prediction: 'prediction-service',
  energy: 'energy-service', lecture: 'lecture-service', minutes: 'minutes-service', search: 'search-service', notification: 'notification-service',
  report: 'report-service', timetable: 'timetable-service', attendance: 'attendance-service', externals: 'externals-sim',
  allocation: 'allocation-service', access: 'access-service',
};
const template = process.env.DATABASE_URL_TEMPLATE;
if (!template) throw new Error('DATABASE_URL_TEMPLATE is not set. Run node scripts/setup-env.mjs first.');
const db: Record<string, Sql> = {};
for (const s of Object.keys(SCHEMAS)) db[s] = createDb(template.replaceAll('{schema}', s), s, 4);
const log = (m: string) => console.log(`  ${m}`);

let rnd = 42;
const random = () => ((rnd = (rnd * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T>(a: readonly T[]) => a[Math.floor(random() * a.length)]!;

/**
 * Creates one IT administrator with no password. They set it themselves with
 * "Forgot password" on the sign-in page, so no password ever passes through a terminal.
 */
async function createFirstAdmin(email = '', fullName = '') {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || fullName.trim().length < 2) {
    console.error('Usage: pnpm seed --first-admin <email> "<full name>"');
    process.exitCode = 1;
    return;
  }
  const [taken] = await db.users!`select 1 from users where lower(email) = ${normalized}`;
  if (taken) {
    console.error(`${normalized} already has an account.`);
    process.exitCode = 1;
    return;
  }
  await db.users!`insert into users (email, full_name, role) values (${normalized}, ${fullName.trim()}, 'it_administrator')`;
  console.log(`Created IT administrator ${normalized}.`);
  console.log(`Open ${process.env.PUBLIC_APP_URL ?? 'the sign-in page'}, choose "Forgot password" and follow the emailed link.`);
}

async function main() {
  console.log('Modaragna demo seed');
  for (const [schema, dir] of Object.entries(SCHEMAS)) await migrate(db[schema]!, schema, path.join(root, 'services', dir, 'migrations'), () => {});
  const firstAdmin = process.argv.indexOf('--first-admin');
  if (firstAdmin !== -1) return createFirstAdmin(process.argv[firstAdmin + 1], process.argv[firstAdmin + 2]);
  if (process.argv.includes('--reset')) await reset();
  const [existing] = await db.users!`select count(*)::int as n from users`;
  const pw = await hash(PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  if (existing!.n > 0) {
    // An older demo database: add only the smart campus data, keeping everything already there.
    await seedSmartCampus(db, pw, log);
    await seedDemoHistory(db, log);
    console.log('The database already has users. Run with --reset to replace everything with fresh demo data.');
    return;
  }

  /* ---------- users and SIS ---------- */
  const ids: Record<string, string> = {};
  for (const u of [...STAFF, ...STUDENTS]) {
    const [r] = await db.users!`
      insert into users (email, full_name, full_name_ar, role, student_number)
      values (${u.email}, ${u.fullName}, ${u.fullNameAr}, ${u.role}, ${'studentNumber' in u ? u.studentNumber : null}) returning id`;
    ids[u.key] = String(r!.id);
    await db.users!`insert into credentials (user_id, password_hash) values (${r!.id as string}, ${pw})`;
  }
  log(`${STAFF.length + STUDENTS.length} users (password for all: ${PASSWORD})`);

  for (const s of STUDENTS) await db.externals!`insert into portal_students (student_number, full_name, signature) values (${s.studentNumber}, ${s.fullName}, ${signatureFor(s.studentNumber)})`;
  const courseIds: Record<string, string> = {};
  const enrolled: Record<string, string[]> = {};
  for (const c of COURSES) {
    await db.externals!`insert into sis_courses (sis_id, code, title, title_ar, term) values (${c.sisId}, ${c.code}, ${c.title}, ${c.titleAr}, 'Fall 2026')`;
    const studs = STUDENTS.slice(c.students[0], c.students[1]);
    for (const s of studs) await db.externals!`insert into sis_enrollments (sis_id, student_number) values (${c.sisId}, ${s.studentNumber})`;
    // Mirror of the SIS, as the User service's sync would produce.
    const [row] = await db.users!`insert into courses (sis_id, code, title, title_ar, term) values (${c.sisId}, ${c.code}, ${c.title}, ${c.titleAr}, 'Fall 2026') returning id`;
    courseIds[c.code] = String(row!.id);
    enrolled[c.code] = studs.map((s) => ids[s.key]!);
    for (const s of studs) await db.users!`insert into enrollments (course_id, student_id) values (${row!.id as string}, ${ids[s.key]!})`;
    await db.users!`insert into course_instructors (course_id, instructor_id, assigned_by) values (${row!.id as string}, ${ids[c.instructor]!}, ${ids.it!})`;
  }
  await db.users!`insert into sis_sync_runs (finished_at, courses, enrollments, unmatched_students) values (now(), ${COURSES.length}, ${Object.values(enrolled).flat().length}, 0)`;
  log(`${COURSES.length} courses from the simulated SIS`);

  /* ---------- campus ---------- */
  const buildingIds: Record<string, string> = {};
  for (const b of BUILDINGS) {
    const [r] = await db.campus!`
      insert into buildings (code, name, name_ar, latitude, longitude, plan_x, plan_y, plan_w, plan_h)
      values (${b.code}, ${b.name}, ${b.nameAr}, ${b.latitude}, ${b.longitude}, ${b.planX}, ${b.planY}, ${b.planW}, ${b.planH}) returning id`;
    buildingIds[b.code] = String(r!.id);
  }
  const spaceIds: Record<string, string> = {};
  const cameras: { id: string; spaceName: string; purpose: string; capacity: number; areaType: string | null; historyDays: number }[] = [];
  for (const s of SPACES) {
    const [r] = await db.campus!`
      insert into spaces (building_id, name, name_ar, kind, area_type, floor, capacity)
      values (${buildingIds[s.b]!}, ${s.name}, ${s.nameAr}, ${s.kind}, ${s.areaType ?? null}, ${s.floor}, ${s.capacity}) returning id`;
    spaceIds[s.name] = String(r!.id);
    if (s.camera) {
      const id = randomUUID();
      await db.campus!`insert into cameras (id, space_id, label, purpose) values (${id}, ${r!.id as string}, ${`${s.b}-${s.camera === 'occupancy' ? 'OCC' : 'ATT'}-${String(cameras.length + 1).padStart(2, '0')}`}, ${s.camera})`;
      await db.externals!`insert into camera_sim (camera_id, online, capacity, area_type, purpose) values (${id}, ${s.name !== OFFLINE_AREA}, ${s.capacity}, ${s.areaType ?? null}, ${s.camera})`;
      cameras.push({ id, spaceName: s.name, purpose: s.camera, capacity: s.capacity, areaType: s.areaType ?? null, historyDays: s.historyDays ?? 35 });
    }
  }
  log(`${BUILDINGS.length} buildings, ${SPACES.length} spaces, ${cameras.length} simulated cameras`);

  /* ---------- occupancy history (simulated cameras) ---------- */
  const now = new Date();
  const nowMin = Math.floor(now.getTime() / 60000) * 60000;
  const slots = new Map<string, Point[]>(); // 15-minute means per area, for the prediction backfill
  let total = 0;
  for (const cam of cameras.filter((c) => c.purpose === 'occupancy')) {
    const areaId = spaceIds[cam.spaceName]!;
    const rows: { area_id: string; counted_at: Date; people: number }[] = [];
    const start = nowMin - cam.historyDays * 86_400_000;
    const offlineFrom = cam.spaceName === OFFLINE_AREA ? nowMin - 25 * 60_000 : Infinity;
    const slotSum = new Map<number, { s: number; n: number }>();
    for (let t = start; t <= nowMin; t += t < nowMin - 2 * 86_400_000 ? 5 * 60_000 : 60_000) {
      if (t >= offlineFrom) break;
      const people = expectedPeople(cam.id, cam.capacity, cam.areaType, new Date(t));
      rows.push({ area_id: areaId, counted_at: new Date(t), people });
      const slot = Math.floor(t / 900_000) * 900_000;
      const v = slotSum.get(slot) ?? { s: 0, n: 0 };
      v.s += people;
      v.n++;
      slotSum.set(slot, v);
    }
    for (let i = 0; i < rows.length; i += 4000) await db.occupancy!`insert into counts ${db.occupancy!(rows.slice(i, i + 4000))}`;
    total += rows.length;
    slots.set(areaId, [...slotSum.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ t: new Date(t), avg: v.s / v.n })));
    if (cam.spaceName === OFFLINE_AREA)
      await db.occupancy!`insert into camera_health (camera_id, area_id, purpose, online, last_seen_at, offline_since, last_error)
        values (${cam.id}, ${areaId}, 'occupancy', false, ${new Date(offlineFrom)}, ${new Date(offlineFrom)}, 'camera_offline: The camera is not sending frames.')`;
  }
  log(`${total.toLocaleString()} occupancy counts (area, time and count only)`);

  /* ---------- prediction backfill: the real model, replayed over the last 48 hours ---------- */
  let preds = 0;
  const areaMeta = SPACES.filter((s) => s.kind === 'shared_area').map((s) => ({ id: spaceIds[s.name]!, b: s.b, capacity: s.capacity, historyDays: s.historyDays ?? 35 }));
  const stepStart = Math.floor((nowMin - 48 * 3_600_000) / 900_000) * 900_000;
  for (let t = stepStart; t <= nowMin - 3_600_000; t += 900_000) {
    const perB = new Map<string, { p: number; a: number; cap: number; minDays: number }>();
    for (const a of areaMeta) {
      const series = slots.get(a.id) ?? [];
      const hist = series.filter((p) => p.t.getTime() < t && p.t.getTime() > t - 29 * 86_400_000);
      if (!hist.length) continue;
      const current = series.find((p) => p.t.getTime() === t)?.avg ?? null;
      const p = predictNextHour(hist, current, new Date(t));
      const win = series.filter((x) => x.t.getTime() >= t && x.t.getTime() < t + 3_600_000);
      if (p === null || !win.length) continue;
      const actual = win.reduce((s, x) => s + x.avg, 0) / win.length;
      const days = a.historyDays - (nowMin - t) / 86_400_000;
      await db.prediction!`insert into predictions (target_kind, target_id, made_at, window_start, window_end, predicted, capacity, history_days, low_confidence, actual)
        values ('area', ${a.id}, ${new Date(t)}, ${new Date(t)}, ${new Date(t + 3_600_000)}, ${p}, ${a.capacity}, ${days}, ${days < 14}, ${actual})`;
      const b = perB.get(a.b) ?? { p: 0, a: 0, cap: 0, minDays: Infinity };
      b.p += p;
      b.a += actual;
      b.cap += a.capacity;
      b.minDays = Math.min(b.minDays, days);
      perB.set(a.b, b);
      preds++;
    }
    for (const [code, b] of perB)
      await db.prediction!`insert into predictions (target_kind, target_id, made_at, window_start, window_end, predicted, capacity, history_days, low_confidence, actual)
        values ('building', ${buildingIds[code]!}, ${new Date(t)}, ${new Date(t)}, ${new Date(t + 3_600_000)}, ${b.p}, ${b.cap}, ${b.minDays}, ${b.minDays < 14}, ${b.a})`;
  }
  log(`${preds} past predictions checked against what happened`);

  /* ---------- energy meter readings (demo uploads) ---------- */
  const slotIndex = new Map([...slots.entries()].map(([k, v]) => [k, new Map(v.map((p) => [p.t.getTime(), p.avg]))]));
  for (const b of BUILDINGS) {
    const areas = areaMeta.filter((a) => a.b === b.code);
    const base = { ENG: 2400, LIB: 1900, SCI: 2800, STU: 2100, ADM: 700 }[b.code]!;
    const [up] = await db.energy!`insert into uploads (building_id, filename, accepted, rejected, uploaded_by) values (${buildingIds[b.code]!}, ${`${b.code.toLowerCase()}-meter-readings.csv`}, 45, 0, ${ids.facility!}) returning id`;
    for (let d = 45; d >= 1; d--) {
      const day = new Date(nowMin - d * 86_400_000);
      const date = local(day).date;
      let occ = 0;
      for (let h = 8; h < 21; h++) {
        const at = Math.floor(instant(date, h * 60).getTime() / 900_000) * 900_000;
        for (const a of areas) occ += slotIndex.get(a.id)?.get(at) ?? 0;
      }
      const weekday = local(day).weekday;
      const kwh = base * (weekday === 'fri' ? 0.45 : 1) + occ * 0.9 + (random() - 0.5) * base * 0.08;
      await db.energy!`insert into readings (building_id, reading_date, kwh, upload_id) values (${buildingIds[b.code]!}, ${date}, ${Math.round(kwh * 100) / 100}, ${up!.id as string})`;
    }
  }
  log('45 days of energy readings per building');

  /* ---------- timetable, and attendance history ---------- */
  const sessionIds: { id: string; course: string; room: string; weekday: string; startMin: number; endMin: number }[] = [];
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  for (const s of SESSIONS) {
    const course = COURSES.find((c) => c.code === s.course)!;
    const id = randomUUID();
    const row = { id, courseId: courseIds[s.course]!, instructorId: ids[course.instructor]!, roomId: spaceIds[s.room]!, weekday: s.weekday, startMin: toMin(s.start), endMin: toMin(s.end) };
    await db.timetable!`insert into sessions (id, course_id, instructor_id, room_id, weekday, start_min, end_min) values (${id}, ${row.courseId}, ${row.instructorId}, ${row.roomId}, ${row.weekday}, ${row.startMin}, ${row.endMin})`;
    await db.attendance!`insert into sessions (id, course_id, instructor_id, room_id, weekday, start_min, end_min) values (${id}, ${row.courseId}, ${row.instructorId}, ${row.roomId}, ${row.weekday}, ${row.startMin}, ${row.endMin})`;
    sessionIds.push({ id, course: s.course, room: s.room, weekday: s.weekday, startMin: row.startMin, endMin: row.endMin });
  }
  let occCount = 0;
  let recCount = 0;
  for (let d = 42; d >= 1; d--) {
    const l = local(new Date(nowMin - d * 86_400_000));
    for (const s of sessionIds.filter((x) => x.weekday === l.weekday)) {
      const room = SPACES.find((x) => x.name === s.room)!;
      const method = room.camera === 'attendance' ? 'face_recognition' : 'qr_code';
      const [o] = await db.attendance!`
        insert into occurrences (session_id, course_id, room_id, held_on, starts_at, ends_at, method, qr_secret, closed_at)
        values (${s.id}, ${courseIds[s.course]!}, ${spaceIds[s.room]!}, ${l.date}, ${instant(l.date, s.startMin)}, ${instant(l.date, s.endMin)}, ${method}, ${randomBytes(18).toString('base64url')}, ${instant(l.date, s.endMin)})
        returning id`;
      const rate = 0.68 + random() * 0.25;
      const present = enrolled[s.course]!.filter(() => random() < rate);
      for (const sid of present)
        await db.attendance!`insert into records (occurrence_id, session_id, course_id, student_id, recorded_at, method)
          values (${o!.id as string}, ${s.id}, ${courseIds[s.course]!}, ${sid}, ${new Date(instant(l.date, s.startMin).getTime() + random() * 900_000)}, ${method})`;
      if (method === 'face_recognition') await db.attendance!`update occurrences set peak_detected = ${Math.max(0, present.length - Math.floor(random() * 3))} where id = ${o!.id as string}`;
      occCount++;
      recCount += present.length;
    }
  }
  await seedSmartCampus(db, pw, log);
  log(`${SESSIONS.length} weekly sessions, ${occCount} past classes, ${recCount} attendance records`);

  /* ---------- lectures: one sample lecture per course, minutes by the built-in generator ---------- */
  const recDir = path.resolve(root, process.env.RECORDINGS_DIR ?? './data/recordings');
  await mkdir(recDir, { recursive: true });
  for (const [i, c] of COURSES.entries()) {
    const id = randomUUID();
    const key = `${id}.wav`;
    await writeFile(path.join(recDir, key), silentWav(2));
    const date = local(new Date(nowMin - (3 + i * 2) * 86_400_000)).date;
    const transcript = sampleTranscriptFor(c.code);
    await db.lecture!`
      insert into recordings (id, course_id, instructor_id, title, lecture_date, original_name, format, size_bytes, storage_key, status)
      values (${id}, ${courseIds[c.code]!}, ${ids[c.instructor]!}, ${c.lecture}, ${date}, ${`${c.code.toLowerCase()}-demo-recording.wav`}, 'wav', ${silentWav(2).length}, ${key}, 'ready')`;
    await db.minutes!`insert into transcripts (recording_id, text, language, source) values (${id}, ${transcript}, 'mixed', 'simulated')`;
    await db.minutes!`insert into jobs (recording_id, state, attempts, finished_at) values (${id}, 'done', 1, now())`;
    const content = generateBuiltin(transcript);
    const publish = c.code !== 'MTH201'; // one stays a draft, waiting for the instructor's review
    const [m] = await db.minutes!`
      insert into minutes (recording_id, course_id, instructor_id, lecture_title, lecture_date, content, generator, status, published_at)
      values (${id}, ${courseIds[c.code]!}, ${ids[c.instructor]!}, ${c.lecture}, ${date}, ${db.minutes!.json(content as never)}, 'builtin', ${publish ? 'published' : 'draft'}, ${publish ? new Date() : null})
      returning id`;
    if (publish) await index(String(m!.id), id, courseIds[c.code]!, c.lecture, date, content, transcript);
  }
  await seedDemoHistory(db, log);
  log(`${COURSES.length} sample lectures with minutes (3 published, 1 waiting for review)`);

  console.log(`\nDone. Sign in at ${process.env.PUBLIC_APP_URL ?? 'http://localhost:3000'} with, for example:`);
  for (const u of STAFF.slice(0, 4)) console.log(`  ${u.role.padEnd(17)} ${u.email}`);
  console.log(`  ${'student'.padEnd(17)} ${STUDENTS[0]!.email}`);
  console.log(`  password          ${PASSWORD}`);
}

async function index(minutesId: string, recordingId: string, courseId: string, title: string, date: string, content: ReturnType<typeof generateBuiltin>, transcript: string) {
  const chunks: { section: string; text: string }[] = [];
  const split = (text: string, section: string) => {
    const s = sentences(text);
    for (let i = 0; i < s.length; i += 2) chunks.push({ section, text: s.slice(i, i + 3).join(' ') });
  };
  split(content.summary, 'summary');
  for (const k of content.keyConcepts) chunks.push({ section: 'concept', text: k });
  for (const a of content.actionItems) chunks.push({ section: 'action', text: a });
  split(transcript, 'transcript');
  let pos = 0;
  for (const c of chunks) {
    const terms = normalizedTerms(c.text);
    if (!terms) continue;
    await db.search!`insert into passages (minutes_id, recording_id, course_id, lecture_title, lecture_date, section, position, text, terms)
      values (${minutesId}, ${recordingId}, ${courseId}, ${title}, ${date}, ${c.section}, ${pos++}, ${c.text}, ${terms})`;
  }
}

function silentWav(seconds: number): Buffer {
  const rate = 8000;
  const data = Buffer.alloc(rate * seconds);
  data.fill(128);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate, 28);
  h.writeUInt16LE(1, 32);
  h.writeUInt16LE(8, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

async function reset() {
  for (const schema of Object.keys(SCHEMAS)) {
    const tables = await db[schema]!`select tablename from pg_tables where schemaname = ${schema} and tablename <> 'schema_migrations'`;
    if (tables.length) await db[schema]!.unsafe(`truncate ${tables.map((t) => `"${schema}"."${t.tablename}"`).join(', ')} restart identity cascade`);
  }
  // The energy thresholds row is part of the schema, not demo data.
  await db.energy!`insert into thresholds default values on conflict do nothing`;
  log('all service tables emptied');
}

try {
  await main();
} finally {
  await Promise.all(Object.values(db).map((d) => d.end({ timeout: 5 })));
}
void pick;
