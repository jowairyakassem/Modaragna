'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { NotificationType } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { Button, Field, Input, Notice, ui } from '@/components/ui';
import { useSubmit } from '@/components/ui/use-submit';
import { useTheme } from '@/components/theme/theme';
import n from './account.module.css';

export function LanguageForm() {
  const { m, locale } = useI18n();
  const router = useRouter();
  const { busy, flash, run } = useSubmit();
  const choose = async (next: 'en' | 'ar') => {
    if (next === locale) return;
    const ok = await run(async () => {
      await api('/users/me', { method: 'PATCH', body: { locale: next } });
      document.cookie = `mod_locale=${next}; path=/; max-age=31536000; samesite=lax`;
      return true;
    });
    if (ok) router.refresh();
  };
  return (
    <div className={ui.formGrid}>
      {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
      <div className={ui.segmented} role="group" aria-label={m.settings.language} style={{ justifySelf: 'start' }}>
        <button type="button" aria-pressed={locale === 'en'} disabled={busy} onClick={() => choose('en')} lang="en">
          {m.settings.english}
        </button>
        <button type="button" aria-pressed={locale === 'ar'} disabled={busy} onClick={() => choose('ar')} lang="ar">
          {m.settings.arabic}
        </button>
      </div>
    </div>
  );
}

export function PasswordForm() {
  const { m } = useI18n();
  const [mismatch, setMismatch] = useState(false);
  const { busy, flash, run } = useSubmit();
  return (
    <form
      className={ui.formGrid}
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form);
        const next = String(fd.get('newPassword'));
        if (next !== String(fd.get('confirm'))) {
          setMismatch(true);
          return;
        }
        setMismatch(false);
        const ok = await run(
          () => api('/users/auth/change-password', { method: 'POST', body: { currentPassword: String(fd.get('current')), newPassword: next } }),
          m.settings.changed,
        );
        if (ok) form.reset();
      }}
    >
      {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
      <Field label={m.settings.current} htmlFor="p-current">
        <Input id="p-current" name="current" type="password" autoComplete="current-password" required />
      </Field>
      <div className={ui.formRow}>
        <Field label={m.settings.newPassword} htmlFor="p-new" hint={m.settings.passwordRules}>
          <Input id="p-new" name="newPassword" type="password" autoComplete="new-password" required minLength={10} maxLength={128} aria-describedby="p-new-hint" />
        </Field>
        <Field label={m.settings.confirm} htmlFor="p-confirm" error={mismatch ? m.settings.mismatch : undefined}>
          <Input id="p-confirm" name="confirm" type="password" autoComplete="new-password" required aria-invalid={mismatch || undefined} />
        </Field>
      </div>
      <div>
        <Button type="submit" variant="primary" busy={busy}>{m.settings.change}</Button>
      </div>
    </form>
  );
}

type Pref = { type: NotificationType; enabled: boolean; email: boolean };

export function AlertsForm({ initial }: { initial: Pref[] }) {
  const { m } = useI18n();
  const [prefs, setPrefs] = useState(initial);
  const { busy, flash, run } = useSubmit();
  if (initial.length === 0) return <p>{m.settings.noAlerts}</p>;
  const set = (type: NotificationType, patch: Partial<Pref>) =>
    setPrefs((ps) => ps.map((p) => (p.type === type ? { ...p, ...patch, email: (patch.enabled ?? p.enabled) ? (patch.email ?? p.email) : false } : p)));
  return (
    <form
      className={ui.formGrid}
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => api('/notifications/preferences', { method: 'PUT', body: { items: prefs } }), m.settings.alertsSaved);
      }}
    >
      {flash ? <Notice tone={flash.tone} live>{flash.text}</Notice> : null}
      <table className={n.prefs}>
        <thead>
          <tr>
            <th scope="col"><span className="visually-hidden">{m.settings.alerts}</span></th>
            <th scope="col">{m.settings.inApp}</th>
            <th scope="col">{m.settings.byEmail}</th>
          </tr>
        </thead>
        <tbody>
          {prefs.map((p) => {
            const label = m.settings[`type_${p.type}`];
            return (
              <tr key={p.type}>
                <th scope="row">{label}</th>
                <td>
                  <input type="checkbox" role="switch" checked={p.enabled} onChange={(e) => set(p.type, { enabled: e.target.checked })} aria-label={`${label}: ${m.settings.inApp}`} />
                </td>
                <td>
                  <input type="checkbox" checked={p.email} disabled={!p.enabled} onChange={(e) => set(p.type, { email: e.target.checked })} aria-label={`${label}: ${m.settings.byEmail}`} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div>
        <Button type="submit" variant="primary" busy={busy}>{m.settings.saveAlerts}</Button>
      </div>
    </form>
  );
}

export function ThemeForm() {
  const { m } = useI18n();
  const { choice, setChoice } = useTheme();
  return (
    <div className={ui.segmented} role="group" aria-label={m.theme.title} style={{ justifySelf: 'start' }}>
      {(['light', 'dark', 'system'] as const).map((c) => (
        <button key={c} type="button" aria-pressed={choice === c} onClick={() => setChoice(c)}>
          {m.theme[c]}
        </button>
      ))}
    </div>
  );
}
