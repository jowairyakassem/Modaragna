/**
 * Integration tests: the real Allocation Service over a real Postgres database, with its peers faked.
 * Covers the request scenarios of the Smart Campus plan: a larger classroom, two approvals racing
 * for one room, a room that becomes unavailable after submission, a suggested alternative, the
 * teaching-assistant capability, a restricted laboratory, and the priority override.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signServiceToken } from '@modaragna/service-kit';
import { fakePeers, resetSchema, testKeys, useTestDatabase } from '@modaragna/service-kit/testing';
import type { Room, WeeklySession } from '../src/rooms.js';
import { localWindow } from '../src/rooms.js';

const hasDb = useTestDatabase();

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ADMIN = id(1), INSTR = id(2), INSTR2 = id(3), TA_NONE = id(4), TA_OK = id(5), STUDENT = id(6);
const D1 = id(901), D2 = id(902);
const B1 = id(801);
const R_SMALL = id(101), R_MID = id(102), R_BIG = id(103), LAB = id(104), R_EXTRA = id(105);

const room = (rid: string, name: string, capacity: number, extra: Partial<Room> = {}): Room => ({
  id: rid, name, nameAr: null, kind: 'classroom', capacity, status: 'available', equipment: ['projector', 'whiteboard'],
  buildingId: B1, buildingCode: 'ENG', buildingName: 'Engineering', effectiveDepartmentId: D1, floor: 1, ...extra,
});

/** A future window, `days` from now at 10:00 UTC for two hours. */
const windowIn = (days: number, hours = 2) => {
  const s = new Date();
  s.setUTCDate(s.getUTCDate() + days);
  s.setUTCHours(10, 0, 0, 0);
  return { startsAt: s.toISOString(), endsAt: new Date(s.getTime() + hours * 3600_000).toISOString() };
};

