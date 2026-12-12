'use client';

import { AlertTriangle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import { useI18n } from '@/i18n/client';
import { Tag } from '@/components/ui';

export function RecordingStatusTag({ status }: { status: 'uploaded' | 'processing' | 'ready' | 'failed' }) {
  const { m } = useI18n();
  const label = m.recordings[`status_${status}`];
  if (status === 'ready') return <Tag tone="ok" icon={<CheckCircle2 size={14} aria-hidden />}>{label}</Tag>;
  if (status === 'failed') return <Tag tone="bad" icon={<AlertTriangle size={14} aria-hidden />}>{label}</Tag>;
  if (status === 'processing') return <Tag tone="info" icon={<Loader2 size={14} aria-hidden />}>{label}</Tag>;
  return <Tag icon={<Clock size={14} aria-hidden />}>{label}</Tag>;
}
