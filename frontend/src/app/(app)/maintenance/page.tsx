import type { Metadata } from 'next';
import { can } from '@modaragna/contracts';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { pick } from '@/lib/pick';
import type { Space } from '@/lib/ops-types';
import { Empty, PageHeader, Panel, Select, Tag, ui } from '@/components/ui';
import { StatusTag } from '@/components/ops/bits';
import { MaintenanceReport, MaintenanceUpdate } from '@/components/ops/maintenance';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Maintenance' };

type Ticket = {
  id: string; spaceId: string; spaceName: string; spaceNameAr: string | null; buildingCode: string; category: string; severity: string; status: string; title: string;
  description: string | null; makesUnavailable: boolean; reportedRole: string; resolution: string | null; createdAt: string; resolvedAt: string | null; spaceStatus: string;
};
const STATUSES = ['active', 'all', 'open', 'in_progress', 'resolved', 'cancelled'] as const;

export default async function MaintenancePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const me = await requireRole('instructor', 'teaching_assistant', 'administrator', 'it_administrator');
  const { m, f, locale } = await getI18n();
  const sp = await searchParams;
  const status = STATUSES.includes(sp.status as never) ? sp.status! : 'active';
  const manage = can(me.role, 'maintenance.manage');
  const [tickets, spaces] = await Promise.all([
    serverFetch<{ items: Ticket[] }>('campus', `/maintenance?status=${status}`),
    serverFetch<{ items: Space[] }>('campus', '/spaces?kind=teaching'),
  ]);
  return (
    <>
      <PageHeader title={m.maint.title} lead={m.maint.lead} actions={<MaintenanceReport rooms={spaces.items.map((r) => ({ id: r.id, name: `${r.buildingCode} ${pick(locale, r.name, r.nameAr)}` }))} canBlock={manage} />} />
      <div className={s.stack}>
        {!manage ? <p className={s.muted}>{m.maint.mine}</p> : null}
        <form className={s.toolbar} method="get" style={{ marginBlockEnd: 0 }}>
          <div>
            <label className={ui.label} htmlFor="mt-s">{m.shared.status}</label>
            <Select id="mt-s" name="status" defaultValue={status}>
              {STATUSES.map((x) => <option key={x} value={x}>{x === 'active' ? m.req.open : x === 'all' ? m.req.all : m.maint.status[x]}</option>)}
            </Select>
          </div>
          <button type="submit" className={`${ui.btn} ${ui.secondary}`} style={{ alignSelf: 'end' }}>{m.shared.apply}</button>
        </form>
        <Panel flush>
          {tickets.items.length === 0 ? <Empty title={m.maint.empty} /> : (
            <ul className={s.list}>
              {tickets.items.map((t) => (
                <li key={t.id}>
                  <div className={s.spread}>
                    <span className={s.itemTitle}>{t.title}</span>
                    <span className={s.row}>
                      <StatusTag value={t.severity}>{m.shared.severities[t.severity as keyof typeof m.shared.severities]}</StatusTag>
                      <StatusTag value={t.status}>{m.maint.status[t.status as keyof typeof m.maint.status]}</StatusTag>
                    </span>
                  </div>
                  <div className={s.itemMeta}>
                    {t.buildingCode} {pick(locale, t.spaceName, t.spaceNameAr)} · {m.maint.categories[t.category as keyof typeof m.maint.categories]} · {f.relative(t.createdAt)}
                    {t.makesUnavailable && (t.status === 'open' || t.status === 'in_progress') ? <> · <Tag tone="bad">{m.maint.blocking}</Tag></> : null}
                  </div>
                  {t.description ? <p style={{ margin: '0.25rem 0 0' }}>{t.description}</p> : null}
                  {t.resolution ? <p className={s.muted} style={{ margin: '0.25rem 0 0' }}>{m.maint.resolution}: {t.resolution}</p> : null}
                  {manage && (t.status === 'open' || t.status === 'in_progress') ? <MaintenanceUpdate id={t.id} status={t.status} /> : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
