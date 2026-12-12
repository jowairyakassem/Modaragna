import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, tryServerFetch } from '@/lib/api-server';
import { campusDate } from '@/lib/clock';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import type { TwinArea, TwinBuilding } from '@/lib/types';
import { PageHeader, Panel, Stat, ui } from '@/components/ui';
import { TwinView } from '@/components/twin/twin-view';
import { AutoRefresh } from '@/components/auto-refresh';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Campus twin' };

type Util = { threshold: number; items: { areaId: string; name: string; nameAr: string | null; buildingId: string; capacity: number; avg: number | null; peak: number | null; percent: number | null; underused: boolean }[] };

export default async function TwinPage({ searchParams }: { searchParams: Promise<{ building?: string }> }) {
  await requireRole('administrator', 'facility_manager');
  const sp = await searchParams;
  const { m, f, locale } = await getI18n();
  const to = campusDate();
  const from = campusDate(new Date(Date.now() - 13 * 86_400_000));
  const [map, util, acc] = await Promise.all([
    serverFetch<{ buildings: TwinBuilding[]; areas: TwinArea[]; generatedAt: string }>('twin', '/map'),
    tryServerFetch<Util>('twin', `/utilization?from=${from}&to=${to}`),
    tryServerFetch<{ overallAreaErrorPercent: number | null; samples: number }>('prediction', '/accuracy'),
  ]);
  const counted = map.areas.filter((a) => a.count !== null);
  const people = counted.reduce((a, x) => a + (x.count ?? 0), 0);
  const capacity = counted.reduce((a, x) => a + x.capacity, 0);
  const busy = map.areas.filter((a) => a.status === 'near_full' || a.status === 'full').length;
  const unavailable = map.areas.filter((a) => a.status === 'unavailable').length;
  const predicted = map.areas.reduce((a, x) => a + (x.prediction?.predicted ?? 0), 0);
  const buildingName = new Map(map.buildings.map((b) => [b.id, b.code]));
  const underused = util?.items.filter((x) => x.underused) ?? [];

  return (
    <>
      <AutoRefresh seconds={60} />
      <PageHeader title={m.twin.title} lead={m.twin.lead} />
      <div className={s.stack}>
        <div className={s.kpis}>
          <Stat label={m.twin.campusNow} value={f.number(people)} note={fill(m.twin.ofCapacity, { capacity: f.number(capacity) })} />
          <Stat label={m.twin.busyAreas} value={busy} note={m.twin.busyNote} />
          <Stat label={m.twin.unavailableAreas} value={unavailable} note={m.twin.unavailableNote} />
          <Stat label={m.twin.nextHour} value={f.number(Math.round(predicted))} note={m.twin.nextHourNote} />
        </div>
        <TwinView buildings={map.buildings} areas={map.areas} initial={sp.building ?? null} generatedAt={map.generatedAt} />
        <div className={s.colsEven}>
          <Panel title={m.twin.underused} description={fill(m.twin.underusedLead, { threshold: util?.threshold ?? 30 })} flush>
            {underused.length === 0 ? (
              <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>
                {m.twin.noUnderused}
              </p>
            ) : (
              <div className={ui.tableWrap} tabIndex={0}>
                <table className={ui.table}>
                  <thead>
                    <tr>
                      <th>{m.twin.area}</th>
                      <th className={ui.num}>{m.twin.average}</th>
                      <th className={ui.num}>{m.twin.peak}</th>
                      <th className={ui.num}>{m.common.capacity}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {underused.map((x) => (
                      <tr key={x.areaId}>
                        <td>
                          <div className={ui.cellMain}>{pick(locale, x.name, x.nameAr)}</div>
                          <div className={ui.cellSub}>{buildingName.get(x.buildingId)}</div>
                        </td>
                        <td className={ui.num}>
                          {x.avg} <span className={ui.cellSub}>({x.percent}%)</span>
                        </td>
                        <td className={ui.num}>{x.peak}</td>
                        <td className={ui.num}>{x.capacity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <Panel title={m.twin.accuracy}>
            {acc?.overallAreaErrorPercent == null ? (
              <p className={s.muted}>{m.twin.noAccuracy}</p>
            ) : (
              <Stat
                label={m.twin.accuracyTarget}
                value={`${f.number(acc.overallAreaErrorPercent)}%`}
                note={fill(m.twin.accuracyValue, { value: f.number(acc.overallAreaErrorPercent) })}
              />
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
