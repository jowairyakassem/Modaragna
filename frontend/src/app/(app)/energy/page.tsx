import type { Metadata } from 'next';
import Link from 'next/link';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { campusDate } from '@/lib/clock';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { PageHeader, Panel, ui } from '@/components/ui';
import { Recommendations, type Recommendation } from '@/components/energy/recommendations';
import { ThresholdsForm } from '@/components/energy/thresholds';
import { ConsumptionCharts } from '@/components/energy/consumption';
import { UploadReadings } from '@/components/energy/upload-readings';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Energy' };

type Building = { id: string; code: string; name: string; nameAr: string | null };

export default async function EnergyPage({ searchParams }: { searchParams: Promise<{ building?: string; days?: string }> }) {
  await requireRole('facility_manager');
  const sp = await searchParams;
  const { m, f, locale } = await getI18n();
  const days = sp.days === '30' ? 30 : 14;
  const [buildings, open, decided, thresholds, uploads] = await Promise.all([
    serverFetch<{ items: Building[] }>('campus', '/buildings'),
    serverFetch<{ items: Recommendation[] }>('energy', '/recommendations?status=open'),
    serverFetch<{ items: Recommendation[] }>('energy', '/recommendations?status=all'),
    serverFetch<{ thresholds: { lowPercent: number; highPercent: number; updatedAt: string; updatedByName: string | null } }>('energy', '/thresholds'),
    serverFetch<{ items: { id: string; buildingId: string; filename: string | null; accepted: number; rejected: number; uploadedAt: string }[] }>('energy', '/uploads'),
  ]);
  const building = buildings.items.find((b) => b.id === sp.building) ?? buildings.items[0];
  const to = campusDate();
  const from = campusDate(new Date(Date.now() - (days - 1) * 86_400_000));
  const comparison = building
    ? await serverFetch<{ days: { date: string; kwh: number | null; avgOccupancy: number | null; occupancyPercent: number | null }[] }>(
        'energy',
        `/comparison?buildingId=${building.id}&from=${from}&to=${to}`,
      )
    : { days: [] };
  const names = Object.fromEntries(buildings.items.map((b) => [b.id, `${b.code} · ${pick(locale, b.name, b.nameAr)}`]));
  const href = (b: string, d: number) => `/energy?building=${b}&days=${d}`;

  return (
    <>
      <PageHeader title={m.energy.title} lead={m.energy.lead} actions={<UploadReadings buildings={buildings.items.map((b) => ({ id: b.id, label: names[b.id]! }))} />} />
      <div className={s.stack}>
        <Recommendations open={open.items} history={decided.items.filter((r) => r.status !== 'open').slice(0, 8)} names={names} />
        {building ? (
          <Panel
            title={m.energy.consumption}
            description={m.energy.consumptionLead}
            actions={
              <div className={s.row}>
                <nav className={ui.segmented} aria-label={m.energy.pickBuilding} style={{ flexWrap: 'wrap' }}>
                  {buildings.items.map((b) => (
                    <Link key={b.id} href={href(b.id, days)} aria-current={b.id === building.id ? 'page' : undefined}>
                      {b.code}
                    </Link>
                  ))}
                </nav>
                <nav className={ui.segmented} aria-label={m.energy.range}>
                  {[14, 30].map((d) => (
                    <Link key={d} href={href(building.id, d)} aria-current={d === days ? 'page' : undefined}>
                      {fill(m.energy.days, { n: d })}
                    </Link>
                  ))}
                </nav>
              </div>
            }
          >
            <ConsumptionCharts days={comparison.days} />
          </Panel>
        ) : null}
        <div className={s.colsEven}>
          <Panel title={m.energy.thresholds} description={m.energy.thresholdsLead}>
            <ThresholdsForm initial={thresholds.thresholds} />
          </Panel>
          <Panel title={m.energy.uploads} flush>
            {uploads.items.length === 0 ? (
              <p className={s.muted} style={{ padding: '1rem 1.25rem' }}>{m.energy.noUploads}</p>
            ) : (
              <ul className={s.list}>
                {uploads.items.map((u) => (
                  <li key={u.id}>
                    <div className={s.spread}>
                      <span className={s.itemTitle} dir="auto">{u.filename ?? '—'}</span>
                      <span className={s.muted}>{f.dateTime(u.uploadedAt)}</span>
                    </div>
                    <div className={s.itemMeta}>
                      {names[u.buildingId] ?? ''} · {fill(m.energy.rows, { accepted: u.accepted, rejected: u.rejected })}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
