'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Bell } from 'lucide-react';
import { renderNotification } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import type { NotificationItem } from '@/lib/types';
import { Button, Empty, Notice } from '@/components/ui';
import { useSubmit } from '@/components/ui/use-submit';
import n from './account.module.css';

export function MarkAllRead() {
  const { m } = useI18n();
  const router = useRouter();
  const { busy, run } = useSubmit();
  return (
    <Button busy={busy} onClick={async () => { if (await run(() => api('/notifications/read-all', { method: 'POST' }))) router.refresh(); }}>
      {m.inbox.markAll}
    </Button>
  );
}

export function Inbox({ items, filter }: { items: NotificationItem[]; filter: 'all' | 'unread' }) {
  const { m, f, locale } = useI18n();
  const router = useRouter();
  const { flash, run } = useSubmit();
  const markRead = (id: string) => run(() => api(`/notifications/${id}/read`, { method: 'POST' }));
  if (items.length === 0) return <Empty icon={<Bell size={24} aria-hidden />} title={filter === 'unread' ? m.inbox.emptyUnread : m.inbox.empty} />;
  return (
    <>
      {flash?.tone === 'bad' ? <Notice tone="bad" live>{flash.text}</Notice> : null}
      <ul className={n.inbox}>
        {items.map((it) => {
          const unread = !it.readAt;
          const title = renderNotification(locale, it.titleKey, it.params);
          const body = renderNotification(locale, it.bodyKey, it.params);
          return (
            <li key={it.id} className={unread ? n.unread : undefined}>
              <span className={n.dot} aria-hidden />
              <div className={n.content}>
                <p className={n.title}>
                  {unread ? <span className="visually-hidden">{m.inbox.unread}: </span> : null}
                  {it.link ? (
                    <Link
                      href={it.link}
                      onClick={() => {
                        if (unread) void markRead(it.id);
                      }}
                    >
                      {title}
                    </Link>
                  ) : (
                    title
                  )}
                </p>
                <p className={n.body}>{body}</p>
                <p className={n.meta}>{f.dateTime(it.createdAt)}</p>
              </div>
              {unread ? (
                <Button size="small" variant="ghost" onClick={async () => { if (await markRead(it.id)) router.refresh(); }}>
                  {m.inbox.markRead}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
