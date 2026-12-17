import Link from 'next/link';
import { getI18n } from '@/i18n/server';
import s from './status-page.module.css';

export default async function NotFound() {
  const { m } = await getI18n();
  return (
    <main className={s.page}>
      <p className={s.code}>404</p>
      <h1>{m.errors.notFoundTitle}</h1>
      <p>{m.errors.notFoundBody}</p>
      <Link href="/" className={s.action}>{m.errors.goHome}</Link>
    </main>
  );
}