describe.skipIf(!hasDb)('Allocation Service with a real database', () => {
  let ctx: Awaited<ReturnType<typeof import('../src/main.js').buildApp>>;
  let peers: Awaited<ReturnType<typeof fakePeers>>;
  const tokens: Record<string, string> = {};
  const auth = (token: string) => ({ cookie: `mod_at=${token}` });

  const rooms: Room[] = [];
  const sessions: WeeklySession[] = [];
  const permittedLabs = new Set<string>();
  const profiles: Record<string, { role: string; departmentId: string | null; capabilities: { capability: string; expiresAt: string | null }[] }> = {
    [ADMIN]: { role: 'administrator', departmentId: null, capabilities: [] },
    [INSTR]: { role: 'instructor', departmentId: D1, capabilities: [] },
    [INSTR2]: { role: 'instructor', departmentId: D1, capabilities: [] },
    [TA_NONE]: { role: 'teaching_assistant', departmentId: D1, capabilities: [] },
    [TA_OK]: { role: 'teaching_assistant', departmentId: D1, capabilities: [{ capability: 'rooms.request', expiresAt: null }] },
  };

  beforeAll(async () => {
    const keys = await testKeys();
    peers = await fakePeers(keys.jwk, {
      '/internal/audit': { ok: true },
      '/internal/notify': { delivered: 1 },
      '/internal/alerts': { ok: true },
      '/internal/users/': ({ path }) => {
        const uid = path.split('/')[3]!;
        const p = profiles[uid];
        return p ? { user: { id: uid, fullName: `User ${uid.slice(-3)}`, role: p.role, departmentId: p.departmentId, active: true }, capabilities: p.capabilities } : undefined;
      },
      '/internal/spaces': () => ({ items: rooms }),
      '/internal/sessions/': ({ path }) => (path.endsWith('/move') ? { ok: true } : undefined),
      '/internal/sessions': () => ({ items: sessions }),
      '/internal/check-eligibility': ({ body }) => ({ permitted: ((body as { spaceIds: string[] }).spaceIds ?? []).filter((s) => permittedLabs.has(s)) }),
    });
    for (const name of ['USER', 'CAMPUS', 'TIMETABLE', 'ACCESS', 'NOTIFICATION']) process.env[`${name}_SERVICE_URL`] = peers.url;
    delete process.env.ANTHROPIC_API_KEY; // urgency falls back to the keyword rules
    const { buildApp } = await import('../src/main.js');
    ctx = await buildApp();
    await resetSchema(ctx.sql);
    await ctx.sql`insert into priority_rules (weights) values (${ctx.sql.json({ emergency: 30, capacity: 20, conflict: 15, academic: 15, timeSensitivity: 15, waiting: 5 })})`;
    for (const [uid, p] of Object.entries(profiles)) tokens[uid] = await keys.sign(uid, p.role as never);
    tokens[STUDENT] = await keys.sign(STUDENT, 'student');
    rooms.push(
      room(R_SMALL, 'E101', 30),
      room(R_MID, 'E201', 60, { equipment: ['projector', 'smart_board'] }),
      room(R_BIG, 'E301', 120),
      room(R_EXTRA, 'E302', 120),
      room(LAB, 'Chem Lab', 25, { kind: 'laboratory', equipment: ['fume_hood', 'lab_benches'], effectiveDepartmentId: D2 }),
    );
  });
  afterAll(async () => {
    await ctx?.app.close();
    await peers?.close();
  });

  const post = (url: string, who: string, payload: object) => ctx.app.inject({ method: 'POST', url, headers: auth(tokens[who]!), payload });
  const get = (url: string, who: string) => ctx.app.inject({ method: 'GET', url, headers: auth(tokens[who]!) });
  const submit = (who: string, extra: Record<string, unknown>) =>
    post('/requests', who, { kind: 'larger_room', purpose: 'lecture', roomType: 'classroom', expectedCapacity: 50, students: 50, reason: 'Enrolment grew past the room capacity.', ...extra });
  const review = (rid: string, payload: object) => post(`/requests/${rid}/review`, ADMIN, payload);
  /** Notifications are sent after the reply, so wait briefly for them. */
  const sawCall = async (pred: (c: { path: string; body: unknown }) => boolean) => {
    for (let i = 0; i < 50; i++) {
      if (peers.calls.some(pred)) return true;
      await new Promise((r) => setTimeout(r, 20));
    }
    return false;
  };

  it('ranks larger classrooms with reasons and books the approved one (scenario 1)', async () => {
    const res = await submit(INSTR, { currentSpaceId: R_SMALL, requirements: ['projector'], ...windowIn(3) });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.priority.score).toBeGreaterThan(0);
    expect(body.priority.factors.map((f: { factor: string }) => f.factor)).toContain('capacity');
    expect(body.urgency.source).toBe('rules');
    // Too-small rooms and the laboratory are filtered out; the closest fit comes first.
    const ranked = body.recommendations.map((r: { spaceId: string }) => r.spaceId);
    expect(ranked).not.toContain(R_SMALL);
    expect(ranked).not.toContain(LAB);
    expect(ranked[0]).toBe(R_MID);
    expect(body.recommendations[0].reasons.length).toBeGreaterThan(0);
    expect(await sawCall((c) => c.path === '/internal/notify' && (c.body as { type: string }).type === 'room_request_review')).toBe(true);

    const rid = body.request.id as string;
    const ok = await review(rid, { action: 'approve', spaceId: R_MID });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().request.status).toBe('approved');
    expect(ok.json().request.allocatedSpaceId).toBe(R_MID);
    const detail = (await get(`/requests/${rid}`, INSTR)).json();
    expect(detail.reservation.spaceId).toBe(R_MID);
    expect(detail.scores.map((s: { stage: string }) => s.stage)).toEqual(['submitted', 'decided']);
    expect(detail.events.map((e: { event: string }) => e.event)).toEqual(['submitted', 'approved']);
    // Another instructor cannot read it.
    expect((await get(`/requests/${rid}`, INSTR2)).statusCode).toBe(404);
  });

  it('lets exactly one of two simultaneous approvals book the same room (scenario 2)', async () => {
    const w = windowIn(4);
    const a = (await submit(INSTR, { ...w, students: 100, expectedCapacity: 100 })).json().request.id as string;
    const b = (await submit(INSTR2, { ...w, students: 100, expectedCapacity: 100 })).json().request.id as string;
    const why = 'Testing two approvals at the same time.';
    const results = await Promise.all([
      review(a, { action: 'approve', spaceId: R_BIG, overrideReason: why }),
      review(b, { action: 'approve', spaceId: R_BIG, overrideReason: why }),
    ]);
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([200, 409]);
    const loser = results.find((r) => r.statusCode === 409)!;
    expect(loser.json().error.code).toBe('room_taken');
    const [{ n }] = (await ctx.sql`select count(*)::int as n from reservations where space_id = ${R_BIG} and status = 'active' and during && tstzrange(${w.startsAt}, ${w.endsAt})`) as unknown as [{ n: number }];
    expect(n).toBe(1);
    // The database itself refuses a second overlapping booking.
    const loserId = results[0]!.statusCode === 409 ? a : b;
    await expect(ctx.sql`insert into reservations (request_id, space_id, during, created_by) values (${loserId}, ${R_BIG}, tstzrange(${w.startsAt}, ${w.endsAt}), ${ADMIN})`).rejects.toMatchObject({ code: '23P01' });
  });

  it('asks for a recorded reason before passing over a higher-priority request (scenario 3)', async () => {
    const w = windowIn(5);
    const urgent = (await submit(INSTR, { ...w, kind: 'specific_room', requestedSpaceId: R_EXTRA, purpose: 'exam', emergency: true, students: 90, expectedCapacity: 90, reason: 'Final exam, the hall is flooded.' })).json();
    const normal = (await submit(INSTR2, { ...w, kind: 'specific_room', requestedSpaceId: R_EXTRA, purpose: 'meeting', students: 20, expectedCapacity: 20, reason: 'Department meeting needs a room.' })).json();
    expect(urgent.priority.score).toBeGreaterThan(normal.priority.score);
    expect(urgent.urgency.level).toMatch(/high|critical/);

    // The admin queue lists the urgent request first.
    const queue = (await get('/requests?status=open', ADMIN)).json().items.map((r: { id: string }) => r.id);
    expect(queue.indexOf(urgent.request.id)).toBeLessThan(queue.indexOf(normal.request.id));

    const blocked = await review(normal.request.id, { action: 'approve', spaceId: R_EXTRA });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error.code).toBe('priority_override_required');
    expect(blocked.json().error.details.ahead[0].id).toBe(urgent.request.id);

    const forced = await review(normal.request.id, { action: 'approve', spaceId: R_EXTRA, overrideReason: 'The exam moved to the sports hall by the dean.' });
    expect(forced.statusCode).toBe(200);
    const detail = (await get(`/requests/${normal.request.id}`, ADMIN)).json();
    const approved = detail.events.find((e: { event: string }) => e.event === 'approved');
    expect(approved.detail.overrideReason).toBe('The exam moved to the sports hall by the dean.');
    expect(approved.detail.outranked).toEqual([urgent.request.id]);
  });

  it('flags open requests and bookings when their room becomes unavailable (scenario 4)', async () => {
    const w = windowIn(6);
    const pending = (await submit(INSTR, { ...w, kind: 'specific_room', requestedSpaceId: R_MID, students: 40, expectedCapacity: 40 })).json().request.id as string;
    const svc = await signServiceToken('campus', process.env.INTERNAL_SERVICE_SECRET!);
    const res = await ctx.app.inject({ method: 'POST', url: `/internal/spaces/${R_MID}/status`, headers: { authorization: `Service ${svc}` }, payload: { status: 'maintenance', reason: 'Leak' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().affected).toBeGreaterThanOrEqual(2); // the pending request and the booking from scenario 1
    const detail = (await get(`/requests/${pending}`, ADMIN)).json();
    expect(detail.request.status).toBe('needs_attention');
    expect(detail.request.attentionReason).toBe('room_unavailable');
    const [booked] = await ctx.sql`select affected_at from reservations where space_id = ${R_MID} and status = 'active'`;
    expect(booked!.affectedAt).not.toBeNull();

    // Campus now reports the room in maintenance: approving it is refused, and it is no longer recommended.
    rooms.find((r) => r.id === R_MID)!.status = 'maintenance';
    const refused = await review(pending, { action: 'approve', spaceId: R_MID });
    expect(refused.json().error.code).toBe('room_unavailable');
    const recs = (await post(`/requests/${pending}/recommendations`, ADMIN, {})).json();
    expect(recs.recommendations.map((r: { spaceId: string }) => r.spaceId)).not.toContain(R_MID);
    rooms.find((r) => r.id === R_MID)!.status = 'available';
  });

  it('suggests an alternative room that the requester accepts (scenario 5)', async () => {
    const w = windowIn(7);
    const rid = (await submit(INSTR, { ...w, students: 50, expectedCapacity: 50 })).json().request.id as string;
    const suggest = await review(rid, { action: 'suggest', spaceId: R_BIG, note: 'E201 is booked; E301 is free.' });
    expect(suggest.json().request.status).toBe('alternative_suggested');
    expect(await sawCall((c) => c.path === '/internal/notify' && (c.body as { titleKey: string }).titleKey === 'room_request_alternative.title')).toBe(true);
    expect((await post(`/requests/${rid}/respond`, INSTR2, { accept: true })).statusCode).toBe(404);
    const accepted = await post(`/requests/${rid}/respond`, INSTR, { accept: true });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json().request.status).toBe('approved');
    expect(accepted.json().request.allocatedSpaceId).toBe(R_BIG);
  });

  it('needs an administrator’s permission before a teaching assistant can request rooms (scenario 6)', async () => {
    const w = windowIn(8);
    const refused = await submit(TA_NONE, w);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.code).toBe('capability_required');
    expect(peers.calls.some((c) => c.path === '/internal/audit' && (c.body as { action: string; result: string }).action === 'room_request_refused' && (c.body as { result: string }).result === 'denied')).toBe(true);
    expect((await submit(TA_OK, w)).statusCode).toBe(201);
    const lab = await submit(TA_OK, { ...w, kind: 'laboratory', roomType: 'laboratory', students: 20, expectedCapacity: 20 });
    expect(lab.json().error.code).toBe('capability_required');
    // Students cannot submit at all.
    expect((await submit(STUDENT, w)).statusCode).toBe(403);
  });

  it('refuses a laboratory restricted to another department until access is granted (scenario 7)', async () => {
    const w = windowIn(9);
    const lab = { ...w, kind: 'specific_room', roomType: 'laboratory', requestedSpaceId: LAB, purpose: 'lab', students: 20, expectedCapacity: 20 };
    const refused = await submit(INSTR, lab);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.code).toBe('department_restricted');
    permittedLabs.add(LAB);
    const ok = await submit(INSTR, lab);
    expect(ok.statusCode).toBe(201);
    expect(ok.json().recommendations.map((r: { spaceId: string }) => r.spaceId)).toContain(LAB);
    permittedLabs.delete(LAB);
    const approve = await review(ok.json().request.id, { action: 'approve', spaceId: LAB });
    expect(approve.json().error.code).toBe('department_restricted');
  });

  it('moves a weekly session for the term only for its own instructor, avoiding timetable clashes', async () => {
    const w = windowIn(10);
    const lw = localWindow(new Date(w.startsAt), new Date(w.endsAt));
    sessions.push(
      { id: id(701), roomId: R_SMALL, weekday: lw.weekday, startMin: lw.startMin, endMin: lw.endMin, instructorId: INSTR, courseId: id(601) },
      { id: id(702), roomId: R_BIG, weekday: lw.weekday, startMin: lw.startMin, endMin: lw.endMin, instructorId: INSTR2, courseId: id(602) },
    );
    expect((await submit(INSTR2, { ...w, scope: 'term', sessionId: id(701) })).statusCode).toBe(403);
    const res = await submit(INSTR, { ...w, scope: 'term', sessionId: id(701) });
    expect(res.statusCode).toBe(201);
    const ranked = res.json().recommendations.map((r: { spaceId: string }) => r.spaceId);
    expect(ranked).not.toContain(R_BIG); // taken every week by the other session
    const taken = await review(res.json().request.id, { action: 'approve', spaceId: R_BIG });
    expect(taken.json().error.code).toBe('room_taken');
    const ok = await review(res.json().request.id, { action: 'approve', spaceId: R_EXTRA });
    expect(ok.statusCode).toBe(200);
    expect(peers.calls.some((c) => c.path === `/internal/sessions/${id(701)}/move` && (c.body as { roomId: string }).roomId === R_EXTRA)).toBe(true);
    sessions.length = 0;
  });

  it('lets only administrators change the priority weights, and keeps a version', async () => {
    const weights = { emergency: 40, capacity: 20, conflict: 10, academic: 15, timeSensitivity: 10, waiting: 5 };
    const denied = await ctx.app.inject({ method: 'PUT', url: '/priority/rules', headers: auth(tokens[INSTR]!), payload: weights });
    expect(denied.statusCode).toBe(403);
    const ok = await ctx.app.inject({ method: 'PUT', url: '/priority/rules', headers: auth(tokens[ADMIN]!), payload: weights });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().version).toBe(2);
    expect((await get('/priority/rules', INSTR)).json().weights.emergency).toBe(40);
  });
});
