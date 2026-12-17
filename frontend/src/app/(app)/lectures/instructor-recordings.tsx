import Link from 'next/link';
import { Mic } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { serverFetch } from '@/lib/api-server';
import { pick } from '@/lib/pick';
import type { Course } from '@/lib/types';
import { Empty, PageHeader, Panel, ui } from '@/components/ui';
import { RecordingStatusTag } from '@/components/lectures/status';
import { UploadButton } from '@/components/lectures/upload';
import { AutoRefresh } from '@/components/auto-refresh';
import s from '../pages.module.css';

type Recording = {
  id: string;
  courseId: string;
  title: string;
  lectureDate: string;
  originalName: string;
  format: string;
  sizeBytes: string;
  status: 'uploaded' | 'processing' | 'ready' | 'failed';
  failureReason: string | null;
  createdAt: string;
};

export async function InstructorRecordings() {
  const { m, f, locale } = await getI18n();
  const [recs, queue, courses] = await Promise.all([
    serverFetch<{ items: Recording[] }>('lecture', '/recordings'),
    serverFetch<{ items: { id: string; recordingId: string; lectureTitle: string; createdAt: string }[] }>('minutes', '/review-queue'),
    serverFetch<{ items: Course[] }>('user', '/courses'),
  ]);
  const byId = new Map(courses.items.map((c) => [c.id, c]));
  const busy = recs.items.some((r) => r.status === 'uploaded' || r.status === 'processing');
  return (
    <>
      <PageHeader
        title={m.recordings.title}
        lead={m.recordings.lead}
        actions={<UploadButton courses={courses.items.map((c) => ({ id: c.id, label: `${c.code} · ${pick(locale, c.title, c.titleAr)}` }))} />}
      />
      {busy ? <AutoRefresh seconds={10} /> : null}
      <div className={s.stack}>
        {queue.items.length ? (
          <Panel title={m.recordings.reviewQueue} flush>
            <ul className={s.list}>
              {queue.items.map((q) => (
                <li key={q.id}>
                  <Link href={`/lectures/recordings/${q.recordingId}`} className={s.itemLink}>
                    <div className={s.itemTitle}>{q.lectureTitle}</div>
                    <div className={s.itemMeta}>{f.dateTime(q.createdAt)}</div>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <Panel title={m.recordings.all} flush>
          {recs.items.length === 0 ? (
            <Empty icon={<Mic size={28} aria-hidden />} title={m.recordings.empty} />
          ) : (
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th>{m.recordings.lectureTitle}</th>
                    <th>{m.recordings.course}</th>
                    <th>{m.recordings.lectureDate}</th>
                    <th className={ui.num}>{m.recordings.size}</th>
                    <th>{m.common.status}</th>
                  </tr>
                </thead>
                <tbody>
                  {recs.items.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <Link href={`/lectures/recordings/${r.id}`} className={ui.cellMain}>
                          {r.title}
                        </Link>
                        <div className={ui.cellSub} dir="ltr" style={{ textAlign: 'start' }}>
                          {r.originalName}
                        </div>
                      </td>
                      <td>{byId.get(r.courseId)?.code}</td>
                      <td>{f.date(r.lectureDate)}</td>
                      <td className={ui.num}>{f.bytes(Number(r.sizeBytes))}</td>
                      <td>
                        <RecordingStatusTag status={r.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
