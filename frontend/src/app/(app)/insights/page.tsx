import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { ShieldCheck } from 'lucide-react';
import { Empty, Notice, PageHeader, Panel, Stat, Tag, ui } from '@/components/ui';
import { Meter, StatusTag } from '@/components/ops/bits';
import { ForecastChart } from '@/components/ops/forecast-chart';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Forecasts' };

type Row = { roomId: string; name: string; nameAr: string | null; buildingCode: string; capacity: number; status: string; percent: number | null };
type Forecast = {
  unavailable: string[];
  method: { historyWeeks: number; weeksAhead: number };
  demand: { label: 'all' | 'classroom' | 'laboratory'; history: { week: string; n: number }[]; forecast: number[]; slope: number; r2: number | null; confidence: 'low' | 'medium' | 'high' }[];
  fixedUtilisation: { rows: Row[]; from: string; to: string };
  atRisk: Row[];
  sizes: { min: number; max: number | null; rooms: number; requests: number }[];
};

export default async function InsightsPage({ searchParams }: { searchParams: Promise<{ weeks?: string }> }) {
  await requireRole('administrator');
  const { m, f, locale } = await getI18n();
  const sp = await searchParams;
  const weeks = Math.min(12, Math.max(1, Number(sp.weeks) || 4));
  const d = await serverFetch<Forecast>('report', `/insights/forecast?weeks=${weeks}`);
  const DemandPanel = ({ x }: { x: Forecast['demand'][number] }) => (
    <Panel title={`${m.insights.demand} · ${m.insights.series[x.label]}`} actions={<Tag tone={x.confidence === 'high' ? 'ok' : x.confidence === 'medium' ? 'info' : 'warn'}>{m.insights.confidence[x.confidence]}</Tag>}>
      <ForecastChart history={x.history} forecast={x.forecast} label={m.insights.series[x.label]} />
    </Panel>
  );
  return (
    <>
      <PageHeader
        title={m.insights.title}
        lead={m.insights.lead}
        actions={
          <form method="get" className={s.filterActions}>
            <label className={ui.label} htmlFor="in-w" style={{ margin: 0 }}>{m.insights.weeks}</label>
            <select id="in-w" name="weeks" defaultValue={String(weeks)} className={ui.input} style={{ width: 'auto' }}>
              {[1, 2, 4, 6, 8, 12].map((w) => <option key={w} value={w}>{w}</option>)}
            </select>
            <button type="submit" className={`${ui.btn} ${ui.secondary}`}>{m.shared.apply}</button>
          </form>
        }
      />
      <div className={s.stack}>
        <Notice tone="info">{fill(m.insights.method, { weeks: d.method.historyWeeks })}</Notice>
        {d.unavailable.length ? <Notice tone="warn">{fill(m.shared.sourceDown, { sources: d.unavailable.join(', ') })}</Notice> : null}
        {d.demand.filter((x) => x.label === 'all').map((x) => (
          <div key={x.label} className={s.cols}>
            <DemandPanel x={x} />
            <div className={s.kpis} style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', alignContent: 'start' }}>
              <Stat label={m.insights.lastWeek} value={f.number(x.history.at(-1)?.n ?? 0)} />
              <Stat label={m.insights.nextWeek} value={f.number(x.forecast[0] ?? 0)} note={x.forecast.length > 1 ? `${fill(m.insights.inWeeks, { n: x.forecast.length })}: ${f.number(x.forecast.at(-1)!)}` : undefined} />
              <Stat label={m.insights.trend} value={`${x.slope > 0 ? '+' : ''}${f.number(x.slope)}`} note={fill(m.insights.perWeek, { n: '' }).trim()} />
              <Stat label={m.insights.fit} value={x.r2 === null ? '—' : f.number(x.r2)} note={m.insights.fitNote} />
            </div>
          </div>
        ))}
        <div className={s.colsEven}>
          {d.demand.filter((x) => x.label !== 'all').map((x) => <DemandPanel key={x.label} x={x} />)}
        </div>
        <div className={s.colsEven}>
          <Panel title={fill(m.insights.fixed, { from: f.date(`${d.fixedUtilisation.from}T12:00:00Z`), to: f.date(`${d.fixedUtilisation.to}T12:00:00Z`) })} description={m.insights.fixedLead}>
            <h3 className={s.sectionTitle}>{m.insights.atRisk}</h3>
            {d.atRisk.length === 0 ? <Empty icon={<ShieldCheck size={20} />} title={m.insights.noRisk} /> : (
              <ol className={s.rank}>
                {d.atRisk.map((r) => (
                  <li key={r.roomId}>
                    <div className={s.rankHead}><span className={s.rankName}>{r.buildingCode} {pick(locale, r.name, r.nameAr)}</span>{r.status !== 'available' ? <StatusTag value={r.status}>{m.shared.roomStatus[r.status as 'available']}</StatusTag> : null}</div>
                    <Meter value={r.percent} label={r.name} />
                  </li>
                ))}
              </ol>
            )}
          </Panel>
          <Panel title={m.insights.sizes} description={m.insights.sizesLead} flush>
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead><tr><th>{m.insights.size}</th><th>{m.insights.roomsThatFit}</th><th>{m.insights.requestsOfSize}</th></tr></thead>
                <tbody>
                  {d.sizes.map((x) => (
                    <tr key={x.min}><td>{x.max ? `${x.min}–${x.max}` : `${x.min}+`}</td><td>{x.rooms}</td><td>{x.requests}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
