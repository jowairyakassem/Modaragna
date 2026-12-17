import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, ServiceError } from '@/lib/api-server';
import { pick } from '@/lib/pick';
import { PageHeader } from '@/components/ui';
import { Roster, type RosterData } from '@/components/attendance/roster';

export const metadata: Metadata = { title: 'Attendance' };

export default async function OccurrencePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole('instructor');
  const { id } = await params;
  const { m, f, locale } = await getI18n();
  let data: RosterData;
  try {
    data = await serverFetch<RosterData>('attendance', `/occurrences/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof ServiceError && [400, 403, 404].includes(e.status)) notFound();
    throw e;
  }
  return (
    <>
      <Link href="/teaching" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginBlockEnd: '0.75rem', fontSize: 'var(--step--1)' }}>
        <ArrowLeft size={14} aria-hidden className="flip-rtl" />
        {m.teaching.title}
      </Link>
      <PageHeader
        title={`${data.course.code} · ${pick(locale, data.course.title, data.course.titleAr)}`}
        lead={`${f.weekdayDate(data.occurrence.startsAt)} · ${f.time(data.occurrence.startsAt)}–${f.time(data.occurrence.endsAt)}`}
      />
      <Roster initial={data} />
    </>
  );
}
