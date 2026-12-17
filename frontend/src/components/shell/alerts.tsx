'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { renderNotification } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import type { NotificationItem } from '@/lib/types';
import s from './alerts.module.css';

const POLL_MS = 15_000;
const SHOW_MS = 9_000;

/**
 * Checks for new alerts every 15 seconds while the tab is visible and pops each new one up
 * in the corner. It also keeps the unread badge in step. Only alerts that arrive after the
 * page opened pop up; older ones stay in Notifications. This is polling, so an alert shows within about 15 seconds.
 */
export function LiveAlerts({ onUnread }: { onUnread: (n: number) => void }) {
  const { m, locale } = useI18n();
  const [toasts, setToasts] = useState<NotificationItem[]>([]);
  const known = useRef(new Set<string>());
  const unreadRef = useRef<number | null>(null);

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      const r = await api<{ unread: number }>('/notifications/unread-count', { background: true }).catch(() => null);
      if (!r || stopped) return;
      const first = unreadRef.current === null;
      const grew = !first && r.unread > (unreadRef.current ?? 0);
      unreadRef.current = r.unread;
      onUnread(r.unread);
      if (!first && !grew) return;
      const list = await api<{ items: NotificationItem[] }>(`/notifications?filter=unread&limit=${first ? 50 : 5}`, { background: true }).catch(() => null);
      if (!list || stopped) return;
      // The first look only learns what was already there, so old alerts do not pop up.
      const fresh = list.items.filter((it) => !known.current.has(it.id));
      fresh.forEach((it) => known.current.add(it.id));
      if (first || !fresh.length) return;
      setToasts((t) => [...fresh.reverse(), ...t].slice(0, 3));
    };
    // The first look waits a moment so it does not compete with the page's own loading.
    const firstLook = setTimeout(tick, 2000);
    const id = setInterval(tick, POLL_MS);
    const onVis = () => document.visibilityState === 'visible' && void tick();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stopped = true;
      clearTimeout(firstLook);
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [onUnread]);

  const dismiss = (id: string) => setToasts((t) => t.filter((x) => x.id !== id));

  return (
    <section className={s.region} aria-label={m.toast.region} aria-live="polite" aria-relevant="additions">
      {toasts.map((it) => (
        <Toast key={it.id} item={it} onClose={() => dismiss(it.id)} title={renderNotification(locale, it.titleKey, it.params)} body={renderNotification(locale, it.bodyKey, it.params)} />
      ))}
    </section>
  );
}

function Toast({ item, title, body, onClose }: { item: NotificationItem; title: string; body: string; onClose: () => void }) {
  const { m } = useI18n();
  const [paused, setPaused] = useState(false);
  const close = useRef(onClose);
  close.current = onClose;
  // Hovering or focusing pauses the countdown; it resumes with the time that was left.
  const left = useRef(SHOW_MS);
  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const t = setTimeout(() => close.current(), left.current);
    return () => {
      clearTimeout(t);
      left.current = Math.max(0, left.current - (Date.now() - started));
    };
  }, [paused]);
  return (
    <div
      className={s.toast}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      data-paused={paused}
    >
      <Bell size={18} aria-hidden className={s.icon} />
      <div className={s.text}>
        <strong>{title}</strong>
        <span>{body}</span>
        <Link href={item.link ?? '/notifications'} className={s.view} onClick={onClose}>
          {m.toast.view}
        </Link>
      </div>
      <button type="button" className={s.close} onClick={onClose} aria-label={m.toast.dismiss}>
        <X size={16} aria-hidden />
      </button>
      <span className={s.timer} aria-hidden style={{ animationDuration: `${SHOW_MS}ms` }} />
    </div>
  );
}
