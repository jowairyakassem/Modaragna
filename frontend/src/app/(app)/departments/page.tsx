import type { Metadata } from 'next';
import { getI18n } from '@/i18n/server';
import { requireRole } from '@/lib/session';
import { serverFetch } from '@/lib/api-server';
import { pick } from '@/lib/pick';
import { Empty, PageHeader, Panel, ui } from '@/components/ui';
import { BuildingDepartment, DepartmentCreate, DepartmentDelete } from '@/components/ops/departments';
import s from '../pages.module.css';

export const metadata: Metadata = { title: 'Departments' };

type Dept = { id: string; code: string; name: string; nameAr: string | null; buildingCount: number; labCount: number; classroomCount: number };

export default async function DepartmentsPage() {
  await requireRole('administrator');
  const { m, locale } = await getI18n();
  const [deps, buildings] = await Promise.all([
    serverFetch<{ items: Dept[] }>('campus', '/departments'),
    serverFetch<{ items: { id: string; code: string; name: string; nameAr: string | null; departmentId: string | null }[] }>('campus', '/buildings'),
  ]);
  const options = deps.items.map((d) => ({ id: d.id, label: `${d.code} · ${pick(locale, d.name, d.nameAr)}` }));
  return (
    <>
      <PageHeader title={m.dept.title} lead={m.dept.lead} actions={<DepartmentCreate />} />
      <div className={s.colsEven}>
        <Panel flush>
          {deps.items.length === 0 ? <Empty title={m.dept.empty} /> : (
            <div className={ui.tableWrap} tabIndex={0}>
              <table className={ui.table}>
                <thead><tr><th>{m.dept.code}</th><th>{m.dept.name}</th><th>{m.dept.rooms}</th><th /></tr></thead>
                <tbody>
                  {deps.items.map((d) => (
                    <tr key={d.id}>
                      <td><strong>{d.code}</strong></td>
                      <td>{pick(locale, d.name, d.nameAr)}</td>
                      <td>{d.classroomCount} / {d.labCount}</td>
                      <td><DepartmentDelete id={d.id} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel title={m.dept.buildings} description={m.dept.buildingsLead} flush>
          <ul className={s.list}>
            {buildings.items.map((b) => (
              <li key={b.id} className={s.spread}>
                <span>{b.code} · {pick(locale, b.name, b.nameAr)}</span>
                <BuildingDepartment buildingId={b.id} value={b.departmentId} options={options} />
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
