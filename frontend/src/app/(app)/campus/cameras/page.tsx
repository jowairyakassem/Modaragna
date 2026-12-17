import type { Metadata } from 'next';
import { CircleCheck, CircleSlash, WifiOff } from 'lucide-react';
import { OFFLINE_ALERT_MINUTES } from '@modaragna/contracts';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { AutoRefresh } from '@/components/auto-refresh';
import { Empty, Notice, PageHeader, Panel, Stat, Tag, ui } from '@/components/ui';
import { CameraActions, RegisterCamera } from '@/components/admin/cameras';
import s from '../../pages.module.css';

export const metadata: Metadata = { title: 'Cameras' };

type Cam = {
  id: string;
  label: string;
  purpose: 'occupancy' | 'attendance';
  active: boolean;
  spaceName: string;
  spaceNameAr: string | null;
  buildingCode: string;
  health: { online: boolean | null; lastSeenAt: string | null; offlineSince: string | null };
};

export default async function CamerasPage() {
  await requireRole('administrator', 'it_administrator');
  const { m, f, locale } = await getI18n();
  const [cams, spaces, sim] = await Promise.all([
    serverFetch<{ items: Cam[]; healthAvailable: boolean }>('campus', '/cameras'),
    serverFetch<{ items: { id: string; name: string; nameAr: string | null; kind: 'classroom' | 'laboratory' | 'shared_area'; buildingCode: string }[] }>('campus', '/spaces'),
    serverFetch<{ items: { cameraId: string; online: boolean }[] }>('externals', '/sim/cameras').catch(() => null),
  ]);
  const simById = new Map((sim?.items ?? []).map((x) => [x.cameraId, x.online]));
  const watched = cams.items.filter((c) => c.active && c.health.online !== null);
  const online = watched.filter((c) => c.health.online).length;
  return (
    <>
      <AutoRefresh seconds={30} />
      <PageHeader title={m.cameras.title} lead={m.cameras.lead} actions={<RegisterCamera spaces={spaces.items} />} />
      <div className={s.stack}>
        {!cams.healthAvailable ? <Notice tone="warn">{m.cameras.healthUnavailable}</Notice> : null}
        <div className={s.kpis}>
          <Stat label={m.cameras.total} value={f.number(cams.items.length)} />
          <Stat label={m.cameras.online} value={f.number(online)} />
          <Stat label={m.cameras.offline} value={f.number(watched.length - online)} />
        </div>
        {sim ? <Notice tone="info">{fill(m.cameras.simLead, { minutes: OFFLINE_ALERT_MINUTES })}</Notice> : null}
        <Panel flush>
          {cams.items.length === 0 ? (
            <Empty title={m.cameras.empty} />
          ) : (
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th>{m.cameras.camera}</th>
                    <th>{m.cameras.location}</th>
                    <th>{m.cameras.health}</th>
                    <th><span className="visually-hidden">{m.common.edit}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {cams.items.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <span className={ui.cellMain} dir="ltr">{c.label}</span>
                        <span className={ui.cellSub}>{m.cameras[`purpose_${c.purpose}`]}</span>
                      </td>
                      <td>
                        <span className={ui.cellMain}>{pick(locale, c.spaceName, c.spaceNameAr)}</span>
                        <span className={ui.cellSub}>{c.buildingCode}</span>
                      </td>
                      <td>
                        {!c.active ? (
                          <Tag icon={<CircleSlash size={12} aria-hidden />}>{m.cameras.disabled}</Tag>
                        ) : c.health.online === null ? (
                          <span className={s.muted}>{m.cameras.notCounted}</span>
                        ) : c.health.online ? (
                          <>
                            <Tag tone="ok" icon={<CircleCheck size={12} aria-hidden />}>{m.status.online}</Tag>
                            <span className={ui.cellSub}>{c.health.lastSeenAt ? fill(m.cameras.lastSeen, { time: f.time(c.health.lastSeenAt) }) : m.cameras.noFrames}</span>
                          </>
                        ) : (
                          <>
                            <Tag tone="bad" icon={<WifiOff size={12} aria-hidden />}>{m.status.offline}</Tag>
                            <span className={ui.cellSub}>{c.health.offlineSince ? fill(m.cameras.offlineSince, { time: f.dateTime(c.health.offlineSince) }) : m.cameras.noFrames}</span>
                          </>
                        )}
                      </td>
                      <td>
                        <CameraActions camera={c} simOnline={sim ? (simById.get(c.id) ?? null) : null} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
