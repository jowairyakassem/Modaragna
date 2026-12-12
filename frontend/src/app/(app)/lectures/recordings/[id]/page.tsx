import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, ServiceError } from '@/lib/api-server';
import type { Course, MinutesContent } from '@/lib/types';
import { PageHeader } from '@/components/ui';
import { MinutesReview } from '@/components/lectures/review';

export const metadata: Metadata = { title: 'Review minutes' };

export type ReviewData = {
  recording: { id: string; courseId: string; title: string; lectureDate: string; originalName: string; format: string; status: 'uploaded' | 'processing' | 'ready' | 'failed'; failureReason: string | null };
  minutes: { id: string; status: 'draft' | 'published'; content: MinutesContent; generator: string; editedAt: string | null; publishedAt: string | null } | null;
  transcript: { language: string; source: string; text: string } | null;
};

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('instructor');
  const { id } = await params;
  const { m, f } = await getI18n();
  let rec: ReviewData['recording'];
  try {
    rec = (await serverFetch<{ recording: ReviewData['recording'] }>('lecture', `/recordings/${encodeURIComponent(id)}`)).recording;
  } catch (e) {
    if (e instanceof ServiceError && [400, 403, 404].includes(e.status)) notFound();
    throw e;
  }
  const [mins, courses] = await Promise.all([
    serverFetch<Omit<ReviewData, 'recording'>>('minutes', `/recordings/${rec.id}`),
    serverFetch<{ items: Course[] }>('user', '/courses'),
  ]);
  const c = courses.items.find((x) => x.id === rec.courseId);
  return (
    <>
      <Link href="/lectures" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginBlockEnd: '0.75rem', fontSize: 'var(--step--1)' }}>
        <ArrowLeft size={14} aria-hidden className="flip-rtl" />
        {m.review.back}
      </Link>
      <PageHeader title={rec.title} lead={`${c?.code ?? ''} · ${f.date(rec.lectureDate)}`} />
      <MinutesReview data={{ recording: rec, minutes: mins.minutes, transcript: mins.transcript }} />
    </>
  );
}
