import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { pick } from '@/lib/pick';
import type { Course } from '@/lib/types';
import { PageHeader } from '@/components/ui';
import { AskBox, type HistoryItem } from '@/components/ask/ask-box';

export const metadata: Metadata = { title: 'Ask a question' };

export default async function AskPage() {
  await requireRole('student');
  const { m, locale } = await getI18n();
  const [courses, history] = await Promise.all([
    serverFetch<{ items: Course[] }>('user', '/courses'),
    serverFetch<{ items: HistoryItem[] }>('search', '/history'),
  ]);
  return (
    <>
      <PageHeader title={m.ask.title} lead={m.ask.lead} />
      <AskBox courses={courses.items.map((c) => ({ id: c.id, label: `${c.code} · ${pick(locale, c.title, c.titleAr)}` }))} history={history.items} />
    </>
  );
}
