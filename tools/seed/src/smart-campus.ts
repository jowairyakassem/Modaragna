/**
 * Smart campus demo data: departments, room equipment, lab access rules and teaching assistants.
 * Idempotent and additive: it runs on a fresh seed and also tops up an existing demo database
 * that was seeded before these features existed. It never changes or removes existing rows
 * except to fill in department and equipment fields that are still empty.
 */
import type { Sql } from '@modaragna/service-kit';
import { DEPARTMENTS, EQUIPMENT, STAFF, TEACHING_ASSISTANTS } from './data.ts';

export async function seedSmartCampus(db: Record<string, Sql>, passwordHash: string, log: (m: string) => void) {
  const [have] = await db.campus!`select count(*)::int as n from departments`;
  if (have!.n > 0) return;

  const deptIds: Record<string, string> = {};
  for (const d of DEPARTMENTS) {
    const [r] = await db.campus!`insert into departments (code, name, name_ar) values (${d.code}, ${d.name}, ${d.nameAr}) returning id`;
    deptIds[d.code] = String(r!.id);
    await db.campus!`update buildings set department_id = ${deptIds[d.code]!} where code in ${db.campus!(d.buildings as unknown as string[])} and department_id is null`;
  }
  for (const [name, eq] of Object.entries(EQUIPMENT))
    await db.campus!`update spaces set equipment = ${eq} where name = ${name} and cardinality(equipment) = 0`;

  const emails = Object.fromEntries(STAFF.map((s) => [s.key, s.email]));
  for (const d of DEPARTMENTS)
    for (const key of d.staff)
      await db.users!`update users set department_id = ${deptIds[d.code]!} where email = ${emails[key]!} and department_id is null`;

  const [admin] = await db.users!`select id from users where role = 'administrator' and active order by created_at limit 1`;
  for (const t of TEACHING_ASSISTANTS) {
    const [exists] = await db.users!`select id from users where email = ${t.email}`;
    if (exists) continue;
    const [u] = await db.users!`
      insert into users (email, full_name, full_name_ar, role, department_id)
      values (${t.email}, ${t.fullName}, ${t.fullNameAr}, 'teaching_assistant', ${deptIds[t.dept]!}) returning id`;
    await db.users!`insert into credentials (user_id, password_hash) values (${u!.id as string}, ${passwordHash})`;
    for (const c of t.capabilities)
      await db.users!`insert into user_capabilities (user_id, capability, granted_by) values (${u!.id as string}, ${c}, ${(admin?.id as string) ?? null})`;
  }

  // Each lab is restricted to its own department's instructors and teaching assistants, Saturday to Thursday.
  const labs = await db.campus!`
    select s.id, coalesce(s.department_id, b.department_id) as department_id
    from spaces s join buildings b on b.id = s.building_id where s.kind = 'laboratory'`;
  for (const l of labs)
    await db.access!`
      insert into lab_policies (space_id, restricted, allowed_roles, department_ids, days, open_min, close_min, notes)
      values (${l.id as string}, true, ${['instructor', 'teaching_assistant']}, ${l.departmentId ? [l.departmentId as string] : []},
        ${['sat', 'sun', 'mon', 'tue', 'wed', 'thu']}, 480, 1200, 'Demo rule: own department, 08:00 to 20:00.')
      on conflict (space_id) do nothing`;
  log(`${DEPARTMENTS.length} departments, room equipment, ${labs.length} lab rules, ${TEACHING_ASSISTANTS.length} teaching assistants`);
}
