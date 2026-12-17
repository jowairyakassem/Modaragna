'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ReportType } from '@modaragna/contracts';
import { useI18n } from '@/i18n/client';
import { api } from '@/lib/api-client';
import { campusDate } from '@/lib/clock';
import { Button, Field, Input, Notice, ui } from '@/components/ui';
import { useErrorText } from '@/components/ui/use-error';
import s from './reports.module.css';

export function GenerateReport({ types }: { types: ReportType[] }) {
  const { m } = useI18n();
  const router = useRouter();
  const errorText = useErrorText();
  const [type, setType] = useState<ReportType>(types[0] ?? 'utilization');
  const [from, setFrom] = useState(campusDate(new Date(Date.now() - 13 * 86_400_000)));
  const [to, setTo] = useState(campusDate(new Date(Date.now() - 86_400_000)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsPeriod = type !== 'privacy';
  return (
    <form
      className={ui.formGrid}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const r = await api<{ report: { id: string } }>('/reports/', { method: 'POST', body: { type, ...(needsPeriod ? { from, to } : {}) } });
          router.push(`/reports/${r.report.id}`);
        } catch (err) {
          setError(errorText(err));
          setBusy(false);
        }
      }}
    >
      {error ? <Notice tone="bad" live>{error}</Notice> : null}
      <fieldset className={s.types}>
        <legend className={ui.label}>{m.reports.type}</legend>
        {types.map((t) => (
          <label key={t} className={s.type}>
            <input type="radio" name="type" checked={type === t} onChange={() => setType(t)} />
            <span>
              <strong>{m.reports[`type_${t}`]}</strong>
              <small>{m.reports[`typeLead_${t}`]}</small>
            </span>
          </label>
        ))}
      </fieldset>
      {needsPeriod ? (
        <div className={ui.formRow}>
          <Field label={m.reports.from} htmlFor="r-from">
            <Input id="r-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} required />
          </Field>
          <Field label={m.reports.to} htmlFor="r-to">
            <Input id="r-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
          </Field>
        </div>
      ) : null}
      <Button type="submit" variant="primary" busy={busy}>
        {busy ? m.reports.generating : m.reports.generate}
      </Button>
    </form>
  );
}
