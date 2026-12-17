/**
 * Integration tests: the real Access Service over a real Postgres database, with its peers faked.
 * Covers the lab access scenarios of the Smart Campus plan: a teaching assistant at a restricted lab,
 * an instructor outside their department and the request that grants temporary access, repeated
 * refusals, a verified hardware event after a refusal, and the IT alert workflow.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signServiceToken } from '@modaragna/service-kit';
import { fakePeers, resetSchema, testKeys, useTestDatabase } from '@modaragna/service-kit/testing';

const hasDb = useTestDatabase();

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ADMIN = id(1), IT = id(2), INSTR_OUT = id(3), INSTR_IN = id(4), TA = id(5), TA_LABS = id(6), STUDENT = id(7);
const D1 = id(901), D2 = id(902);
const LAB = id(104), LAB_HOURS = id(105), ROOM = id(101);

describe.skipIf(!hasDb)('Access Service with a real database', () => {
  let ctx: Awaited<ReturnType<typeof import('../src/main.js').buildApp>>;
  let peers: Awaited<ReturnType<typeof fakePeers>>;
  let svcToken: string;
  const tokens: Record<string, string> = {};
  const auth = (token: string) => ({ cookie: `mod_at=${token}` });

  const space = (sid: string, name: string, kind: string, dept: string | null) => ({
    id: sid, name, nameAr: null, kind, status: 'available', buildingId: id(801), buildingName: 'Science', buildingCode: 'SCI', effectiveDepartmentId: dept, capacity: 25,
  });
  const spaces = [space(LAB, 'Chem Lab', 'laboratory', D2), space(LAB_HOURS, 'Physics Lab', 'laboratory', D2), space(ROOM, 'S101', 'classroom', D2)];
  const profiles: Record<string, { role: string; departmentId: string | null; capabilities: { capability: string; expiresAt: string | null }[] }> = {
    [ADMIN]: { role: 'administrator', departmentId: null, capabilities: [] },
    [IT]: { role: 'it_administrator', departmentId: null, capabilities: [] },
    [INSTR_OUT]: { role: 'instructor', departmentId: D1, capabilities: [] },
    [INSTR_IN]: { role: 'instructor', departmentId: D2, capabilities: [] },
    [TA]: { role: 'teaching_assistant', departmentId: D2, capabilities: [] },
    [TA_LABS]: { role: 'teaching_assistant', departmentId: D2, capabilities: [{ capability: 'labs.request', expiresAt: null }] },
  };

  beforeAll(async () => {
    const keys = await testKeys();
    peers = await fakePeers(keys.jwk, {
      '/internal/audit': { ok: true },
      '/internal/notify': { delivered: 1 },
      '/internal/users/': ({ path }) => {
        const uid = path.split('/')[3]!;
        const p = profiles[uid];
        return p ? { user: { id: uid, fullName: `User ${uid.slice(-3)}`, role: p.role, departmentId: p.departmentId, active: true }, capabilities: p.capabilities } : undefined;
      },
      '/internal/spaces': ({ path }) => {
        const sid = path.split('/')[3];
        if (!sid) return { items: spaces };
        const s = spaces.find((x) => x.id === sid);
        return s ? { space: s } : undefined;
      },
    });
    for (const name of ['USER', 'CAMPUS', 'NOTIFICATION']) process.env[`${name}_SERVICE_URL`] = peers.url;
    const { buildApp } = await import('../src/main.js');
    ctx = await buildApp({ jobs: false });
    await resetSchema(ctx.sql);
    for (const [uid, p] of Object.entries(profiles)) tokens[uid] = await keys.sign(uid, p.role as never);
    tokens[STUDENT] = await keys.sign(STUDENT, 'student');
    svcToken = await signServiceToken('campus', process.env.INTERNAL_SERVICE_SECRET!);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await peers?.close();
  });

  const req = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, who: string, payload?: object) =>
    ctx.app.inject({ method, url, headers: auth(tokens[who]!), ...(payload ? { payload } : {}) });
  const internal = (url: string, payload: object) => ctx.app.inject({ method: 'POST', url, headers: { authorization: `Service ${svcToken}` }, payload });
  const tryDoor = (who: string, spaceId = LAB) => req('POST', '/attempts', who, { spaceId });
  const sawCall = async (pred: (c: { path: string; body: unknown }) => boolean) => {
    for (let i = 0; i < 50; i++) {
      if (peers.calls.some(pred)) return true;
      await new Promise((r) => setTimeout(r, 20));
    }
    return false;
  };
  const allDays = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];

  it('lets only administrators set lab policies', async () => {
    const policy = { restricted: true, allowedRoles: ['instructor', 'teaching_assistant'], departmentIds: [D2], days: allDays, openTime: '00:00', closeTime: '23:59' };
    expect((await req('PUT', `/policies/${LAB}`, INSTR_IN, policy)).statusCode).toBe(403);
    expect((await req('PUT', `/policies/${LAB}`, IT, policy)).statusCode).toBe(403);
    expect((await req('PUT', `/policies/${LAB}`, ADMIN, policy)).statusCode).toBe(200);
    expect((await req('PUT', `/policies/${ROOM}`, ADMIN, policy)).json().error.code).toBe('not_laboratory');
    // Physics is open 08:00–16:00 campus time, Sunday to Thursday.
    const hours = { ...policy, days: ['sun', 'mon', 'tue', 'wed', 'thu'], openTime: '08:00', closeTime: '16:00' };
    expect((await req('PUT', `/policies/${LAB_HOURS}`, ADMIN, hours)).statusCode).toBe(200);
    // IT can read policies (for investigations) but not grant access.
    expect((await req('GET', '/policies', IT)).statusCode).toBe(200);
    expect((await req('POST', '/grants', IT, { userId: TA, spaceId: LAB, kind: 'permanent', reason: 'Trying as IT' })).statusCode).toBe(403);
  });

  it('keeps a teaching assistant out of a restricted lab and alerts IT (scenario 8)', async () => {
    const res = await tryDoor(TA);
    expect(res.statusCode).toBe(200);
    const out = res.json();
    expect(out.decision).toBe('denied');
    expect(out.reason).toBe('denied_ta_needs_grant');
    expect(out.doorAction).toBe('keep_locked');
    expect(out.source).toBe('simulated');
    expect(out.alerts).toHaveLength(1);
    const alert = (await req('GET', `/alerts/${out.alerts[0]}`, IT)).json().alert;
    expect(alert.kind).toBe('ta_restricted_lab');
    expect(alert.severity).toBe('high');
    expect(await sawCall((c) => c.path === '/internal/notify' && (c.body as { type: string; roles?: string[] }).type === 'access_alert' && !!(c.body as { roles: string[] }).roles?.includes('it_administrator'))).toBe(true);
    // An instructor of the lab's department gets in.
    expect((await tryDoor(INSTR_IN)).json().decision).toBe('granted');
    // A TA without the capability cannot even ask for access.
    const ask = await req('POST', '/access-requests', TA, { spaceId: LAB, ...soon(), reason: 'Need to prepare the practical session.' });
    expect(ask.json().error.code).toBe('capability_required');
  });

  it('refuses an instructor outside the department, then honours an approved temporary grant (scenario 9)', async () => {
    const refused = (await tryDoor(INSTR_OUT)).json();
    expect(refused.reason).toBe('denied_department');
    expect(refused.doorAction).toBe('keep_locked');

    const w = soon();
    const ask = await req('POST', '/access-requests', INSTR_OUT, { spaceId: LAB, ...w, reason: 'Joint experiment with the chemistry department.' });
    expect(ask.statusCode).toBe(201);
    expect(ask.json().request.outsideDepartment).toBe(true);
    const rid = ask.json().request.id as string;
    expect((await req('POST', `/access-requests/${rid}/review`, INSTR_IN, { approve: true })).statusCode).toBe(403);
    expect((await req('POST', `/access-requests/${rid}/review`, ADMIN, { approve: false })).json().error.code).toBe('reason_required');
    const ok = await req('POST', `/access-requests/${rid}/review`, ADMIN, { approve: true, note: 'For the joint experiment.' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().request.grantId).toBeTruthy();
    expect((await req('POST', `/access-requests/${rid}/review`, ADMIN, { approve: true })).json().error.code).toBe('request_closed');

    const allowed = (await tryDoor(INSTR_OUT)).json();
    expect(allowed.decision).toBe('granted');
    expect(allowed.reason).toBe('granted_grant');
    expect(allowed.doorAction).toBe('unlock');
    // After the grant ends, the door stays locked again.
    const later = await internal('/internal/hardware-events', { userId: INSTR_OUT, spaceId: LAB, at: new Date(Date.parse(w.endsAt) + 60_000).toISOString(), physicalResult: 'stayed_locked' });
    expect(later.json().decision).toBe('denied');
    expect(later.json().source).toBe('verified_hardware');
    // Revoking the grant closes it now.
    const grants = (await req('GET', `/grants?userId=${INSTR_OUT}`, ADMIN)).json().items;
    expect(grants).toHaveLength(1);
    expect(grants[0].kind).toBe('temporary');
    expect((await req('DELETE', `/grants/${grants[0].id}`, ADMIN)).statusCode).toBe(200);
    expect((await tryDoor(INSTR_OUT)).json().decision).toBe('denied');
  });

  it('checks the lab’s days and hours', async () => {
    // A Wednesday at 07:00 UTC is inside 08:00–16:00 in Cairo; 19:00 UTC is outside.
    const wed = (h: number) => {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + ((3 - d.getUTCDay() + 7) % 7) + 7);
      d.setUTCHours(h, 0, 0, 0);
      return d.toISOString();
    };
    expect((await internal('/internal/hardware-events', { userId: INSTR_IN, spaceId: LAB_HOURS, at: wed(7) })).json().reason).toBe('granted_policy');
    const late = (await internal('/internal/hardware-events', { userId: INSTR_IN, spaceId: LAB_HOURS, at: wed(19) })).json();
    expect(late.reason).toBe('denied_outside_hours');
    expect(late.doorAction).toBe('keep_locked');
  });

  it('raises a critical alert for repeated refusals and for a door that opened after a refusal', async () => {
    await tryDoor(STUDENT).then((r) => expect(r.statusCode).toBe(403)); // students have no lab access route at all
    for (let i = 0; i < 2; i++) await tryDoor(TA);
    const third = (await tryDoor(TA)).json();
    const kinds = await Promise.all(third.alerts.map(async (a: string) => (await req('GET', `/alerts/${a}`, IT)).json().alert.kind));
    expect(kinds).toContain('repeated_attempts');

    const forced = (await internal('/internal/hardware-events', { userId: INSTR_OUT, spaceId: LAB, physicalResult: 'opened' })).json();
    expect(forced.decision).toBe('denied');
    expect(forced.doorAction).toBe('keep_locked'); // a refusal never becomes an unlock
    const alerts = (await req('GET', '/alerts?kind=forced_entry', IT)).json().items;
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('critical');
    expect(alerts[0].source).toBe('verified_hardware');

    // Simulated and verified events stay apart in the log.
    const simulated = (await req('GET', '/attempts?source=simulated', IT)).json().items;
    const verified = (await req('GET', '/attempts?source=verified_hardware', IT)).json().items;
    expect(simulated.every((a: { source: string }) => a.source === 'simulated')).toBe(true);
    expect(verified.length).toBeGreaterThanOrEqual(3);
    // The database refuses an unlock recorded for a refusal, and refuses edits to the log.
    await expect(ctx.sql`update access_attempts set decision = 'granted' where id = ${forced.attemptId}`).rejects.toThrow();
    await expect(
      ctx.sql`insert into access_attempts (user_id, user_name, role, space_id, space_name, decision, reason, source, door_action) values (${TA}, 'x', 'teaching_assistant', ${LAB}, 'x', 'denied', 'denied_role', 'simulated', 'unlock')`,
    ).rejects.toThrow();
  });

  it('lets IT acknowledge and resolve an alert only with a written note (scenario 10)', async () => {
    const [alert] = (await req('GET', '/alerts?kind=forced_entry', IT)).json().items;
    expect((await req('GET', '/alerts', INSTR_IN)).statusCode).toBe(403);
    expect((await req('PATCH', `/alerts/${alert.id}`, ADMIN, { status: 'acknowledged' })).statusCode).toBe(403);
    const ack = await req('PATCH', `/alerts/${alert.id}`, IT, { status: 'acknowledged' });
    expect(ack.json().alert.status).toBe('acknowledged');
    expect(ack.json().alert.acknowledgedBy).toBe(IT);
    expect((await req('PATCH', `/alerts/${alert.id}`, IT, { status: 'resolved' })).json().error.code).toBe('note_required');
    const done = await req('PATCH', `/alerts/${alert.id}`, IT, { status: 'resolved', note: 'Door sensor fault; replaced the reed switch.' });
    expect(done.json().alert.status).toBe('resolved');
    const detail = (await req('GET', `/alerts/${alert.id}`, IT)).json();
    expect(detail.notes.map((n: { statusChange: string }) => n.statusChange)).toEqual(['acknowledged', 'resolved']);
    expect(detail.related.length).toBeGreaterThan(0);
    const open = (await req('GET', '/alerts', IT)).json();
    expect(open.items.some((a: { id: string }) => a.id === alert.id)).toBe(false);
  });

  it('answers other services about lab eligibility and accepts system alerts', async () => {
    const el = await internal('/internal/check-eligibility', { userId: INSTR_OUT, spaceIds: [LAB, LAB_HOURS] });
    expect(el.json().permitted).toEqual([]);
    const el2 = await internal('/internal/check-eligibility', { userId: INSTR_IN, spaceIds: [LAB, LAB_HOURS] });
    expect(el2.json().permitted.sort()).toEqual([LAB, LAB_HOURS].sort());
    const sys = await internal('/internal/alerts', { kind: 'maintenance_pattern', severity: 'medium', title: 'Three tickets', spaceId: LAB, dedupeKey: 'x1' });
    const again = await internal('/internal/alerts', { kind: 'maintenance_pattern', severity: 'medium', title: 'Three tickets', spaceId: LAB, dedupeKey: 'x1' });
    expect(again.json().id).toBe(sys.json().id);
    expect((await req('GET', `/alerts/${sys.json().id}`, IT)).json().alert.occurrences).toBe(2);
    expect((await ctx.app.inject({ method: 'POST', url: '/internal/alerts', payload: {} })).statusCode).toBe(401);
  });
});

function soon() {
  const s = Date.now() - 60_000;
  return { startsAt: new Date(s).toISOString(), endsAt: new Date(s + 3 * 3600_000).toISOString() };
}
