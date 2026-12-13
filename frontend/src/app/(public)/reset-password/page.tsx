import type { Metadata } from 'next';
import Link from 'next/link';
import { getI18n } from '@/i18n/server';
import { AuthFrame } from '../auth-frame';
import { ResetRequest, ResetConfirm } from './reset-forms';
import s from '../auth.module.css';

export const metadata: Metadata = { title: 'Reset password' };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  const { m } = await getI18n();
  return (
    <AuthFrame>
      <div>
        <h1>{token ? m.auth.newPasswordTitle : m.auth.resetTitle}</h1>
        {!token ? <p className={s.lead}>{m.auth.resetLead}</p> : null}
      </div>
      {token ? <ResetConfirm token={token} /> : <ResetRequest />}
      <Link href="/login">{m.auth.backToSignIn}</Link>
    </AuthFrame>
  );
}
