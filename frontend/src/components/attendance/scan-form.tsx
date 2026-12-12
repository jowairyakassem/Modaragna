'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { fill } from '@/lib/format';
import { Button, ButtonLink, Field, Input, Notice, Select, ui } from '@/components/ui';
import { useErrorText } from '@/components/ui/use-error';

type Option = { id: string; label: string; course: string; present: boolean };
type Result = { accepted: true; course: { code: string } } | { accepted: false; reason: string };

export function ScanForm({ options, initialOccurrence, initialCode }: { options: Option[]; initialOccurrence?: string; initialCode?: string }) {
  const { m } = useI18n();
  const errorText = useErrorText();
  const [occ, setOcc] = useState(initialOccurrence ?? options[0]?.id ?? '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tone: 'ok' | 'bad' | 'warn'; text: string } | null>(null);
  const auto = useRef(false);

  const submit = async (occurrenceId: string, value: string) => {
    setBusy(true);
    setResult(null);
    try {
      const r = await api<Result>('/attendance/submit-qr', { method: 'POST', body: { sessionOccurrenceId: occurrenceId, code: value.trim() } });
      if (r.accepted) {
        setResult({ tone: 'ok', text: fill(m.attendance.success, { course: r.course.code }) });
      } else {
        const key = `reason_${r.reason}` as keyof typeof m.attendance;
        setResult({ tone: r.reason === 'duplicate' ? 'warn' : 'bad', text: (m.attendance[key] as string | undefined) ?? m.attendance.reason_unknown });
      }
    } catch (e) {
      setResult({ tone: 'bad', text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  // Arriving from the QR link: submit straight away, then remove the code from the address bar.
  useEffect(() => {
    if (auto.current || !initialOccurrence || !initialCode) return;
    auto.current = true;
    window.history.replaceState(null, '', '/attendance/scan');
    void submit(initialOccurrence, initialCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (result?.tone === 'ok')
    return (
      <div style={{ maxWidth: 520, display: 'grid', gap: '1rem' }}>
        <Notice tone="ok" live>
          <strong style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={18} aria-hidden />
            {result.text}
          </strong>
        </Notice>
        <ButtonLink href="/today">{m.today.title}</ButtonLink>
      </div>
    );

  return (
    <form
      className={ui.formGrid}
      style={{ maxWidth: 520 }}
      onSubmit={(e) => {
        e.preventDefault();
        void submit(occ, code);
      }}
    >
      {result ? <Notice tone={result.tone} live>{result.text}</Notice> : null}
      {options.length === 0 && !initialOccurrence ? (
        <Notice tone="info">{m.attendance.noOpen}</Notice>
      ) : (
        <>
          {options.length > 0 ? (
            <Field label={m.attendance.pickClass} htmlFor="occ">
              <Select id="occ" value={occ} onChange={(e) => setOcc(e.target.value)}>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label={m.attendance.code} htmlFor="code" hint={m.attendance.codeHint}>
            <Input
              id="code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              inputMode="text"
              autoComplete="one-time-code"
              autoCapitalize="characters"
              dir="ltr"
              style={{ fontFamily: 'var(--mono)', fontSize: '1.5rem', letterSpacing: '0.3em', textAlign: 'center' }}
            />
          </Field>
          <Button type="submit" variant="primary" busy={busy} disabled={!occ || code.length !== 6}>
            {busy ? m.attendance.submitting : m.attendance.submit}
          </Button>
        </>
      )}
    </form>
  );
}
