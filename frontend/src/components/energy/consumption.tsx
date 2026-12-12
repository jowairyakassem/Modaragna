'use client';

import { useI18n } from '@/i18n/client';
import { BarChart } from '@/components/charts/bar-chart';
import s from './energy.module.css';

/** Two aligned charts over the same days instead of one chart with two y-axes. */
export function ConsumptionCharts({ days }: { days: { date: string; kwh: number | null; occupancyPercent: number | null; avgOccupancy: number | null }[] }) {
  const { m, f } = useI18n();
  const label = (d: string) => f.dateShort(`${d}T12:00:00Z`);
  return (
    <div className={s.charts}>
      <div>
        <h3 className={s.chartTitle}>{m.energy.kwh}</h3>
        <BarChart ariaLabel={m.energy.kwh} valueLabel="kWh" data={days.map((d) => ({ label: label(d.date), v: d.kwh }))} formatY={(v) => f.number(Math.round(v))} />
      </div>
      <div>
        <h3 className={s.chartTitle}>{m.energy.occupancy}</h3>
        <BarChart
          ariaLabel={m.energy.occupancy}
          valueLabel="%"
          color="var(--series-3)"
          data={days.map((d) => ({ label: label(d.date), v: d.occupancyPercent, note: d.avgOccupancy === null ? undefined : `${d.avgOccupancy}` }))}
          formatY={(v) => `${f.number(Math.round(v))}%`}
        />
      </div>
    </div>
  );
}
