import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, ServiceError } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import type { Course, MinutesContent } from '@/lib/types';
import { PageHeader, Panel } from '@/components/ui';
import { Quiz } from '@/components/lectures/quiz';
import s from '../../../pages.module.css';

export const metadata: Metadata = { title: 'Lecture minutes' };

type Minutes = { id: string; courseId: string; lectureTitle: string; lectureDate: string; publishedAt: string; content: MinutesContent; generator: string };

export default async function MinutesPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('student', 'instructor');
  const { id } = await params;
  const { m, f, locale } = await getI18n();
  let data: { minutes: Minutes };
  try {
    data = await serverFetch<{ minutes: Minutes }>('minutes', `/published/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof ServiceError && (e.status === 404 || e.status === 400 || e.status === 403)) notFound();
    throw e;
  }
  const { minutes } = data;
  const courses = await serverFetch<{ items: Course[] }>('user', '/courses');
  const c = courses.items.find((x) => x.id === minutes.courseId);
  return (
    <>
      <Link href="/lectures" className={s.small} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginBlockEnd: '0.75rem' }}>
        <ArrowLeft size={14} aria-hidden className="flip-rtl" />
        {m.lectures.title}
      </Link>
      <PageHeader
        title={minutes.lectureTitle}
        lead={`${c ? `${c.code} · ${pick(locale, c.title, c.titleAr)} · ` : ''}${f.date(minutes.lectureDate)}`}
      />
      <div className={s.cols}>
        <div className={s.stack}>
          <Panel title={m.lectures.summary}>
            <div className={s.prose}>
              {minutes.content.summary.split(/\n+/).map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
            <p className={s.muted} style={{ marginBlockStart: '1rem' }}>
              {minutes.generator === 'claude' ? m.lectures.generatorClaude : m.lectures.generatorBuiltin} {fill(m.lectures.published, { date: f.date(minutes.publishedAt) })}
            </p>
          </Panel>
          <Panel title={m.lectures.quiz} description={m.lectures.quizLead}>
            <Quiz questions={minutes.content.quiz} />
          </Panel>
        </div>
        <div className={s.stack}>
          <Panel title={m.lectures.keyConcepts}>
            <div className={s.chips}>
              {minutes.content.keyConcepts.map((k) => (
                <span key={k} className={s.chip}>
                  {k}
                </span>
              ))}
            </div>
          </Panel>
          <Panel title={m.lectures.actionItems}>
            <ul style={{ margin: 0, paddingInlineStart: '1.1rem', display: 'grid', gap: '0.5rem' }} className={s.small}>
              {minutes.content.actionItems.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}
