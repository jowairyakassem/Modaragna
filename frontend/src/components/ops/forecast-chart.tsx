'use client';

import { useI18n } from '@/i18n/client';
import { makeFormat } from '@/lib/format';
import { LineChart } from '@/components/charts/line-chart';

/** Past weekly counts as a solid line, the trend forecast dashed, joined at the last real week. */
export function ForecastChart({ history, forecast, label }: { history: { week: string; n: number }[]; forecast: number[]; label: string }) {
  const { m, locale } = useI18n();
  const f = makeFormat(locale);
  const t = (w: string) => Date.parse(`${w}T12:00:00Z`);
  const last = history.at(-1);
  const future = forecast.map((v, i) => ({ t: (last ? t(last.week) : Date.now()) + (i + 1) * 7 * 86400_000, v }));
  return (
    <LineChart
      ariaLabel={label}
      height={200}
      formatX={(x) => f.dateShort(x)}
      series={[
        { key: 'past', label: m.insights.history, color: 'var(--series-1)', points: history.map((h) => ({ t: t(h.week), v: h.n })) },
        { key: 'next', label: m.insights.forecast, color: 'var(--series-2)', dashed: true, points: [...(last ? [{ t: t(last.week), v: last.n }] : []), ...future] },
      ]}
    />
  );
}
