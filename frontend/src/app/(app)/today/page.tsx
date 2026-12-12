import type { Metadata } from 'next';
import Link from 'next/link';
import { BookOpen, CalendarX2, CheckCircle2, Clock, QrCode, Video } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { campusNow, toMinutes } from '@/lib/clock';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import type { AttendanceRecord, Course, OpenOccurrence, PublishedMinutesItem, TimetableSession } from '@/lib/types';
import { ButtonLink, Empty, PageHeader, Panel, Tag } from '@/components/ui';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Today' };

export default async function TodayPage() {
  const me = await requireRole('student');
  const { m, f, locale } = await getI18n();
  const [courses, sessions, open, minutes, mine] = await Promise.all([
    serverFetch<{ items: Course[] }>('user', '/courses'),
    serverFetch<{ items: TimetableSession[] }>('timetable', '/sessions'),
    serverFetch<{ items: OpenOccurrence[] }>('attendance', '/now'),
    serverFetch<{ items: PublishedMinutesItem[] }>('minutes', '/published'),
    serverFetch<{ records: AttendanceRecord[]; heldPerCourse: { courseId: string; held: number }[] }>('attendance', '/mine'),
  ]);
  const courseById = new Map(courses.items.map((c) => [c.id, c]));
  const now = campusNow();
  const todays = sessions.items.filter((x) => x.weekday === now.weekday).sort((a, b) => a.startTime.localeCompare(b.startTime));
  const nextId = todays.find((x) => toMinutes(x.endTime) > now.minutes)?.id;
  const firstName = pick(locale, me.fullName, me.fullNameAr).split(' ')[0];

  const presentBy = new Map<string, number>();
  for (const r of mine.records) if (r.status === 'present') presentBy.set(r.courseId, (presentBy.get(r.courseId) ?? 0) + 1);

  return (
    <>
      <PageHeader title={f.weekdayDate(new Date())} lead={firstName} />
      <div className={s.cols}>
        <div className={s.stack}>
          <Panel title={m.today.openNow} flush>
            {open.items.length === 0 ? (
              <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>
                {m.today.openNowEmpty}
              </p>
            ) : (
              <ul className={s.list}>
                {open.items.map((o) => {
                  const c = courseById.get(o.courseId);
                  return (
                    <li key={o.id}>
                      <div className={s.spread}>
                        <div>
                          <div className={s.itemTitle}>{c ? `${c.code} · ${pick(locale, c.title, c.titleAr)}` : o.courseId}</div>
                          <div className={s.itemMeta}>{fill(m.today.endsAt, { time: f.time(o.endsAt) })}</div>
                        </div>
                        {o.status === 'present' ? (
                          <Tag tone="ok" icon={<CheckCircle2 size={14} aria-hidden />}>
                            {m.today.recorded}
                          </Tag>
                        ) : o.method === 'qr_code' ? (
                          <ButtonLink href={`/attendance/scan?o=${o.id}`} variant="primary" size="small">
                            <QrCode size={16} aria-hidden />
                            {m.today.scan}
                          </ButtonLink>
                        ) : (
                          <span className={s.muted} style={{ maxWidth: '32ch' }}>
                            <Video size={14} aria-hidden style={{ verticalAlign: '-2px', marginInlineEnd: 6 }} />
                            {m.today.faceRoom}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title={m.today.classesToday} flush>
            {todays.length === 0 ? (
              <Empty icon={<CalendarX2 size={28} aria-hidden />} title={m.today.noClassesToday} />
            ) : (
              <ul className={s.list}>
                {todays.map((x) => {
                  const start = toMinutes(x.startTime);
                  const end = toMinutes(x.endTime);
                  const state = now.minutes >= end ? 'finished' : now.minutes >= start ? 'inProgress' : 'upcoming';
                  return (
                    <li key={x.id} className={x.id === nextId ? s.now : undefined}>
                      <div className={s.slot}>
                        <div className={s.slotTime}>
                          <strong>{x.startTime}</strong>
                          {x.endTime}
                        </div>
                        <div>
                          <div className={s.itemTitle}>
                            {x.course.code} · {pick(locale, x.course.title, x.course.titleAr)}
                          </div>
                          <div className={s.itemMeta}>
                            {pick(locale, x.room.name, x.room.nameAr)} · {x.room.building} · {pick(locale, x.instructor.fullName, x.instructor.fullNameAr)}
                          </div>
                        </div>
                        <div>
                          {state === 'finished' ? (
                            <span className={s.muted}>{m.today.finished}</span>
                          ) : state === 'inProgress' ? (
                            <Tag tone="info" icon={<Clock size={14} aria-hidden />}>
                              {m.today.inProgress}
                            </Tag>
                          ) : (
                            <span className={s.muted}>{fill(m.today.startsIn, { when: f.relative(Date.now() + (start - now.minutes) * 60_000) })}</span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>

        <div className={s.stack}>
          <Panel title={m.today.newMinutes} actions={<Link href="/lectures" className={s.small}>{m.today.allMinutes}</Link>} flush>
            {minutes.items.length === 0 ? (
              <Empty icon={<BookOpen size={28} aria-hidden />} title={m.today.noMinutes} />
            ) : (
              <ul className={s.list}>
                {minutes.items.slice(0, 4).map((x) => {
                  const c = courseById.get(x.courseId);
                  return (
                    <li key={x.id}>
                      <Link href={`/lectures/minutes/${x.id}`} className={s.itemLink}>
                        <div className={s.itemTitle}>{x.lectureTitle}</div>
                        <div className={s.itemMeta}>
                          {c?.code} · {f.date(x.lectureDate)}
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title={m.today.attendanceTerm}>
            {mine.heldPerCourse.length === 0 ? (
              <p className={s.muted}>{m.today.noAttendance}</p>
            ) : (
              <div className={s.stackSm}>
                {mine.heldPerCourse.map((h) => {
                  const c = courseById.get(h.courseId);
                  const present = presentBy.get(h.courseId) ?? 0;
                  const ratio = h.held ? present / h.held : 0;
                  return (
                    <div key={h.courseId}>
                      <div className={s.spread}>
                        <span className={s.small}>{c ? `${c.code} · ${pick(locale, c.title, c.titleAr)}` : h.courseId}</span>
                        <span className={s.muted}>{fill(m.today.ofHeld, { present, held: h.held })}</span>
                      </div>
                      <div className={s.meter} style={{ marginBlockStart: 6 }}>
                        <div className={s.meterTrack} role="img" aria-label={f.percent(ratio)}>
                          <div className={s.meterFill} style={{ width: `${Math.round(ratio * 100)}%` }} />
                        </div>
                        <span className={s.meterValue}>{f.percent(ratio)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
