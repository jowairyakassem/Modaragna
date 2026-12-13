'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Field, Input, Notice } from '@/components/ui';
import { useErrorText } from '@/components/ui/use-error';
import s from '../auth.module.css';

/** Only same-site paths are accepted as a destination after signing in. */
function safeNext(next?: string) {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : '/';
}

export function LoginForm({ next, demo }: { next?: string; demo: { email: string; role: string }[] }) {
  const { m } = useI18n();
  const errorText = useErrorText();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pwRef = useRef<HTMLInputElement>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ user: { locale: 'en' | 'ar' } }>('/users/auth/login', { method: 'POST', body: { email, password } });
      document.cookie = `mod_locale=${res.user.locale}; path=/; max-age=31536000; samesite=lax`;
      window.location.assign(safeNext(next));
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <>
      <form className={s.form} onSubmit={submit} noValidate>
        {error ? (
          <Notice tone="bad" live>
            {error}
          </Notice>
        ) : null}
        <Field label={m.auth.email} htmlFor="email">
          <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
        </Field>
        <Field label={m.auth.password} htmlFor="password">
          <div className={s.passwordRow}>
            <Input
              id="password"
              ref={pwRef}
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              dir="ltr"
            />
            <Button variant="ghost" size="icon" className={s.reveal} onClick={() => setShow((v) => !v)} aria-label={show ? m.auth.hidePassword : m.auth.showPassword} aria-pressed={show}>
              {show ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
            </Button>
          </div>
        </Field>
        <Button type="submit" variant="primary" busy={busy} disabled={!email || !password}>
          {busy ? m.auth.submitting : m.auth.submit}
        </Button>
        <div className={s.links}>
          <Link href="/reset-password">{m.auth.forgot}</Link>
        </div>
      </form>
      {demo.length ? (
        <details className={s.demo}>
          <summary>{m.auth.demoTitle}</summary>
          <div className={s.demoBody}>
            <p>{m.auth.demoBody}</p>
            <ul className={s.demoList}>
              {demo.map((d) => (
                <li key={d.email}>
                  <button
                    type="button"
                    onClick={() => {
                      setEmail(d.email);
                      setPassword('Modaragna-2026');
                      pwRef.current?.focus();
                    }}
                  >
                    <span dir="ltr">{d.email}</span>
                    <span>{d.role}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </details>
      ) : null}
    </>
  );
}
