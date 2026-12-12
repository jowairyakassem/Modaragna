import type { Metadata } from 'next';
import { CheckCircle2, CircleSlash, QrCode } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { pick } from '@/lib/pick';
import type { AttendanceRecord, Course } from '@/lib/types';
import { ButtonLink, Empty, PageHeader, Panel, Tag, ui } from '@/components/ui';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'My attendance' };

type Attempt = { attemptedAt: string; accepted: boolean; reason: string | null; method: string };

export default async function AttendancePage() {
  await requireRole('student');
  const { m, f, locale } = await getI18n();
  const [courses, mine] = await Promise.all([
    serverFetch<{ items: Course[] }>('user', '/courses'),
    serverFetch<{ records: AttendanceRecord[]; heldPerCourse: { courseId: string; held: number }[]; attempts: Attempt[] }>('attendance', '/mine'),
  ]);
  const byId = new Map(courses.items.map((c) => [c.id, c]));
  const present = new Map<string, number>();
  for (const r of mine.records) if (r.status === 'present') present.set(r.courseId, (present.get(r.courseId) ?? 0) + 1);
  const reason = (r: string | null) => (r ? ((m.attendance as Record<string, string>)[`reason_${r}`] ?? r) : '');

  return (
    <>
      <PageHeader
        title={m.attendance.title}
        lead={m.attendance.lead}
        actions={
          <ButtonLink href="/attendance/scan" variant="primary">
            <QrCode size={16} aria-hidden />
            {m.attendance.scanTitle}
          </ButtonLink>
        }
      />
      <div className={s.stack}>
        <Panel title={m.attendance.perCourse} flush>
          {mine.heldPerCourse.length === 0 ? (
            <Empty title={m.today.noAttendance} />
          ) : (
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th>{m.common.course}</th>
                    <th className={ui.num}>{m.attendance.attended}</th>
                    <th className={ui.num}>{m.attendance.held}</th>
                    <th style={{ width: '38%' }}>{m.attendance.rate}</th>
                  </tr>
                </thead>
                <tbody>
                  {mine.heldPerCourse.map((h) => {
                    const c = byId.get(h.courseId);
                    const p = present.get(h.courseId) ?? 0;
                    const ratio = h.held ? p / h.held : 0;
                    return (
                      <tr key={h.courseId}>
                        <td>
                          <div className={ui.cellMain}>{c?.code}</div>
                          <div className={ui.cellSub}>{c ? pick(locale, c.title, c.titleAr) : ''}</div>
                        </td>
                        <td className={ui.num}>{p}</td>
                        <td className={ui.num}>{h.held}</td>
                        <td>
                          <div className={s.meter}>
                            <div className={s.meterTrack} aria-hidden>
                              <div className={s.meterFill} style={{ width: `${Math.round(ratio * 100)}%` }} />
                            </div>
                            <span className={s.meterValue}>{f.percent(ratio)}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className={s.colsEven}>
          <Panel title={m.attendance.records} flush>
            {mine.records.length === 0 ? (
              <Empty title={m.attendance.noRecords} />
            ) : (
              <div className={ui.tableWrap} style={{ maxHeight: 520, overflowY: 'auto' }} tabIndex={0}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      <th>{m.common.date}</th>
                      <th>{m.common.course}</th>
                      <th>{m.common.status}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mine.records.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div>{f.date(r.startsAt)}</div>
                          <div className={ui.cellSub}>{f.time(r.startsAt)}</div>
                        </td>
                        <td>{byId.get(r.courseId)?.code}</td>
                        <td>
                          {r.status === 'present' ? (
                            <Tag tone="ok" icon={<CheckCircle2 size={14} aria-hidden />}>{m.attendance.present}</Tag>
                          ) : (
                            <Tag icon={<CircleSlash size={14} aria-hidden />}>{m.attendance.absent}</Tag>
                          )}
                          <div className={ui.cellSub} style={{ marginBlockStart: 4 }}>
                            {m.attendance[`method_${r.method}`]}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <Panel title={m.attendance.attempts} flush>
            {mine.attempts.length === 0 ? (
              <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>—</p>
            ) : (
              <ul className={s.list}>
                {mine.attempts.map((a, i) => (
                  <li key={i}>
                    <div className={s.itemTitle} style={{ fontWeight: 400 }}>{a.accepted ? m.attendance.attemptOk : reason(a.reason)}</div>
                    <div className={s.itemMeta}>{f.dateTime(a.attemptedAt)}</div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
