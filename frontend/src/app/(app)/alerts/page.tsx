import type { Metadata } from 'next';
import Link from 'next/link';
import { ALERT_KINDS, SEVERITIES } from '@modaragna/contracts';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { Empty, PageHeader, Panel, Select, Stat, Tag, ui } from '@/components/ui';
import { StatusTag } from '@/components/ops/bits';
import { AutoRefresh } from '@/components/auto-refresh';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Security alerts' };

export type Alert = {
  id: string; kind: string; severity: string; status: string; title: string; userName: string | null; spaceName: string | null; buildingName: string | null;
  source: string | null; occurrences: number; createdAt: string; lastSeenAt: string; reason: string | null; detail: Record<string, unknown>;
};
const STATUSES = ['open', 'all', 'new', 'acknowledged', 'investigating', 'resolved', 'dismissed'] as const;

export default async function AlertsPage({ searchParams }: { searchParams: Promise<{ status?: string; severity?: string; kind?: string }> }) {
  const me = await requireRole('administrator', 'it_administrator');
  const { m, f } = await getI18n();
  const sp = await searchParams;
  const q = new URLSearchParams();
  q.set('status', STATUSES.includes(sp.status as never) ? sp.status! : 'open');
  if (SEVERITIES.includes(sp.severity as never)) q.set('severity', sp.severity!);
  if (ALERT_KINDS.includes(sp.kind as never)) q.set('kind', sp.kind!);
  const d = await serverFetch<{ items: Alert[]; counts: { new: number; inProgress: number; urgent: number } }>('access', `/alerts?${q}`);
  return (
    <>
      <AutoRefresh seconds={30} />
      <PageHeader title={m.alerts.title} lead={m.alerts.lead} />
      <div className={s.stack}>
        {me.role === 'administrator' ? <p className={s.muted}>{m.alerts.readOnly}</p> : null}
        <div className={s.kpis}>
          <Stat label={m.alerts.counts.new} value={d.counts.new} />
          <Stat label={m.alerts.counts.inProgress} value={d.counts.inProgress} />
          <Stat label={m.alerts.counts.urgent} value={d.counts.urgent} />
        </div>
        <form className={s.toolbar} method="get" style={{ marginBlockEnd: 0 }}>
          <div>
            <label className={ui.label} htmlFor="al-s">{m.alerts.filterStatus}</label>
            <Select id="al-s" name="status" defaultValue={q.get('status')!}>
              {STATUSES.map((x) => <option key={x} value={x}>{x === 'open' ? m.alerts.open : x === 'all' ? m.alerts.all : m.alerts.status[x]}</option>)}
            </Select>
          </div>
          <div>
            <label className={ui.label} htmlFor="al-sev">{m.alerts.severity}</label>
            <Select id="al-sev" name="severity" defaultValue={sp.severity ?? ''}>
              <option value="">{m.shared.any}</option>
              {SEVERITIES.map((x) => <option key={x} value={x}>{m.shared.severities[x]}</option>)}
            </Select>
          </div>
          <div>
            <label className={ui.label} htmlFor="al-k">{m.alerts.kind}</label>
            <Select id="al-k" name="kind" defaultValue={sp.kind ?? ''}>
              <option value="">{m.shared.any}</option>
              {ALERT_KINDS.map((x) => <option key={x} value={x}>{m.alerts.kinds[x]}</option>)}
            </Select>
          </div>
          <button type="submit" className={`${ui.btn} ${ui.secondary}`} style={{ alignSelf: 'end' }}>{m.shared.apply}</button>
        </form>
        <Panel flush>
          {d.items.length === 0 ? <Empty title={m.alerts.empty} /> : (
            <ul className={s.list}>
              {d.items.map((a) => (
                <li key={a.id}>
                  <div className={s.spread}>
                    <Link href={`/alerts/${a.id}`} className={s.itemTitle}>{m.alerts.kinds[a.kind as keyof typeof m.alerts.kinds] ?? a.kind}</Link>
                    <span className={s.row}>
                      <StatusTag value={a.severity}>{m.shared.severities[a.severity as keyof typeof m.shared.severities]}</StatusTag>
                      <StatusTag value={a.status}>{m.alerts.status[a.status as keyof typeof m.alerts.status]}</StatusTag>
                    </span>
                  </div>
                  <div className={s.itemMeta}>
                    {[a.userName, a.spaceName, a.buildingName].filter(Boolean).join(' · ')} · {f.relative(a.lastSeenAt)}
                    {a.occurrences > 1 ? ` · ${fill(m.alerts.occurrences, { n: a.occurrences })}` : ''}
                    {a.source === 'simulated' ? <> · <Tag>{m.shared.simulated}</Tag></> : a.source === 'verified_hardware' ? <> · <Tag tone="info">{m.shared.verified}</Tag></> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
