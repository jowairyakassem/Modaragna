'use client';

import { useState } from 'react';
import { useI18n } from '@/i18n/client';
import { api, ApiError } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button, ButtonLink, Field, Input, Notice } from '@/components/ui';
import { useErrorText } from '@/components/ui/use-error';
import s from '../auth.module.css';

export function ResetRequest() {
  const { m } = useI18n();
  const errorText = useErrorText();
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState<string | null>(null);
  if (state === 'sent') return <Notice tone="ok" live>{fill(m.auth.resetSent, { email })}</Notice>;
  return (
    <form
      className={s.form}
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        setState('busy');
        setError(null);
        try {
          await api('/users/auth/password-reset', { method: 'POST', body: { email } });
          setState('sent');
        } catch (err) {
          setError(errorText(err));
          setState('idle');
        }
      }}
    >
      {error ? <Notice tone="bad" live>{error}</Notice> : null}
      <Field label={m.auth.email} htmlFor="email">
        <Input id="email" type="email" autoComplete="email" dir="ltr" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <Button type="submit" variant="primary" busy={state === 'busy'} disabled={!email}>
        {m.auth.resetSubmit}
      </Button>
    </form>
  );
}

export function ResetConfirm({ token }: { token: string }) {
  const { m } = useI18n();
  const errorText = useErrorText();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const weak = pw.length > 0 && (pw.length < 10 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw));
  const mismatch = pw2.length > 0 && pw !== pw2;
  if (state === 'done')
    return (
      <>
        <Notice tone="ok" live>{m.auth.newPasswordDone}</Notice>
        <ButtonLink href="/login" variant="primary">{m.auth.submit}</ButtonLink>
      </>
    );
  return (
    <form
      className={s.form}
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (weak || mismatch) return;
        setState('busy');
        setError(null);
        try {
          await api('/users/auth/password-reset/confirm', { method: 'POST', body: { token, password: pw } });
          setState('done');
        } catch (err) {
          setError(err instanceof ApiError && (err.code === 'invalid_token' || err.status === 400 || err.code === 'not_found') ? m.auth.tokenInvalid : errorText(err));
          setState('idle');
        }
      }}
    >
      {error ? <Notice tone="bad" live>{error}</Notice> : null}
      <Field label={m.auth.newPassword} htmlFor="pw" hint={m.auth.passwordRule} error={weak ? m.auth.passwordRule : undefined}>
        <Input id="pw" type="password" autoComplete="new-password" dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} aria-invalid={weak} aria-describedby="pw-hint" />
      </Field>
      <Field label={m.auth.confirmPassword} htmlFor="pw2" error={mismatch ? m.auth.mismatch : undefined}>
        <Input id="pw2" type="password" autoComplete="new-password" dir="ltr" value={pw2} onChange={(e) => setPw2(e.target.value)} aria-invalid={mismatch} />
      </Field>
      <Button type="submit" variant="primary" busy={state === 'busy'} disabled={!pw || !pw2 || weak || mismatch}>
        {m.auth.newPasswordSubmit}
      </Button>
    </form>
  );
}
