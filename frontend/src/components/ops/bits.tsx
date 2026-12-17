import type { ReactNode } from 'react';
import { Tag, type Tone } from '@/components/ui';
import s from '@/app/(app)/pages.module.css';

/** A labelled bar for a 0–100 value. */
export function Meter({ value, label }: { value: number | null; label: ReactNode }) {
  const v = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div className={s.meter} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? undefined} aria-label={typeof label === 'string' ? label : undefined}>
      <div className={s.meterTrack}>
        <div className={s.meterFill} style={{ width: `${v}%`, background: v >= 85 ? 'var(--bad)' : undefined }} />
      </div>
      <span className={s.meterValue}>{value === null ? '—' : `${Math.round(value)}%`}</span>
    </div>
  );
}

export const STATUS_TONE: Record<string, Tone> = {
  pending: 'info', needs_attention: 'warn', alternative_suggested: 'info', approved: 'ok', rejected: 'bad', cancelled: 'neutral',
  available: 'ok', unavailable: 'bad', maintenance: 'warn',
  new: 'bad', acknowledged: 'warn', investigating: 'warn', resolved: 'ok', dismissed: 'neutral',
  open: 'warn', in_progress: 'info',
  low: 'neutral', medium: 'info', high: 'warn', critical: 'bad',
  granted: 'ok', denied: 'bad',
};

export function StatusTag({ value, children }: { value: string; children: ReactNode }) {
  return <Tag tone={STATUS_TONE[value] ?? 'neutral'}>{children}</Tag>;
}

/** Minutes after midnight as HH:MM. */
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
