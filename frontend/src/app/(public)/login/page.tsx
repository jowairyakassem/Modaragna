import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { Notice } from '@/components/ui';
import { AuthFrame } from '../auth-frame';
import { LoginForm } from './login-form';
import s from '../auth.module.css';

export const metadata: Metadata = { title: 'Sign in' };

const DEMO = [
  ['ahmed.ali@modaragna.edu', 'student'],
  ['hana.mostafa@modaragna.edu', 'instructor'],
  ['ta.yasmin@modaragna.edu', 'teaching_assistant'],
  ['admin@modaragna.edu', 'administrator'],
  ['facility@modaragna.edu', 'facility_manager'],
  ['it@modaragna.edu', 'it_administrator'],
] as const;

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { m } = await getI18n();
  const showDemo = process.env.DEMO_ACCOUNTS !== 'false';
  return (
    <AuthFrame>
      <div>
        <h1>{m.auth.signInTitle}</h1>
        <p className={s.lead}>{m.auth.signInLead}</p>
      </div>
      {sp.expired ? <Notice tone="warn">{m.auth.expired}</Notice> : null}
      {sp.signedOut ? <Notice tone="ok">{m.auth.signedOut}</Notice> : null}
      <LoginForm next={sp.next} demo={showDemo ? DEMO.map(([email, role]) => ({ email, role: m.roles[role] })) : []} />
    </AuthFrame>
  );
}
