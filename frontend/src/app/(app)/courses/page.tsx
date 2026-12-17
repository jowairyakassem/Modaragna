import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { Notice, PageHeader, Panel, Tag, ui } from '@/components/ui';
import { AssignInstructors, SisSync } from '@/components/admin/courses';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Courses' };

type Course = { id: string; code: string; title: string; titleAr: string | null; term: string; enrolled: number; instructors: { id: string; fullName: string }[] };
type Run = { startedAt: string; finishedAt: string | null; courses: number | null; enrollments: number | null; unmatchedStudents: number | null; error: string | null };

export default async function CoursesPage() {
  await requireRole('administrator', 'it_administrator');
  const { m, f, locale } = await getI18n();
  const [courses, sis, instructors, sim] = await Promise.all([
    serverFetch<{ items: Course[] }>('user', '/courses'),
    serverFetch<{ last: Run | null; intervalMinutes: number }>('user', '/sis/status'),
    serverFetch<{ items: { id: string; fullName: string }[] }>('user', '/users?role=instructor&status=active&pageSize=100'),
    serverFetch<{ simulated: boolean }>('externals', '/sim/status').catch(() => ({ simulated: false })),
  ]);
  const last = sis.last;
  return (
    <>
      <PageHeader title={m.courses.title} lead={m.courses.lead} />
      <div className={s.cols}>
        <Panel title={m.nav.courses} flush>
          <div className={ui.tableWrap} tabIndex={0}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>{m.courses.course}</th>
                  <th>{m.courses.term}</th>
                  <th className={ui.num}>{m.courses.enrolled}</th>
                  <th>{m.courses.instructors}</th>
                  <th><span className="visually-hidden">{m.courses.assign}</span></th>
                </tr>
              </thead>
              <tbody>
                {courses.items.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <span className={ui.cellMain}>{c.code}</span>
                      <span className={ui.cellSub}>{pick(locale, c.title, c.titleAr)}</span>
                    </td>
                    <td>{c.term}</td>
                    <td className={ui.num}>{f.number(c.enrolled)}</td>
                    <td>{c.instructors.length ? c.instructors.map((i) => i.fullName).join(locale === 'ar' ? '، ' : ', ') : <span className={s.muted}>{m.courses.none}</span>}</td>
                    <td style={{ textAlign: 'end' }}>
                      <AssignInstructors course={c} current={c.instructors} instructors={instructors.items} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title={m.courses.sis} actions={sim.simulated ? <Tag>{m.courses.simulated}</Tag> : undefined}>
          <div className={s.stackSm}>
            {last?.error ? (
              <Notice tone="bad">{fill(m.courses.sisFailed, { error: last.error })}</Notice>
            ) : null}
            <p>
              <strong>{last ? fill(m.courses.sisLast, { time: f.dateTime(last.finishedAt ?? last.startedAt) }) : m.courses.sisNever}</strong>
            </p>
            {last && !last.error && last.courses !== null ? (
              <p className={s.muted}>{fill(m.courses.sisResult, { courses: f.number(last.courses), enrollments: f.number(last.enrollments ?? 0) })}</p>
            ) : null}
            <p className={s.small}>{fill(m.courses.sisNote, { minutes: f.number(sis.intervalMinutes) })}</p>
            <SisSync />
          </div>
        </Panel>
      </div>
    </>
  );
}
