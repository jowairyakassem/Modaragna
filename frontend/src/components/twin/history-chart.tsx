'use client';

import { useI18n } from '@/i18n/client';
import { fill } from '@/lib/format';
import { LineChart } from '@/components/charts/line-chart';

export function HistoryChart({ points, capacity, range }: { points: { t: string; avg: number; max: number }[]; capacity: number; range: 'day' | 'week' | 'month' }) {
  const { m, f } = useI18n();
  return (
    <LineChart
      ariaLabel={m.twin.history}
      series={[{ key: 'avg', label: m.twin.actual, color: 'var(--series-1)', points: points.map((p) => ({ t: new Date(p.t).getTime(), v: Math.round(Number(p.avg)) })) }]}
      markers={[{ y: capacity, label: fill(m.twin.capacityLine, { n: capacity }) }]}
      formatX={(t) => (range === 'day' ? f.time(t) : f.dateShort(t))}
      formatTooltipX={(t) => f.dateTime(t)}
      formatY={(v) => f.number(Math.round(v))}
    />
  );
}
