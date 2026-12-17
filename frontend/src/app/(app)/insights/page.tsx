import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { Notice, PageHeader, Panel, Tag, ui } from '@/components/ui';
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
  return (
    <>
      <PageHeader title={m.insights.title} lead={m.insights.lead} />
      <div className={s.stack}>
        <Notice tone="info">{fill(m.insights.method, { weeks: d.method.historyWeeks })}</Notice>
        {d.unavailable.length ? <Notice tone="warn">{fill(m.shared.sourceDown, { sources: d.unavailable.join(', ') })}</Notice> : null}
        <div className={s.colsEven}>
          {d.demand.map((x) => (
            <Panel key={x.label} title={`${m.insights.demand} · ${m.insights.series[x.label]}`} actions={<Tag tone={x.confidence === 'high' ? 'ok' : x.confidence === 'medium' ? 'info' : 'warn'}>{m.insights.confidence[x.confidence]}</Tag>}>
              <ForecastChart history={x.history} forecast={x.forecast} label={m.insights.series[x.label]} />
            </Panel>
          ))}
        </div>
        <div className={s.colsEven}>
          <Panel title={fill(m.insights.fixed, { from: f.date(`${d.fixedUtilisation.from}T12:00:00Z`), to: f.date(`${d.fixedUtilisation.to}T12:00:00Z`) })} description={m.insights.fixedLead}>
            <h3 className={s.itemTitle}>{m.insights.atRisk}</h3>
            {d.atRisk.length === 0 ? <p className={s.muted}>{m.insights.noRisk}</p> : d.atRisk.map((r) => (
              <div key={r.roomId} style={{ marginBlock: '0.5rem' }}>
                <div className={s.spread}><span>{r.buildingCode} {pick(locale, r.name, r.nameAr)}</span>{r.status !== 'available' ? <StatusTag value={r.status}>{m.shared.roomStatus[r.status as 'available']}</StatusTag> : null}</div>
                <Meter value={r.percent} label={r.name} />
              </div>
            ))}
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
        <form className={s.toolbar} method="get">
          <div>
            <label className={ui.label} htmlFor="in-w">{m.insights.weeks}</label>
            <input id="in-w" name="weeks" type="number" min={1} max={12} defaultValue={weeks} className={ui.input} style={{ maxWidth: 100 }} />
          </div>
          <button type="submit" className={`${ui.btn} ${ui.secondary}`} style={{ alignSelf: 'end' }}>{m.shared.apply}</button>
        </form>
      </div>
    </>
  );
}
