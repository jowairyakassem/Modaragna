import type { Metadata } from 'next';
import Link from 'next/link';
import { CalendarX2, Radio } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { campusNow, toMinutes } from '@/lib/clock';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import type { Course, TimetableSession } from '@/lib/types';
import { Empty, PageHeader, Panel, Tag, ui } from '@/components/ui';
import { OpenButton } from '@/components/attendance/open-button';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Attendance sessions' };

type Occ = { id: string; sessionId: string; heldOn: string; startsAt: string; endsAt: string; method: 'qr_code' | 'face_recognition'; closedAt: string | null; adHoc: boolean; present: number };

export default async function TeachingPage() {
  await requireRole('instructor');
  const { m, f, locale } = await getI18n();
  const [teaching, timetable, courses] = await Promise.all([
    serverFetch<{ occurrences: Occ[] }>('attendance', '/teaching'),
    serverFetch<{ items: TimetableSession[] }>('timetable', '/sessions'),
    serverFetch<{ items: Course[] }>('user', '/courses'),
  ]);
  const sessions = new Map(timetable.items.map((x) => [x.id, x]));
  const enrolled = new Map(courses.items.map((c) => [c.id, c.enrolled]));
  const now = campusNow();
  const todays = timetable.items.filter((x) => x.weekday === now.weekday).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const live = teaching.occurrences.filter((o) => !o.closedAt && new Date(o.endsAt) > new Date());
  const liveBySession = new Map(live.map((o) => [o.sessionId, o]));
  const past = teaching.occurrences.filter((o) => !live.includes(o));

  const title = (x?: TimetableSession) => (x ? `${x.course.code} · ${pick(locale, x.course.title, x.course.titleAr)}` : '');

  return (
    <>
      <PageHeader title={m.teaching.title} lead={m.teaching.lead} />
      <div className={s.stack}>
        <Panel title={`${m.teaching.today} · ${f.weekdayDate(new Date())}`} flush>
          {todays.length === 0 && live.length === 0 ? (
            <Empty icon={<CalendarX2 size={28} aria-hidden />} title={m.today.noClassesToday} />
          ) : (
            <ul className={s.list}>
              {live
                .filter((o) => !todays.some((t) => t.id === o.sessionId))
                .concat([])
                .map((o) => (
                  <li key={o.id}>
                    <div className={s.spread}>
                      <div className={s.itemTitle}>{title(sessions.get(o.sessionId))}</div>
                      <Link href={`/teaching/${o.id}`} className={ui.btn + ' ' + ui.primary + ' ' + ui.small}>
                        {m.teaching.view}
                      </Link>
                    </div>
                  </li>
                ))}
              {todays.map((x) => {
                const o = liveBySession.get(x.id);
                const ended = now.minutes >= toMinutes(x.endTime);
                return (
                  <li key={x.id}>
                    <div className={s.slot}>
                      <div className={s.slotTime}>
                        <strong>{x.startTime}</strong>
                        {x.endTime}
                      </div>
                      <div>
                        <div className={s.itemTitle}>{title(x)}</div>
                        <div className={s.itemMeta}>
                          {x.room.building} {pick(locale, x.room.name, x.room.nameAr)} · {x.room.hasAttendanceCamera ? m.teaching.method_face_recognition : m.teaching.method_qr_code}
                        </div>
                      </div>
                      <div className={s.row}>
                        {o ? (
                          <>
                            <Tag tone="info" icon={<Radio size={14} aria-hidden />}>
                              {fill(m.teaching.present, { present: o.present, enrolled: x.course.enrolled })}
                            </Tag>
                            <Link href={`/teaching/${o.id}`} className={`${ui.btn} ${ui.primary} ${ui.small}`}>
                              {m.teaching.view}
                            </Link>
                          </>
                        ) : ended ? (
                          <span className={s.muted}>{m.today.finished}</span>
                        ) : (
                          <OpenButton sessionId={x.id} />
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <Panel title={m.teaching.past} flush>
          {past.length === 0 ? (
            <Empty title={m.teaching.noPast} />
          ) : (
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th>{m.common.date}</th>
                    <th>{m.common.course}</th>
                    <th>{m.teaching.method}</th>
                    <th className={ui.num}>{m.attendance.present}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {past.map((o) => {
                    const x = sessions.get(o.sessionId);
                    const total = x ? enrolled.get(x.courseId) ?? x.course.enrolled : 0;
                    return (
                      <tr key={o.id}>
                        <td>
                          <div>{f.date(o.startsAt)}</div>
                          <div className={ui.cellSub}>{f.time(o.startsAt)}</div>
                        </td>
                        <td>{title(x)}</td>
                        <td>{m.teaching[`method_${o.method}`]}</td>
                        <td className={ui.num}>
                          {o.present} / {total}
                        </td>
                        <td style={{ textAlign: 'end' }}>
                          <Link href={`/teaching/${o.id}`}>{m.teaching.view}</Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
