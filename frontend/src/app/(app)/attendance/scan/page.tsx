import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { pick } from '@/lib/pick';
import type { Course, OpenOccurrence } from '@/lib/types';
import { PageHeader } from '@/components/ui';
import { ScanForm } from '@/components/attendance/scan-form';

export const metadata: Metadata = { title: 'Check in' };

export default async function ScanPage({ searchParams }: { searchParams: Promise<{ o?: string; c?: string }> }) {
  await requireRole('student');
  const sp = await searchParams;
  const { m, f, locale } = await getI18n();
  const [courses, open] = await Promise.all([
    serverFetch<{ items: Course[] }>('user', '/courses'),
    serverFetch<{ items: OpenOccurrence[] }>('attendance', '/now'),
  ]);
  const byId = new Map(courses.items.map((c) => [c.id, c]));
  const options = open.items
    .filter((o) => o.method === 'qr_code')
    .map((o) => {
      const c = byId.get(o.courseId);
      return { id: o.id, label: `${c?.code ?? ''} · ${c ? pick(locale, c.title, c.titleAr) : ''} (${f.time(o.startsAt)})`, course: c?.code ?? '', present: o.status === 'present' };
    });
  return (
    <>
      <PageHeader title={m.attendance.scanTitle} lead={m.attendance.scanLead} />
      <ScanForm options={options} initialOccurrence={sp.o} initialCode={sp.c} />
    </>
  );
}
