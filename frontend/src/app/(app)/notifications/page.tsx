import type { Metadata } from 'next';
import Link from 'next/link';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import type { NotificationItem } from '@/lib/types';
import { ui, PageHeader, Panel } from '@/components/ui';
import { AutoRefresh } from '@/components/auto-refresh';
import { Inbox, MarkAllRead } from '@/components/account/inbox';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Notifications' };

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  await requireRole('student', 'instructor', 'teaching_assistant', 'administrator', 'facility_manager', 'it_administrator');
  const sp = await searchParams;
  const filter = sp.filter === 'unread' ? 'unread' : 'all';
  const { m } = await getI18n();
  const data = await serverFetch<{ items: NotificationItem[]; unread: number }>('notification', `/?filter=${filter}&limit=100`);
  return (
    <>
      <AutoRefresh seconds={60} />
      <PageHeader title={m.inbox.title} lead={m.inbox.lead} actions={data.unread > 0 ? <MarkAllRead /> : undefined} />
      <div className={s.spread} style={{ marginBlockEnd: '1rem' }}>
        <nav className={ui.segmented} aria-label={m.inbox.title}>
          <Link href="/notifications" aria-current={filter === 'all' ? 'page' : undefined}>{m.inbox.all}</Link>
          <Link href="/notifications?filter=unread" aria-current={filter === 'unread' ? 'page' : undefined}>
            {m.inbox.unread} ({data.unread})
          </Link>
        </nav>
        <Link href="/settings#alerts" className={s.small}>{m.inbox.settings}</Link>
      </div>
      <Panel flush>
        <Inbox items={data.items} filter={filter} />
      </Panel>
    </>
  );
}
