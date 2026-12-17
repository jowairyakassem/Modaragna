'use client';

import { AlertTriangle, Ban, CircleDashed, CircleDot, OctagonAlert } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { Tag, type Tone } from '@/components/ui';
import type { AreaStatus } from '@/lib/types';

export const STATUS_FILL: Record<AreaStatus, string> = {
  unavailable: 'url(#hatch)',
  empty: 'var(--occ-empty)',
  normal: 'var(--occ-normal)',
  near_full: 'var(--occ-near)',
  full: 'var(--occ-full)',
};
export const STATUS_ICON = { unavailable: Ban, empty: CircleDashed, normal: CircleDot, near_full: AlertTriangle, full: OctagonAlert } as const;
const TONE: Record<AreaStatus, Tone> = { unavailable: 'neutral', empty: 'neutral', normal: 'info', near_full: 'warn', full: 'bad' };

/** Occupancy status: always an icon and a word, never colour alone. */
export function StatusTag({ status }: { status: AreaStatus }) {
  const { m } = useI18n();
  const Icon = STATUS_ICON[status];
  return (
    <Tag tone={TONE[status]} icon={<Icon size={14} aria-hidden />}>
      {m.status[status]}
    </Tag>
  );
}
