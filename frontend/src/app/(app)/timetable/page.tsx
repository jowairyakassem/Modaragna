import type { Metadata } from 'next';
import { CalendarX2 } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import type { Course, TimetableSession } from '@/lib/types';
import { Empty, PageHeader, Panel } from '@/components/ui';
import { WeekGrid } from '@/components/timetable/week-grid';
import { TimetableEditor, type Room } from '@/components/timetable/editor';

export const metadata: Metadata = { title: 'Timetable' };

export default async function TimetablePage() {
  const me = await requireRole('student', 'instructor', 'teaching_assistant', 'administrator');
  const { m } = await getI18n();
  const { items } = await serverFetch<{ items: TimetableSession[] }>('timetable', '/sessions');

  if (me.role === 'administrator') {
    const [courses, spaces] = await Promise.all([
      serverFetch<{ items: Course[] }>('user', '/courses'),
      serverFetch<{ items: (Room & { kind: string })[] }>('campus', '/spaces'),
    ]);
    const rooms = spaces.items.filter((r) => r.kind !== 'shared_area').sort((a, b) => `${a.buildingCode}${a.name}`.localeCompare(`${b.buildingCode}${b.name}`));
    return (
      <>
        <PageHeader title={m.timetable.title} lead={m.timetable.leadAdmin} />
        <TimetableEditor sessions={items} courses={courses.items} rooms={rooms} />
      </>
    );
  }

  return (
    <>
      <PageHeader title={m.timetable.title} lead={me.role === 'student' ? m.timetable.leadStudent : m.timetable.leadInstructor} />
      {items.length === 0 ? (
        <Panel>
          <Empty icon={<CalendarX2 size={28} aria-hidden />} title={m.timetable.empty} />
        </Panel>
      ) : (
        <WeekGrid sessions={items} />
      )}
    </>
  );
}
