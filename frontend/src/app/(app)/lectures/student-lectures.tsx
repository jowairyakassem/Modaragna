import Link from 'next/link';
import { BookOpen, MessageSquareText } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { serverFetch } from '@/lib/api-server';
import { fill, clip } from '@/lib/format';
import { pick } from '@/lib/pick';
import type { Course, PublishedMinutesItem } from '@/lib/types';
import { ButtonLink, Empty, PageHeader, Panel, ui } from '@/components/ui';
import s from '../pages.module.css';

export async function StudentLectures({ course }: { course?: string }) {
  const { m, f, locale } = await getI18n();
  const [courses, minutes] = await Promise.all([
    serverFetch<{ items: Course[] }>('user', '/courses'),
    serverFetch<{ items: PublishedMinutesItem[] }>('minutes', '/published'),
  ]);
  const byId = new Map(courses.items.map((c) => [c.id, c]));
  const items = minutes.items.filter((x) => !course || x.courseId === course);
  return (
    <>
      <PageHeader
        title={m.lectures.title}
        lead={m.lectures.leadStudent}
        actions={
          <ButtonLink href="/ask" variant="secondary">
            <MessageSquareText size={16} aria-hidden />
            {m.lectures.askAbout}
          </ButtonLink>
        }
      />
      <nav className={ui.segmented} aria-label={m.lectures.filterCourse} style={{ marginBlockEnd: '1rem', flexWrap: 'wrap' }}>
        <Link href="/lectures" aria-current={!course ? 'page' : undefined}>
          {m.lectures.allCourses}
        </Link>
        {courses.items.map((c) => (
          <Link key={c.id} href={`/lectures?course=${c.id}`} aria-current={course === c.id ? 'page' : undefined}>
            {c.code}
          </Link>
        ))}
      </nav>
      <Panel flush>
        {items.length === 0 ? (
          <Empty icon={<BookOpen size={28} aria-hidden />} title={m.lectures.empty} />
        ) : (
          <ul className={s.list}>
            {items.map((x) => {
              const c = byId.get(x.courseId);
              return (
                <li key={x.id}>
                  <Link href={`/lectures/minutes/${x.id}`} className={s.itemLink}>
                    <div className={s.spread}>
                      <div className={s.itemTitle}>{x.lectureTitle}</div>
                      <span className={s.muted}>{f.date(x.lectureDate)}</span>
                    </div>
                    <div className={s.itemMeta}>
                      {c ? `${c.code} · ${pick(locale, c.title, c.titleAr)}` : ''} · {fill(m.lectures.quizCount, { n: x.quizCount })}
                    </div>
                    <p className={s.small} style={{ marginBlockStart: 6, color: 'var(--text-2)' }}>
                      {clip(x.excerpt, 220)}
                    </p>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
}
