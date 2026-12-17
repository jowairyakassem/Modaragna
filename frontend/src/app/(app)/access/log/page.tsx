import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { Empty, PageHeader, Panel, Select, Tag, ui } from '@/components/ui';
import { StatusTag } from '@/components/ops/bits';
import s from '../../pages.module.css';

export const metadata: Metadata = { title: 'Access log' };

type Attempt = { id: number; at: string; userName: string; role: string; spaceName: string; buildingName: string; decision: string; reason: string; source: 'simulated' | 'verified_hardware'; doorAction: string; physicalResult: string | null };

export default async function AccessLogPage({ searchParams }: { searchParams: Promise<{ source?: string; decision?: string }> }) {
  await requireRole('administrator', 'it_administrator');
  const { m, f } = await getI18n();
  const sp = await searchParams;
  const q = new URLSearchParams({ limit: '200' });
  if (sp.source === 'simulated' || sp.source === 'verified_hardware') q.set('source', sp.source);
  if (sp.decision === 'granted' || sp.decision === 'denied') q.set('decision', sp.decision);
  const d = await serverFetch<{ items: Attempt[] }>('access', `/attempts?${q}`);
  return (
    <>
      <PageHeader title={m.access.log.title} lead={m.access.log.lead} />
      <form className={s.toolbar} method="get">
        <div>
          <label className={ui.label} htmlFor="l-src">{m.access.log.source}</label>
          <Select id="l-src" name="source" defaultValue={sp.source ?? ''}>
            <option value="">{m.shared.any}</option>
            <option value="simulated">{m.shared.simulated}</option>
            <option value="verified_hardware">{m.shared.verified}</option>
          </Select>
        </div>
        <div>
          <label className={ui.label} htmlFor="l-dec">{m.access.log.decision}</label>
          <Select id="l-dec" name="decision" defaultValue={sp.decision ?? ''}>
            <option value="">{m.shared.any}</option>
            <option value="granted">{m.access.log.granted}</option>
            <option value="denied">{m.access.log.denied}</option>
          </Select>
        </div>
        <button type="submit" className={`${ui.btn} ${ui.secondary}`} style={{ alignSelf: 'end' }}>{m.shared.apply}</button>
      </form>
      <Panel flush>
        {d.items.length === 0 ? <Empty title={m.access.log.empty} /> : (
          <div className={ui.tableWrap} tabIndex={0}>
            <table className={ui.table}>
              <thead><tr><th>{m.shared.when}</th><th>{m.shared.person}</th><th>{m.shared.lab}</th><th>{m.access.log.decision}</th><th>{m.access.log.door}</th><th>{m.access.log.source}</th></tr></thead>
              <tbody>
                {d.items.map((a) => (
                  <tr key={a.id}>
                    <td>{f.dateTime(a.at)}</td>
                    <td>{a.userName}<span className={ui.cellSub}>{m.roles[a.role as keyof typeof m.roles] ?? a.role}</span></td>
                    <td>{a.spaceName}<span className={ui.cellSub}>{a.buildingName}</span></td>
                    <td><StatusTag value={a.decision}>{a.decision === 'granted' ? m.access.log.granted : m.access.log.denied}</StatusTag><span className={ui.cellSub}>{m.access.reasons[a.reason as keyof typeof m.access.reasons] ?? a.reason}</span></td>
                    <td>{a.doorAction === 'unlock' ? m.access.log.unlock : m.access.log.keepLocked}{a.physicalResult ? <span className={ui.cellSub}>{m.access.log.physical}: {m.access.log[a.physicalResult as 'opened' | 'stayed_locked']}</span> : null}</td>
                    <td><Tag tone={a.source === 'simulated' ? 'neutral' : 'info'}>{a.source === 'simulated' ? m.shared.simulated : m.shared.verified}</Tag></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
