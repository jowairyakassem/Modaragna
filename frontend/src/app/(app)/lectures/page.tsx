import type { Metadata } from 'next';
import { getMe } from '@/lib/session';
import { redirect } from 'next/navigation';
import { StudentLectures } from './student-lectures';
import { InstructorRecordings } from './instructor-recordings';

export const metadata: Metadata = { title: 'Lectures' };

export default async function LecturesPage({ searchParams }: { searchParams: Promise<{ course?: string }> }) {
  const me = await getMe();
  const sp = await searchParams;
  if (me.role === 'student') return <StudentLectures course={sp.course} />;
  if (me.role === 'instructor') return <InstructorRecordings />;
  redirect('/');
}
