import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, ServiceError } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import type { TwinArea, TwinBuilding } from '@/lib/types';
import { PageHeader, Panel, Stat, ui } from '@/components/ui';
import { StatusTag } from '@/components/twin/status';
import { HistoryChart } from '@/components/twin/history-chart';
import { AutoRefresh } from '@/components/auto-refresh';
import s from '../../pages.module.css';

export const metadata: Metadata = { title: 'Building' };

const RANGES = { day: 0, week: 7, month: 30 } as const;
type Range = keyof typeof RANGES;

function startOfCampusDay(t = new Date()) {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(t);
  return new Date(`${d}T00:00:00+02:00`);
}

export default async function BuildingPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ range?: string; area?: string }> }) {
  await requireRole('administrator', 'facility_manager');
  const { id } = await params;
  const sp = await searchParams;
  const range: Range = sp.range === 'week' || sp.range === 'month' ? sp.range : 'day';
  const { m, f, locale } = await getI18n();
  let data: { building: TwinBuilding; areas: TwinArea[]; generatedAt: string };
  try {
    data = await serverFetch('twin', `/buildings/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e instanceof ServiceError && [400, 404].includes(e.status)) notFound();
    throw e;
  }
  const { building: b, areas } = data;
  const area = areas.find((a) => a.areaId === sp.area);
  const from = range === 'day' ? startOfCampusDay() : new Date(Date.now() - RANGES[range] * 86_400_000);
  const to = new Date();
  const q = `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`;
  const hist = await serverFetch<{ bucket: string; points: { t: string; avg: number; max: number }[] }>(
    'occupancy',
    area ? `/areas/${area.areaId}/history?${q}` : `/buildings/${b.id}/history?${q}`,
  );
  const cap = area ? area.capacity : b.capacity;
  const link = (r: Range, a?: string) => `/twin/${b.id}?range=${r}${a ? `&area=${a}` : ''}`;

  return (
    <>
      <AutoRefresh seconds={60} />
      <Link href={`/twin?building=${b.id}`} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginBlockEnd: '0.75rem', fontSize: 'var(--step--1)' }}>
        <ArrowLeft size={14} aria-hidden className="flip-rtl" />
        {m.twin.title}
      </Link>
      <PageHeader title={pick(locale, b.name, b.nameAr)} lead={`${b.code} · ${fill(m.twin.refreshed, { time: f.time(data.generatedAt) })}`} actions={<StatusTag status={b.status} />} />
      <div className={s.stack}>
        <div className={s.kpis}>
          <Stat label={m.twin.now} value={b.count ?? '—'} note={fill(m.twin.ofCapacity, { capacity: b.capacity })} />
          <Stat label={m.common.capacity} value={b.percent === null ? '—' : `${b.percent}%`} />
          <Stat
            label={m.twin.forecast}
            value={b.prediction ? b.prediction.predicted : '—'}
            note={b.prediction ? `${b.prediction.percent}%${b.prediction.lowConfidence ? ` · ${m.status.lowConfidence}` : ''}` : undefined}
          />
        </div>
        <Panel
          title={`${m.twin.history}${area ? ` · ${pick(locale, area.name, area.nameAr)}` : ''}`}
          actions={
            <nav className={ui.segmented} aria-label={m.twin.history}>
              {(Object.keys(RANGES) as Range[]).map((r) => (
                <Link key={r} href={link(r, area?.areaId)} aria-current={range === r ? 'page' : undefined}>
                  {m.twin[`range_${r}`]}
                </Link>
              ))}
            </nav>
          }
        >
          <HistoryChart points={hist.points} capacity={cap} range={range} />
        </Panel>
        <Panel title={m.twin.areas} flush>
          <div className={ui.tableWrap} tabIndex={0}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>{m.twin.area}</th>
                  <th>{m.common.status}</th>
                  <th className={ui.num}>{m.twin.now}</th>
                  <th className={ui.num}>{m.twin.forecast}</th>
                  <th className={ui.num}>{m.common.capacity}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={5}>
                    <Link href={link(range)} aria-current={!area ? 'true' : undefined} className={ui.cellMain}>
                      {b.code} · {m.common.all}
                    </Link>
                  </td>
                </tr>
                {areas.map((a) => (
                  <tr key={a.areaId}>
                    <td>
                      <Link href={link(range, a.areaId)} className={ui.cellMain} aria-current={area?.areaId === a.areaId ? 'true' : undefined}>
                        {pick(locale, a.name, a.nameAr)}
                      </Link>
                      <div className={ui.cellSub}>{fill(m.twin.floor, { n: a.floor })}</div>
                    </td>
                    <td>
                      <StatusTag status={a.status} />
                    </td>
                    <td className={ui.num}>{a.count ?? '—'}</td>
                    <td className={ui.num}>
                      {a.prediction ? a.prediction.predicted : '—'}
                      {a.prediction?.lowConfidence ? <div className={ui.cellSub}>{m.status.lowConfidence}</div> : null}
                    </td>
                    <td className={ui.num}>{a.capacity}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </>
  );
}
