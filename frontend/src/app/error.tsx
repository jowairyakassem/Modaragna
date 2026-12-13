'use client';

import Link from 'next/link';
import { useI18n } from '@/i18n/client';
import s from './status-page.module.css';

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { m } = useI18n();
  return (
    <main className={s.page} role="alert">
      <h1>{m.errors.pageTitle}</h1>
      <p>{m.errors.pageBody}</p>
      <div className={s.actions}>
        <button type="button" className={s.action} onClick={reset}>{m.common.retry}</button>
        <Link href="/" className={s.secondary}>{m.errors.goHome}</Link>
      </div>
    </main>
  );
}
