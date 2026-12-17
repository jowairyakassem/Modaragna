/**
 * Demo history for the smart campus screens: ten weeks of room requests and lab door attempts,
 * a few requests waiting for a decision, one lab grant, one security alert and one maintenance ticket.
 *
 * Every row is invented demo data, but it goes through the same rules the services use:
 * priority scores come from the published priorityScore formula, urgency from the keyword rules,
 * and each door attempt's outcome from decideAccess. Door attempts are recorded as simulated,
 * never as verified hardware events. Runs only when there are no requests and no door attempts yet.
 */
import { DEFAULT_PRIORITY_WEIGHTS, decideAccess, priorityScore, type RequestPurpose } from '@modaragna/contracts';
import type { Sql } from '@modaragna/service-kit';
import { ruleUrgency } from '../../../services/allocation-service/src/rooms.ts';
import { instant, local } from '../../../services/attendance-service/src/clock.ts';

type Db = Record<string, Sql>;
const DAY = 86_400_000;

export async function seedDemoHistory(db: Db, log: (m: string) => void) {
  const [{ n: reqs }] = (await db.allocation!`select count(*)::int as n from room_requests`) as unknown as [{ n: number }];
  const [{ n: tries }] = (await db.access!`select count(*)::int as n from access_attempts`) as unknown as [{ n: number }];
  if (reqs > 0 || tries > 0) return;

  const people = await db.users!`select id, email, full_name, role, department_id from users where active`;
  const by = (email: string) => {
    const p = people.find((x) => x.email === email);
    if (!p) throw new Error(`demo history: missing ${email}`);
    return { id: String(p.id), name: String(p.fullName), role: String(p.role), departmentId: (p.departmentId as string | null) ?? null };
  };
  const admin = by('admin@modaragna.edu');
  const it = by('it@modaragna.edu');
  const staff = {
    hana: by('hana.mostafa@modaragna.edu'), karim: by('karim.adel@modaragna.edu'), laila: by('laila.samir@modaragna.edu'),
    omar: by('omar.fathy@modaragna.edu'), yasmin: by('ta.yasmin@modaragna.edu'), sherif: by('ta.sherif@modaragna.edu'),
  };
  const spaces = await db.campus!`
    select s.id, s.name, s.kind, s.capacity, s.status, coalesce(s.department_id, b.department_id) as department_id, b.id as building_id, b.name as building_name
    from spaces s join buildings b on b.id = s.building_id where s.kind in ('classroom','laboratory')`;
  const room = (name: string) => {
    const s = spaces.find((x) => x.name === name);
    if (!s) throw new Error(`demo history: missing room ${name}`);
    return { id: String(s.id), name: String(s.name), kind: String(s.kind) as 'classroom' | 'laboratory', capacity: Number(s.capacity), status: String(s.status),
      departmentId: (s.departmentId as string | null) ?? null, buildingId: String(s.buildingId), buildingName: String(s.buildingName) };
  };

  // A TA may enter a restricted lab only with a grant, so the demo rules name instructors only.
  await db.access!`update lab_policies set allowed_roles = ${['instructor']} where notes like 'Demo rule:%' and updated_by is null`;

  /* ---------------- room requests ---------------- */
  const now = new Date();
  const at = (dayOffset: number, minute: number) => instant(local(new Date(now.getTime() + dayOffset * DAY)).date, minute);
  let reqCount = 0;

  type Spec = {
    who: keyof typeof staff; kind: string; purpose: RequestPurpose; roomType: 'classroom' | 'laboratory' | 'any';
    students: number; current?: string; want?: string; day: number; start: number; minutes: number; reason: string;
    requirements?: string[]; emergency?: boolean; submittedDaysBefore: number;
    status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'alternative_suggested'; allocate?: string; suggest?: string; note?: string;
  };
  async function add(s: Spec) {
    const p = staff[s.who];
    const startsAt = at(s.day, s.start);
    const endsAt = new Date(startsAt.getTime() + s.minutes * 60_000);
    // Never in the future: a request for tomorrow was filed a few hours ago at the latest.
    const submittedAt = new Date(Math.min(startsAt.getTime() - s.submittedDaysBefore * DAY - 3 * 3_600_000, now.getTime() - (1 + reqCount % 5) * 3_600_000));
    const current = s.current ? room(s.current) : null;
    const want = s.want ? room(s.want) : null;
    const conflict = s.kind === 'room_unavailable';
    const breakdown = priorityScore({
      emergency: !!s.emergency, students: s.students, currentCapacity: current?.capacity ?? null, conflict,
      purpose: s.purpose, startsAt, submittedAt, now: submittedAt,
    });
    const decided = ['approved', 'rejected', 'cancelled', 'alternative_suggested'].includes(s.status);
    const decidedAt = decided ? new Date(Math.min(submittedAt.getTime() + 20 * 3_600_000, startsAt.getTime() - 3_600_000, now.getTime() - 600_000)) : null;
    const allocated = s.allocate ? room(s.allocate) : null;
    const suggested = s.suggest ? room(s.suggest) : null;
    const [r] = await db.allocation!`
      insert into room_requests (requester_id, requester_role, requester_name, department_id, kind, purpose, room_type, students, expected_capacity,
        current_space_id, current_capacity, requested_space_id, starts_at, ends_at, emergency, reason, requirements, status, priority_score,
        suggested_space_id, allocated_space_id, decided_by, decided_at, decision_note, submitted_at, updated_at)
      values (${p.id}, ${p.role}, ${p.name}, ${p.departmentId}, ${s.kind}, ${s.purpose}, ${s.roomType}, ${s.students}, ${s.students},
        ${current?.id ?? null}, ${current?.capacity ?? null}, ${want?.id ?? null}, ${startsAt}, ${endsAt}, ${!!s.emergency}, ${s.reason}, ${s.requirements ?? []},
        ${s.status}, ${breakdown.score}, ${suggested?.id ?? null}, ${allocated?.id ?? null}, ${decided ? admin.id : null}, ${decidedAt}, ${s.note ?? null},
        ${submittedAt}, ${decidedAt ?? submittedAt})
      returning id`;
    const id = String(r!.id);
    await db.allocation!`insert into priority_scores (request_id, stage, score, factors, weights, rule_version, ai_assessment, computed_at)
      values (${id}, 'submitted', ${breakdown.score}, ${db.allocation!.json(breakdown.factors as never)}, ${db.allocation!.json(DEFAULT_PRIORITY_WEIGHTS as never)}, 1,
        ${db.allocation!.json(ruleUrgency(`${s.reason}\n`) as never)}, ${submittedAt})`;
    await db.allocation!`insert into request_events (request_id, at, actor_id, event, detail) values (${id}, ${submittedAt}, ${p.id}, 'submitted', ${db.allocation!.json({ score: breakdown.score } as never)})`;
    if (s.status === 'approved' && allocated) {
      await db.allocation!`insert into reservations (request_id, space_id, during, created_by, created_at) values (${id}, ${allocated.id}, ${`[${startsAt.toISOString()},${endsAt.toISOString()})`}, ${admin.id}, ${decidedAt})`;
      await db.allocation!`insert into request_events (request_id, at, actor_id, event, detail) values (${id}, ${decidedAt}, ${admin.id}, 'approved', ${db.allocation!.json({ spaceId: allocated.id } as never)})`;
    } else if (s.status === 'rejected') {
      await db.allocation!`insert into request_events (request_id, at, actor_id, event, detail) values (${id}, ${decidedAt}, ${admin.id}, 'rejected', ${db.allocation!.json({ note: s.note ?? '' } as never)})`;
    } else if (s.status === 'cancelled') {
      await db.allocation!`insert into request_events (request_id, at, actor_id, event, detail) values (${id}, ${decidedAt}, ${p.id}, 'cancelled', '{}')`;
    } else if (s.status === 'alternative_suggested' && suggested) {
      await db.allocation!`insert into request_events (request_id, at, actor_id, event, detail) values (${id}, ${decidedAt}, ${admin.id}, 'alternative_suggested', ${db.allocation!.json({ spaceId: suggested.id } as never)})`;
    }
    reqCount++;
  }

  // Ten past weeks, with demand slowly rising towards the end of term. Afternoon slots, so they never meet the timetable.
  const who: (keyof typeof staff)[] = ['hana', 'karim', 'laila', 'omar', 'yasmin'];
  const past: [string, string, RequestPurpose, number, string][] = [
    ['larger_room', 'E102', 'lecture', 52, 'Hall E201'], ['specific_room', 'S110', 'tutorial', 28, 'Seminar Room L301'],
    ['larger_room', 'S110', 'lecture', 64, 'S120'], ['equipment', 'E102', 'lecture', 35, 'E101'],
    ['laboratory', '', 'lab', 26, 'Networks Lab E301'], ['larger_room', 'E101', 'exam', 95, 'Hall E201'],
    ['room_change', 'S120', 'meeting', 18, 'Seminar Room L301'], ['laboratory', '', 'lab', 34, 'Computing Lab S210'],
  ];
  let k = 0;
  for (let w = 10; w >= 1; w--) {
    const perWeek = w > 6 ? 1 : w > 3 ? 2 : 3;
    for (let j = 0; j < perWeek; j++, k++) {
      const [kind, cur, purpose, students, target] = past[k % past.length]!;
      const person = who[k % who.length]!;
      const roll = k % 10;
      const status = roll === 3 ? 'rejected' : roll === 7 ? 'cancelled' : 'approved';
      const lab = kind === 'laboratory';
      if (person === 'yasmin' && !lab && purpose !== 'tutorial') continue;
      await add({
        who: person, kind, purpose, roomType: lab ? 'laboratory' : 'classroom', students, current: cur || undefined, want: kind === 'specific_room' ? target : undefined,
        day: -w * 7 + (j * 2 - 1), start: j % 2 ? 16 * 60 : 14 * 60, minutes: 90, submittedDaysBefore: 2 + (k % 4),
        reason: lab ? 'Practical session for the course project; students need the lab computers.' : students > 60
          ? 'Enrolment grew after add/drop and the current room seats too few students.'
          : 'The current room lacks the equipment this session needs.',
        requirements: lab ? ['computers'] : kind === 'equipment' ? ['projector'] : [],
        status, allocate: status === 'approved' ? target : undefined,
        note: status === 'rejected' ? 'No suitable room is free at that time. Please choose another slot.' : undefined,
      });
    }
  }

  // Waiting for a decision now.
  await add({ who: 'karim', kind: 'room_unavailable', purpose: 'lecture', roomType: 'classroom', students: 55, current: 'E101', day: 1, start: 14 * 60, minutes: 90,
    submittedDaysBefore: 0.2, emergency: true, reason: 'Water leak from the ceiling over the front rows. The room is unsafe until it is repaired.', status: 'pending' });
  await add({ who: 'laila', kind: 'larger_room', purpose: 'lecture', roomType: 'classroom', students: 72, current: 'S110', day: 3, start: 16 * 60, minutes: 90,
    submittedDaysBefore: 1, reason: 'Two sections were merged for the revision lecture, so 72 students will attend.', requirements: ['projector'], status: 'pending' });
  await add({ who: 'yasmin', kind: 'laboratory', purpose: 'tutorial', roomType: 'laboratory', students: 24, want: 'Networks Lab E301', day: 5, start: 14 * 60, minutes: 120,
    submittedDaysBefore: 1, reason: 'Extra lab tutorial on routing before the practical exam.', requirements: ['computers', 'network_rack'], status: 'pending' });
  await add({ who: 'hana', kind: 'larger_room', purpose: 'exam', roomType: 'classroom', students: 110, current: 'E102', want: 'Hall E201', day: 8, start: 14 * 60, minutes: 120,
    submittedDaysBefore: 2, reason: 'Final exam with spaced seating needs a room for 110 students.', status: 'alternative_suggested', suggest: 'S120',
    note: 'Hall E201 is booked that afternoon. S120 seats 80 with spaced rows in two sittings.' });
  // Already booked for the coming weeks.
  await add({ who: 'omar', kind: 'specific_room', purpose: 'tutorial', roomType: 'classroom', students: 22, want: 'Seminar Room L301', day: 4, start: 16 * 60, minutes: 90,
    submittedDaysBefore: 3, reason: 'Small-group tutorial before the midterm.', status: 'approved', allocate: 'Seminar Room L301' });
  await add({ who: 'hana', kind: 'larger_room', purpose: 'exam', roomType: 'classroom', students: 100, current: 'E102', day: 9, start: 14 * 60, minutes: 120,
    submittedDaysBefore: 6, reason: 'Midterm exam for both sections together.', status: 'approved', allocate: 'Hall E201' });

  /* ---------------- lab access ---------------- */
  const e301 = room('Networks Lab E301');
  const s210 = room('Computing Lab S210');
  const policies = await db.access!`select * from lab_policies`;
  const policyFor = (spaceId: string) => {
    const p = policies.find((x) => x.spaceId === spaceId);
    return p ? { restricted: !!p.restricted, allowedRoles: p.allowedRoles as string[], departmentIds: p.departmentIds as string[], days: p.days as string[], openMin: Number(p.openMin), closeMin: Number(p.closeMin) } : null;
  };
  // Yasmin teaches the networks lab tutorials, so she holds a temporary grant for this term.
  const [grant] = await db.access!`
    insert into access_grants (user_id, space_id, kind, starts_at, ends_at, reason, granted_by, created_at)
    values (${staff.yasmin.id}, ${e301.id}, 'temporary', ${new Date(now.getTime() - 40 * DAY)}, ${new Date(now.getTime() + 45 * DAY)},
      'Runs the weekly networks lab tutorials this term.', ${admin.id}, ${new Date(now.getTime() - 40 * DAY)}) returning id, starts_at, ends_at`;
  await db.access!`insert into access_requests (user_id, user_name, role, department_id, space_id, lab_department_id, outside_department, starts_at, ends_at, reason, status, created_at)
    values (${staff.sherif.id}, ${staff.sherif.name}, ${staff.sherif.role}, ${staff.sherif.departmentId}, ${s210.id}, ${s210.departmentId}, false,
      ${at(2, 10 * 60)}, ${at(30, 18 * 60)}, 'I supervise the computing lab sessions for Linear Algebra this month.', 'pending', ${new Date(now.getTime() - 0.5 * DAY)})`;

  let attempts = 0;
  let alertsMade = 0;
  async function door(person: ReturnType<typeof by>, lab: ReturnType<typeof room>, when: Date) {
    const c = local(when);
    const minute = c.minutes;
    const hasGrant = person.id === staff.yasmin.id && lab.id === e301.id && when >= new Date(grant!.startsAt as string) && when < new Date(grant!.endsAt as string);
    const d = decideAccess({
      user: { id: person.id, role: person.role as never, departmentId: person.departmentId, active: true },
      lab: { id: lab.id, kind: lab.kind, status: 'available', departmentId: lab.departmentId },
      policy: policyFor(lab.id) as never, hasActiveGrant: hasGrant, weekday: c.weekday as never, minute,
    });
    const [row] = await db.access!`
      insert into access_attempts (at, user_id, user_name, role, department_id, space_id, space_name, building_id, building_name, lab_department_id,
        decision, reason, source, door_action, grant_id)
      values (${when}, ${person.id}, ${person.name}, ${person.role}, ${person.departmentId}, ${lab.id}, ${lab.name}, ${lab.buildingId}, ${lab.buildingName}, ${lab.departmentId},
        ${d.decision}, ${d.reason}, 'simulated', ${d.doorAction}, ${hasGrant ? (grant!.id as string) : null})
      returning id`;
    attempts++;
    return { d, id: Number(row!.id) };
  }
  // Regular use over the past five weeks.
  for (let dday = 35; dday >= 1; dday--) {
    const wd = local(new Date(now.getTime() - dday * DAY)).weekday;
    if (wd === 'fri') continue;
    if (dday % 2 === 0) await door(staff.karim, e301, at(-dday, 8 * 60 + 50));
    if (dday % 3 === 0) await door(staff.hana, e301, at(-dday, 13 * 60 + 55));
    if (dday % 2 === 1) await door(staff.omar, s210, at(-dday, 10 * 60 + 5));
    if (['sun', 'tue'].includes(wd)) await door(staff.yasmin, e301, at(-dday, 13 * 60 + 50));
  }
  // Refusals: outside the department, a TA without a grant, and after hours.
  await door(staff.hana, s210, at(-6, 15 * 60 + 10));
  await door(staff.karim, e301, at(-3, 21 * 60 + 40));
  const refusals: Awaited<ReturnType<typeof door>>[] = [];
  for (const m of [0, 2, 4]) refusals.push(await door(staff.sherif, s210, at(-1, 11 * 60 + m)));
  const last = refusals.at(-1)!;
  if (last.d.decision === 'denied' && last.d.alert) {
    const [a] = await db.access!`
      insert into it_alerts (kind, severity, status, title, user_id, user_name, role, department_id, space_id, space_name, building_name, attempt_id, decision, reason, source,
        detail, occurrences, created_at, last_seen_at, acknowledged_at, acknowledged_by)
      values (${last.d.alert.kind}, ${last.d.alert.severity}, 'acknowledged', ${`${last.d.reason.replace('denied_', '').replaceAll('_', ' ')}: ${staff.sherif.name} at ${s210.name}`},
        ${staff.sherif.id}, ${staff.sherif.name}, ${staff.sherif.role}, ${staff.sherif.departmentId}, ${s210.id}, ${s210.name}, ${s210.buildingName}, ${last.id},
        'denied', ${last.d.reason}, 'simulated', '{}', 3, ${at(-1, 11 * 60)}, ${at(-1, 11 * 60 + 4)}, ${at(-1, 11 * 60 + 30)}, ${it.id})
      returning id`;
    await db.access!`insert into alert_notes (alert_id, author_id, author_name, body, status_change, created_at)
      values (${a!.id as string}, ${it.id}, ${it.name}, 'Spoke to the TA: he expected to be let in for the lab session. He has now filed an access request.', 'acknowledged', ${at(-1, 11 * 60 + 30)})`;
    alertsMade++;
  }

  /* ---------------- maintenance ---------------- */
  const e101 = room('E101');
  await db.campus!`insert into maintenance_tickets (space_id, category, severity, title, description, makes_unavailable, reported_by, reported_role, created_at)
    values (${e101.id}, 'hvac', 'high', 'Water leak from the air-conditioning duct', 'Dripping over the front rows since this morning.', false, ${staff.karim.id}, 'instructor', ${new Date(now.getTime() - 0.3 * DAY)})`;

  log(`demo history: ${reqCount} room requests, ${attempts} simulated door attempts, ${alertsMade} alert, 1 lab grant, 1 maintenance ticket`);
}
