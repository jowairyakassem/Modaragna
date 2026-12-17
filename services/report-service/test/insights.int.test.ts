/** The insight endpoints over a real database, with the source services faked. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakePeers, testKeys, useTestDatabase } from '@modaragna/service-kit/testing';

const hasDb = useTestDatabase();
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const B1 = id(801), B2 = id(802), D1 = id(901);

describe.skipIf(!hasDb)('Report Service insights', () => {
  let ctx: Awaited<ReturnType<typeof import('../src/main.js').buildApp>>;
  let peers: Awaited<ReturnType<typeof fakePeers>>;
  let campus: Awaited<ReturnType<typeof fakePeers>>;
  let allocation: Awaited<ReturnType<typeof fakePeers>>;
  const t: Record<string, string> = {};
  const rooms = [
    { id: id(101), name: 'E101', nameAr: null, kind: 'classroom', capacity: 40, status: 'available', buildingId: B1, buildingCode: 'ENG', buildingName: 'Eng', departmentId: D1, floor: 1, equipment: [] },
    { id: id(102), name: 'E102', nameAr: null, kind: 'classroom', capacity: 80, status: 'maintenance', buildingId: B1, buildingCode: 'ENG', buildingName: 'Eng', departmentId: D1, floor: 1, equipment: [] },
    { id: id(103), name: 'Lab', nameAr: null, kind: 'laboratory', capacity: 20, status: 'available', buildingId: B2, buildingCode: 'SCI', buildingName: 'Sci', departmentId: null, floor: 1, equipment: [] },
  ];
  const now = Date.now();

  beforeAll(async () => {
    const keys = await testKeys();
    peers = await fakePeers(keys.jwk, {
      '/internal/audit': { ok: true },
      '/internal/departments': { items: [{ id: D1, code: 'EE', name: 'Electrical', nameAr: null }] },
      '/internal/users/staff': { items: [] },
      '/internal/sessions': { items: [{ id: id(701), roomId: id(101), weekday: 'sun', startMin: 600, endMin: 720, instructorId: id(2), courseId: id(601) }] },
      '/internal/reservations': { items: [] },
    });
    // Several services answer /internal/stats with different shapes, so each gets its own fake.
    campus = await fakePeers(keys.jwk, {
      '/internal/stats': ({ path }: { path: string }) => (path === '/internal/stats' ? { rooms, buildings: [{ id: B1, code: 'ENG', name: 'Eng', nameAr: null, departmentId: D1 }, { id: B2, code: 'SCI', name: 'Sci', nameAr: null, departmentId: null }], maintenance: [{ category: 'electrical', severity: 'high', status: 'open', n: 1 }] } : undefined),
      '/internal/departments': { items: [{ id: D1, code: 'EE', name: 'Electrical', nameAr: null }] },
    });
    allocation = await fakePeers(keys.jwk, {
      '/internal/stats': {
        requests: [
          { id: id(1001), requesterId: id(2), requesterName: 'Dr A', requesterRole: 'instructor', departmentId: D1, kind: 'larger_room', purpose: 'exam', roomType: 'classroom', status: 'pending', priorityScore: 82, emergency: true, students: 70, requestedSpaceId: null, allocatedSpaceId: null, currentSpaceId: id(101), preferredBuildingId: null, startsAt: new Date(now + 86400_000).toISOString(), endsAt: new Date(now + 90000_000).toISOString(), submittedAt: new Date(now - 3600_000).toISOString(), decidedAt: null },
          { id: id(1002), requesterId: id(3), requesterName: 'Dr B', requesterRole: 'instructor', departmentId: null, kind: 'laboratory', purpose: 'lab', roomType: 'laboratory', status: 'approved', priorityScore: 40, emergency: false, students: 15, requestedSpaceId: id(103), allocatedSpaceId: id(103), currentSpaceId: null, preferredBuildingId: null, startsAt: new Date(now + 86400_000).toISOString(), endsAt: new Date(now + 90000_000).toISOString(), submittedAt: new Date(now - 7200_000).toISOString(), decidedAt: new Date(now - 3600_000).toISOString() },
        ],
        urgentIds: [id(1001)], conflicts: [],
      },
      '/internal/reservations': { items: [] },
      '/internal/recommend': { items: [{ spaceId: id(101), rank: 1 }] },
    });
    for (const n of ['USER', 'TIMETABLE', 'PREDICTION', 'OCCUPANCY', 'ENERGY', 'ATTENDANCE']) process.env[`${n}_SERVICE_URL`] = peers.url;
    process.env.CAMPUS_SERVICE_URL = campus.url;
    process.env.ALLOCATION_SERVICE_URL = allocation.url;
    process.env.ACCESS_SERVICE_URL = 'http://127.0.0.1:9'; // down: its sections must say so, not show zeros
    delete process.env.ANTHROPIC_API_KEY;
    const { buildApp } = await import('../src/main.js');
    ctx = await buildApp();
    t.admin = await keys.sign(id(1), 'administrator');
    t.it = await keys.sign(id(4), 'it_administrator');
    t.instructor = await keys.sign(id(2), 'instructor');
    t.student = await keys.sign(id(5), 'student');
  });
  afterAll(async () => {
    await ctx?.app.close();
    await Promise.all([peers?.close(), campus?.close(), allocation?.close()]);
  });
  const get = (url: string, who: string) => ctx.app.inject({ method: 'GET', url, headers: { cookie: `mod_at=${t[who]}` } });

  it('serves the campus dashboard to administrators and IT only', async () => {
    expect((await get('/insights/campus', 'instructor')).statusCode).toBe(403);
    expect((await get('/insights/campus', 'student')).statusCode).toBe(403);
    expect((await get('/insights/campus', 'it')).statusCode).toBe(200);
    const d = (await get('/insights/campus', 'admin')).json();
    expect(d.kpis).toMatchObject({ rooms: 3, available: 2, maintenance: 1, requests: 2, openRequests: 1, urgentRequests: 1, approved: 1, approvalRate: 100, openMaintenance: 1 });
    expect(d.unavailable).toEqual(['access']);
    expect(d.kpis.accessDenied).toBeNull();
    expect(d.utilisation.rows[0].roomId).toBe(id(101));
    expect(d.insights.map((i: { code: string }) => i.code)).toContain('urgent_requests');
  });

  it('applies building and room-type filters', async () => {
    const d = (await get(`/insights/campus?buildingId=${B2}&roomType=laboratory`, 'admin')).json();
    // The fake campus ignores filters; the report still keeps only requests for rooms in scope.
    expect(d.requests.byStatus).toEqual(expect.arrayContaining([{ key: 'approved', n: 1 }]));
    expect((await get('/insights/campus?from=2026-02-01&to=2026-01-01', 'admin')).statusCode).toBe(400);
  });

  it('keeps forecasts for administrators and explains the method', async () => {
    expect((await get('/insights/forecast', 'it')).statusCode).toBe(403);
    const f = (await get('/insights/forecast?weeks=4', 'admin')).json();
    expect(f.method.trend).toBe('least_squares_weekly_counts');
    expect(f.demand[0].forecast).toHaveLength(4);
    expect(f.demand[0].confidence).toBe('low');
  });

  it('answers with labelled rules when AI is off, using only tools the role may use', async () => {
    const ask = (who: string, question: string) => ctx.app.inject({ method: 'POST', url: '/insights/assistant', headers: { cookie: `mod_at=${t[who]}` }, payload: { question } });
    expect((await ask('instructor', 'Which rooms are busiest?')).statusCode).toBe(403);
    const r = (await ask('admin', 'Which rooms are busiest this month?')).json();
    expect(r.mode).toBe('rules');
    expect(r.calls[0].tool).toBe('room_utilisation');
    expect(r.data.data.rows[0].roomId).toBe(id(101));
    const it_ = (await ask('it', 'Show me the forecast for next week')).json();
    expect(it_.tools).not.toContain('utilisation_forecast');
    expect(it_.calls[0].tool).not.toBe('utilisation_forecast');
  });
});
