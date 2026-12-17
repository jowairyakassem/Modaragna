import type { ServiceContext } from '@modaragna/service-kit';

type SisCourse = { sisId: string; code: string; title: string; titleAr?: string; term: string; studentNumbers: string[] };

/**
 * FR 2.5: read course enrollment from the SIS without modifying it. The SIS is only
 * ever read (GET); local tables mirror it and are replaced on each sync.
 */
export async function syncFromSis(ctx: ServiceContext) {
  const { sql, call } = ctx;
  const [run] = await sql`insert into sis_sync_runs default values returning id`;
  try {
    const { courses } = await call<{ courses: SisCourse[] }>('externals', '/internal/sis/enrollments', { timeoutMs: 15000 });
    let enrollments = 0;
    const unmatched = new Set<string>();
    await sql.begin(async (tx) => {
      for (const c of courses) {
        const [row] = await tx`
          insert into courses (sis_id, code, title, title_ar, term, synced_at)
          values (${c.sisId}, ${c.code}, ${c.title}, ${c.titleAr ?? null}, ${c.term}, now())
          on conflict (sis_id) do update set code = excluded.code, title = excluded.title, title_ar = excluded.title_ar, term = excluded.term, synced_at = now()
          returning id`;
        const students = c.studentNumbers.length
          ? await tx`select id, student_number from users where student_number in ${tx(c.studentNumbers)} and role = 'student'`
          : [];
        const found = new Set(students.map((s) => s.studentNumber as string));
        for (const n of c.studentNumbers) if (!found.has(n)) unmatched.add(n);
        await tx`delete from enrollments where course_id = ${row!.id as string} and student_id not in ${tx(students.length ? students.map((s) => s.id as string) : ['00000000-0000-0000-0000-000000000000'])}`;
        for (const s of students) {
          await tx`insert into enrollments (course_id, student_id) values (${row!.id as string}, ${s.id as string}) on conflict (course_id, student_id) do update set synced_at = now()`;
          enrollments++;
        }
      }
    });
    const result = { courses: courses.length, enrollments, unmatchedStudents: unmatched.size };
    await sql`update sis_sync_runs set finished_at = now(), courses = ${result.courses}, enrollments = ${enrollments}, unmatched_students = ${unmatched.size} where id = ${run!.id as number}`;
    return result;
  } catch (err) {
    await sql`update sis_sync_runs set finished_at = now(), error = ${(err as Error).message} where id = ${run!.id as number}`;
    throw err;
  }
}
