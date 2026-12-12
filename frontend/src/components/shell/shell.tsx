'use client';

import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Bell, BookOpen, Building2, CalendarDays, Camera, Check, FileText, Languages, LogOut, Map, Menu, MessageSquareText,
  Mic, QrCode, Settings, ShieldCheck, SlidersHorizontal, Sun, Users, X, Zap,
} from 'lucide-react';
import type { Role } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button } from '@/components/ui';
import { navFor } from './nav-items';
import { IdleGuard } from './idle-guard';
import { useLocaleSwitch } from './use-locale';
import s from './shell.module.css';

const ICONS: Record<string, typeof Bell> = {
  bell: Bell, settings: Settings, sun: Sun, calendar: CalendarDays, book: BookOpen, message: MessageSquareText,
  check: Check, qr: QrCode, mic: Mic, map: Map, file: FileText, zap: Zap, users: Users, building: Building2,
  camera: Camera, shield: ShieldCheck, sliders: SlidersHorizontal,
};

export type ShellUser = { fullName: string; fullNameAr: string | null; role: Role; email: string };

export function Shell({ user, unread: initialUnread, simulated, children }: { user: ShellUser; unread: number; simulated: boolean; children: ReactNode }) {
  const { m, locale } = useI18n();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(initialUnread);
  const switchLocale = useLocaleSwitch();
  const name = locale === 'ar' && user.fullNameAr ? user.fullNameAr : user.fullName;
  const groups = navFor(user.role);
  // The longest matching href wins, so /campus/cameras does not also light up /campus.
  const allHrefs = groups.flatMap((g) => g.items.map((i) => i.href));
  const active = allHrefs.filter((h) => path === h || path.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];

  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    setUnread(initialUnread);
  }, [initialUnread]);
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      api<{ unread: number }>('/notifications/unread-count')
        .then((r) => setUnread(r.unread))
        .catch(() => undefined);
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const signOut = async () => {
    await api('/users/auth/logout', { method: 'POST' }).catch(() => undefined);
    window.location.assign('/login?signedOut=1');
  };

  const brand = (
    <Link href="/" className={s.brand}>
      <Image src="/mark.png" alt="" width={160} height={89} priority />
      <span className={s.brandText}>
        <strong>{locale === 'ar' ? m.common.appNameAr : m.common.appName}</strong>
        <span>{locale === 'ar' ? m.common.appName : m.common.appNameAr}</span>
      </span>
    </Link>
  );

  return (
    <div className={s.root}>
      <a href="#main" className="skip-link">
        {m.nav.skip}
      </a>
      <div className={s.scrim} data-open={open} onClick={() => setOpen(false)} aria-hidden />
      <nav className={s.nav} data-open={open} aria-label={m.nav.main} id="app-nav">
        {brand}
        {groups.map((g) => (
          <div className={s.group} key={g.label}>
            <div className={s.groupLabel}>{m.nav[g.label]}</div>
            <ul className={s.list}>
              {g.items.map((item) => {
                const Icon = ICONS[item.icon] ?? FileText;
                return (
                  <li key={item.href}>
                    <Link href={item.href} className={s.link} aria-current={active === item.href ? 'page' : undefined}>
                      <Icon size={18} strokeWidth={1.75} aria-hidden />
                      {m.nav[item.label]}
                      {item.href === '/notifications' && unread > 0 ? (
                        <span className={s.count} aria-label={`${unread}`}>
                          {unread > 99 ? '99+' : unread}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        <div className={s.foot}>
          <div className={s.who}>
            <strong>{name}</strong>
            <span>{m.roles[user.role]}</span>
          </div>
          <div className={s.footActions}>
            <Button variant="ghost" size="small" onClick={switchLocale} aria-label={m.nav.languageLabel} lang={locale === 'ar' ? 'en' : 'ar'}>
              <Languages size={16} aria-hidden />
              {m.nav.language}
            </Button>
            <Button variant="ghost" size="small" onClick={signOut}>
              <LogOut size={16} aria-hidden className="flip-rtl" />
              {m.common.signOut}
            </Button>
          </div>
        </div>
      </nav>
      <div className={s.main}>
        <header className={s.topbar}>
          <Button variant="ghost" size="icon" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="app-nav" aria-label={m.nav.menu}>
            {open ? <X size={20} aria-hidden /> : <Menu size={20} aria-hidden />}
          </Button>
          {brand}
          <span style={{ marginInlineStart: 'auto' }} />
          <Link href="/notifications" className={s.link} aria-label={`${m.nav.notifications} ${unread}`}>
            <Bell size={18} aria-hidden />
            {unread > 0 ? <span className={s.count}>{unread}</span> : null}
          </Link>
        </header>
        <main id="main" className={s.content} tabIndex={-1} aria-label={fill(m.nav.signedInAs, { name })}>
          {simulated ? <p className={s.demo}>{m.nav.simulated}</p> : null}
          {children}
        </main>
      </div>
      <IdleGuard onSignOut={signOut} />
    </div>
  );
}
