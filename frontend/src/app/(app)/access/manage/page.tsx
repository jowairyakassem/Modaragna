import type { Metadata } from 'next';
import { can, type Role } from '@modaragna/contracts';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch, tryServerFetch } from '@/lib/api-server';
import { fill } from '@/lib/format';
import { pick } from '@/lib/pick';
import { Empty, Notice, PageHeader, Panel, Tag, ui } from '@/components/ui';
import { StatusTag, hhmm } from '@/components/ops/bits';
import { GrantCreate, GrantRevoke, PolicyEdit, ReviewAccessRequest } from '@/components/ops/access-admin';
import s from '../../pages.module.css';

export const metadata: Metadata = { title: 'Lab policies and grants' };

type Lab = { id: string; name: string; buildingCode: string; buildingName: string; effectiveDepartmentId: string | null; status: string };
type Policy = { spaceId: string; restricted: boolean; allowedRoles: Role[]; departmentIds: string[]; days: string[]; openMin: number; closeMin: number; notes: string | null };
type Person = { id: string; fullName: string; fullNameAr: string | null; role: Role; departmentId: string | null };

export default async function AccessManagePage() {
  const me = await requireRole('administrator', 'it_administrator');
  const { m, f, locale } = await getI18n();
  const admin = can(me.role, 'access.grants.manage');
  const [pol, grants, reqs, deps, instructors, tas] = await Promise.all([
    serverFetch<{ items: { lab: Lab; policy: Policy | null }[] }>('access', '/policies'),
    serverFetch<{ items: { id: string; userId: string; spaceId: string; kind: string; startsAt: string; endsAt: string | null; reason: string }[] }>('access', '/grants'),
    serverFetch<{ items: { id: string; userId: string; userName: string; role: string; spaceId: string; status: string; startsAt: string; endsAt: string; reason: string; outsideDepartment: boolean; createdAt: string }[] }>('access', '/access-requests?status=pending'),
    serverFetch<{ items: { id: string; code: string; name: string; nameAr: string | null }[] }>('campus', '/departments'),
    tryServerFetch<{ items: Person[] }>('user', '/users?role=instructor&status=active&pageSize=100'),
    tryServerFetch<{ items: Person[] }>('user', '/users?role=teaching_assistant&status=active&pageSize=100'),
  ]);
  const people = [...(instructors?.items ?? []), ...(tas?.items ?? [])];
  const personName = new Map(people.map((p) => [p.id, pick(locale, p.fullName, p.fullNameAr)]));
  const labName = new Map(pol.items.map((i) => [i.lab.id, `${i.lab.buildingCode} ${i.lab.name}`]));
  const depName = new Map(deps.items.map((d) => [d.id, d.code]));
  return (
    <>
      <PageHeader title={m.access.manage.title} lead={m.access.manage.lead} />
      <div className={s.stack}>
        {!admin ? <Notice tone="info">{m.access.manage.readOnly}</Notice> : null}
        {admin && reqs.items.length ? (
          <Panel title={m.access.manage.requests} flush>
            <ul className={s.list}>
              {reqs.items.map((r) => (
                <li key={r.id}>
                  <div className={s.spread}>
                    <span className={s.itemTitle}>{r.userName} · {m.roles[r.role as Role]} → {labName.get(r.spaceId) ?? r.spaceId}</span>
                    {r.outsideDepartment ? <Tag tone="warn">{m.access.outside}</Tag> : null}
                  </div>
                  <div className={s.itemMeta}>{f.dateTime(r.startsAt)} – {f.dateTime(r.endsAt)} · {r.reason}</div>
                  <ReviewAccessRequest id={r.id} />
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
        <Panel title={m.access.manage.policies} flush>
          <div className={ui.tableWrap} tabIndex={0}>
            <table className={ui.table}>
              <thead><tr><th>{m.shared.lab}</th><th>{m.shared.department}</th><th>{m.access.manage.roles}</th><th>{m.access.manage.days}</th>{admin ? <th /> : null}</tr></thead>
              <tbody>
                {pol.items.map(({ lab, policy }) => (
                  <tr key={lab.id}>
                    <td><span className={ui.cellMain}>{lab.name}</span><span className={ui.cellSub}>{lab.buildingName} {lab.status !== 'available' ? <StatusTag value={lab.status}>{m.shared.roomStatus[lab.status as 'available']}</StatusTag> : null}</span></td>
                    <td>{lab.effectiveDepartmentId ? depName.get(lab.effectiveDepartmentId) ?? '—' : '—'}{(() => { const extra = (policy?.departmentIds ?? []).filter((d) => d !== lab.effectiveDepartmentId); return extra.length ? <span className={ui.cellSub}>+ {extra.map((d) => depName.get(d) ?? d).join(', ')}</span> : null; })()}</td>
                    <td>{!policy ? <Tag tone="neutral">{m.access.manage.noPolicy}</Tag> : policy.restricted ? policy.allowedRoles.map((r) => m.roles[r]).join(', ') : <Tag tone="ok">{m.access.manage.open}</Tag>}</td>
                    <td>{policy ? fill(m.access.hours, { days: policy.days.map((x) => m.daysShort[x as keyof typeof m.daysShort]).join(' '), open: hhmm(policy.openMin), close: hhmm(policy.closeMin) }) : '—'}</td>
                    {admin ? <td><PolicyEdit lab={{ id: lab.id, name: `${lab.buildingCode} ${lab.name}` }} policy={policy} departments={deps.items} /></td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title={m.access.manage.grants} description={m.access.manage.grantsLead} flush actions={admin ? <GrantCreate people={people.map((p) => ({ id: p.id, name: `${pick(locale, p.fullName, p.fullNameAr)} · ${m.roles[p.role]}` }))} labs={pol.items.map((i) => ({ id: i.lab.id, name: `${i.lab.buildingCode} ${i.lab.name}` }))} /> : null}>
          {grants.items.length === 0 ? <Empty title={m.access.manage.noGrants} /> : (
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead><tr><th>{m.shared.person}</th><th>{m.shared.lab}</th><th>{m.access.manage.kind}</th><th>{m.shared.reason}</th>{admin ? <th /> : null}</tr></thead>
                <tbody>
                  {grants.items.map((g) => (
                    <tr key={g.id}>
                      <td>{personName.get(g.userId) ?? g.userId.slice(0, 8)}</td>
                      <td>{labName.get(g.spaceId) ?? g.spaceId}</td>
                      <td>{g.kind === 'temporary' ? m.access.temporary : m.access.permanent}<span className={ui.cellSub}>{g.endsAt ? fill(m.access.until, { date: f.dateTime(g.endsAt) }) : m.access.noEnd}</span></td>
                      <td>{g.reason}</td>
                      {admin ? <td><GrantRevoke id={g.id} /></td> : null}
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
