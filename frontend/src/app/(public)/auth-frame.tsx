import Image from 'next/image';
import type { ReactNode } from 'react';
import { Blueprint } from '@/components/plan/blueprint';
import { getI18n } from '@/i18n/server';
import { LocaleLink } from './locale-link';
import s from './auth.module.css';

export async function AuthFrame({ children }: { children: ReactNode }) {
  const { m, locale } = await getI18n();
  return (
    <div className={s.page}>
      <div className={s.formSide}>
        <Image src="/logo.png" alt={`${m.common.appName} | ${m.common.appNameAr}`} width={720} height={391} className={s.logo} priority />
        <main className={s.formWrap}>{children}</main>
        <div className={s.foot}>
          <span>© 2026 {locale === 'ar' ? m.common.appNameAr : m.common.appName}</span>
          <LocaleLink />
        </div>
      </div>
      <div className={s.art} aria-hidden>
        <div className={s.artPlan}>
          <Blueprint />
        </div>
        <span />
        <div>
          <p className={s.artText}>{m.auth.artLine}</p>
        </div>
      </div>
    </div>
  );
}
