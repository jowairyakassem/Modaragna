import type { Metadata } from 'next';
import Link from 'next/link';
import { Camera } from 'lucide-react';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { Empty, PageHeader, Panel, ui } from '@/components/ui';
import { BuildingDialog, DeleteSpace, SpaceDialog, type BuildingRow, type SpaceRow } from '@/components/admin/campus-forms';
import { DeleteBuilding } from '@/components/admin/delete-building';
import s from '../pages.module.css';
import c from './campus.module.css';

export const metadata: Metadata = { title: 'Buildings and rooms' };

type Building = BuildingRow & { spaceCount: number; sharedAreaCount: number; sharedCapacity: number };

export default async function CampusAdminPage({ searchParams }: { searchParams: Promise<{ building?: string }> }) {
  await requireRole('administrator', 'it_administrator');
  const sp = await searchParams;
  const { m, f, locale } = await getI18n();
  const { items: buildings } = await serverFetch<{ items: Building[] }>('campus', '/buildings');
  const selected = buildings.find((b) => b.id === sp.building) ?? buildings[0];
  const detail = selected ? await serverFetch<{ building: BuildingRow; spaces: SpaceRow[] }>('campus', `/buildings/${selected.id}`) : null;
  return (
    <>
      <PageHeader title={m.campusAdmin.title} lead={m.campusAdmin.lead} actions={<BuildingDialog />} />
      {buildings.length === 0 ? (
        <Panel>
          <Empty title={m.campusAdmin.noBuildings} />
        </Panel>
      ) : (
        <div className={c.layout}>
          <Panel title={m.campusAdmin.buildings} flush>
            <ul className={c.buildings}>
              {buildings.map((b) => (
                <li key={b.id}>
                  <Link href={`/campus?building=${b.id}`} aria-current={b.id === selected?.id ? 'page' : undefined} className={c.building}>
                    <span className={c.code}>{b.code}</span>
                    <span>
                      <span className={s.itemTitle}>{pick(locale, b.name, b.nameAr)}</span>
                      <span className={s.itemMeta}>{fill(m.campusAdmin.spaces, { count: f.number(b.spaceCount) })}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
          {detail && selected ? (
            <Panel
              title={fill(m.campusAdmin.spacesOf, { building: pick(locale, detail.building.name, detail.building.nameAr) })}
              actions={
                <>
                  <BuildingDialog building={detail.building} />
                  {selected.spaceCount === 0 ? <DeleteBuilding id={selected.id} name={selected.name} /> : null}
                  <SpaceDialog buildingId={selected.id} />
                </>
              }
              flush
            >
              {detail.spaces.length === 0 ? (
                <Empty title={m.campusAdmin.noSpaces} />
              ) : (
                <div className={ui.tableWrap} tabIndex={0}>
                  <table className={ui.table}>
                    <thead>
                      <tr>
                        <th>{m.campusAdmin.name}</th>
                        <th>{m.campusAdmin.kind}</th>
                        <th className={ui.num}>{m.campusAdmin.floor}</th>
                        <th className={ui.num}>{m.campusAdmin.capacity}</th>
                        <th className={ui.num}>{m.campusAdmin.cameras}</th>
                        <th><span className="visually-hidden">{m.common.edit}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.spaces.map((x) => (
                        <tr key={x.id}>
                          <td>
                            <span className={ui.cellMain}>{pick(locale, x.name, x.nameAr)}</span>
                            {x.kind === 'shared_area' && x.areaType ? <span className={ui.cellSub}>{m.campusAdmin[`area_${x.areaType}`]}</span> : null}
                          </td>
                          <td>{m.campusAdmin[`kind_${x.kind}`]}</td>
                          <td className={ui.num}>{f.number(x.floor)}</td>
                          <td className={ui.num}>{f.number(x.capacity)}</td>
                          <td className={ui.num}>
                            {x.cameraCount ? (
                              <Link href="/campus/cameras" className={c.cams}>
                                <Camera size={14} aria-hidden />
                                {f.number(x.cameraCount)}
                              </Link>
                            ) : (
                              <span className={s.muted}>0</span>
                            )}
                          </td>
                          <td>
                            <div className={c.rowActions}>
                              <SpaceDialog buildingId={selected.id} space={x} />
                              <DeleteSpace space={x} />
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          ) : null}
        </div>
      )}
    </>
  );
}
