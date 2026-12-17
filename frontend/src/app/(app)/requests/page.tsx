import type { Metadata } from 'next';
import Link from 'next/link';
import { can } from '@modaragna/contracts';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import type { RoomRequest } from '@/lib/ops-types';
import { ButtonLink, Empty, PageHeader, Panel, Select, Tag, ui } from '@/components/ui';
import { StatusTag } from '@/components/ops/bits';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Room requests' };
const STATUSES = ['open', 'all', 'pending', 'needs_attention', 'alternative_suggested', 'approved', 'rejected', 'cancelled'] as const;

export default async function RequestsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const me = await requireRole('instructor', 'teaching_assistant', 'administrator', 'it_administrator');
  const { m, f } = await getI18n();
  const sp = await searchParams;
  const staff = can(me.role, 'rooms.review') || can(me.role, 'rooms.read_all');
  const status = STATUSES.includes(sp.status as never) ? sp.status! : staff ? 'open' : 'all';
  const data = await serverFetch<{ items: RoomRequest[] }>('allocation', `/requests?status=${status}`);
  const canRequest = can(me.role, 'rooms.request');
  return (
    <>
      <PageHeader
        title={m.req.title}
        lead={staff ? m.req.leadStaff : m.req.leadOwn}
        actions={
          <>
            {can(me.role, 'priority.configure') ? <ButtonLink href="/requests/rules">{m.req.rules}</ButtonLink> : null}
            {canRequest ? <ButtonLink href="/requests/new" variant="primary">{m.req.new}</ButtonLink> : null}
          </>
        }
      />
      <form className={s.toolbar} method="get">
        <div>
          <label className={ui.label} htmlFor="r-status">{m.req.filterStatus}</label>
          <Select id="r-status" name="status" defaultValue={status}>
            {STATUSES.map((x) => <option key={x} value={x}>{x === 'open' ? m.req.open : x === 'all' ? m.req.all : m.req.status[x]}</option>)}
          </Select>
        </div>
        <button type="submit" className={`${ui.btn} ${ui.secondary}`} style={{ alignSelf: 'end' }}>{m.shared.apply}</button>
      </form>
      <Panel flush>
        {data.items.length === 0 ? <Empty title={m.req.empty} /> : (
          <div className={ui.tableWrap} tabIndex={0}>
            <table className={ui.table}>
              <thead>
                <tr>
                  {staff ? <th>{m.req.col.requester}</th> : null}
                  <th>{m.req.col.kind}</th><th>{m.req.col.when}</th><th>{m.req.col.students}</th><th>{m.req.col.score}</th><th>{m.req.col.status}</th><th>{m.req.col.submitted}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    {staff ? <td><Link href={`/requests/${r.id}`} className={ui.cellMain}>{r.requesterName}</Link><span className={ui.cellSub}>{m.roles[r.requesterRole as keyof typeof m.roles]}</span></td> : null}
                    <td>
                      <Link href={`/requests/${r.id}`} className={staff ? undefined : ui.cellMain}>{m.req.kinds[r.kind as keyof typeof m.req.kinds]}</Link>
                      <span className={ui.cellSub}>{m.req.purposes[r.purpose as keyof typeof m.req.purposes]}{r.emergency ? <> · <Tag tone="bad">{m.req.emergency}</Tag></> : null}</span>
                    </td>
                    <td>{f.dateTime(r.startsAt)}<span className={ui.cellSub}>– {f.time(r.endsAt)}</span></td>
                    <td>{r.students}</td>
                    <td><strong>{f.number(r.liveScore ?? r.priorityScore)}</strong></td>
                    <td><StatusTag value={r.status}>{m.req.status[r.status as keyof typeof m.req.status]}</StatusTag></td>
                    <td>{f.relative(r.submittedAt)}</td>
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
