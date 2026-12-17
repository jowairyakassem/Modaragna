/**
 * Integration tests: the real Campus Service over a real Postgres database, with its peers faked.
 * Needs the test database (scripts/test-db.sh); skipped with a message when none is configured.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakePeers, resetSchema, testKeys, useTestDatabase } from '@modaragna/service-kit/testing';

const hasDb = useTestDatabase();

describe.skipIf(!hasDb)('Campus Service with a real database', () => {
  let ctx: Awaited<ReturnType<typeof import('../src/main.js').buildApp>>;
  let peers: Awaited<ReturnType<typeof fakePeers>>;
  let it_: string;
  let student: string;
  let itAdmin: string;
  let instructor: string;
  let buildingId: string;
  const auth = (token: string) => ({ cookie: `mod_at=${token}` });

  beforeAll(async () => {
    const keys = await testKeys();
    // Occupancy and attendance are "down" (no answer configured), so history checks cannot be confirmed.
    peers = await fakePeers(keys.jwk, { '/internal/audit': { ok: true }, '/internal/cameras': { ok: true }, '/internal/spaces': { ok: true }, '/internal/notify': { delivered: 1 }, '/internal/alerts': { ok: true } });
    for (const name of ['USER', 'EXTERNALS', 'OCCUPANCY', 'ATTENDANCE', 'ALLOCATION', 'ACCESS', 'NOTIFICATION']) process.env[`${name}_SERVICE_URL`] = peers.url;
    const { buildApp } = await import('../src/main.js');
    ctx = await buildApp();
    await resetSchema(ctx.sql);
    it_ = await keys.sign('00000000-0000-4000-8000-000000000001', 'administrator');
    itAdmin = await keys.sign('00000000-0000-4000-8000-000000000003', 'it_administrator');
    instructor = await keys.sign('00000000-0000-4000-8000-000000000004', 'instructor');
    student = await keys.sign('00000000-0000-4000-8000-000000000002', 'student');
  });
  afterAll(async () => {
    await ctx?.app.close();
    await peers?.close();
  });

  const post = (url: string, token: string, payload: object) => ctx.app.inject({ method: 'POST', url, headers: auth(token), payload });
  const building = { code: 'TST', name: 'Test Hall', latitude: 30, longitude: 31, planX: 10, planY: 10, planW: 100, planH: 80 };

  it('lets only administrators change the campus model and records the change', async () => {
    expect((await post('/buildings', student, building)).statusCode).toBe(403);
    const res = await post('/buildings', it_, building);
    expect(res.statusCode).toBe(201);
    buildingId = res.json().building.id;
    expect(peers.calls.some((c) => c.path === '/internal/audit' && (c.body as { action: string }).action === 'building_created')).toBe(true);
    const dup = await post('/buildings', it_, building);
    expect(dup.json().error.code).toBe('code_taken');
  });

  it('never allows occupancy counting in classrooms or laboratories (FR 4.7)', async () => {
    const room = (await post('/spaces', it_, { buildingId, name: 'Room 1', kind: 'classroom', floor: 1, capacity: 30 })).json().space;
    const lab = (await post('/spaces', it_, { buildingId, name: 'Lab 1', kind: 'laboratory', floor: 1, capacity: 20 })).json().space;
    for (const spaceId of [room.id, lab.id]) {
      const res = await post('/cameras', it_, { spaceId, label: 'C1', purpose: 'occupancy' });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('purpose_not_allowed');
    }
    expect((await post('/cameras', it_, { spaceId: room.id, label: 'ATT-1', purpose: 'attendance' })).statusCode).toBe(201);
  });

  it('keeps attendance cameras out of shared areas', async () => {
    const hall = (await post('/spaces', it_, { buildingId, name: 'Lobby', kind: 'shared_area', areaType: 'entrance', floor: 0, capacity: 50 })).json().space;
    const res = await post('/cameras', it_, { spaceId: hall.id, label: 'X', purpose: 'attendance' });
    expect(res.json().error.code).toBe('purpose_not_allowed');
    expect((await post('/cameras', it_, { spaceId: hall.id, label: 'OCC-1', purpose: 'occupancy' })).statusCode).toBe(201);
  });

  it('needs an area type for shared areas', async () => {
    const res = await post('/spaces', it_, { buildingId, name: 'Corridor', kind: 'shared_area', floor: 0, capacity: 10 });
    expect(res.statusCode).toBe(400);
  });

  it('refuses to change a space type while it has cameras', async () => {
    const [room] = await ctx.sql`select id from spaces where name = 'Room 1'`;
    const res = await ctx.app.inject({
      method: 'PATCH', url: `/spaces/${room!.id}`, headers: auth(it_),
      payload: { buildingId, name: 'Room 1', kind: 'shared_area', areaType: 'lounge', floor: 1, capacity: 30 },
    });
    expect(res.json().error.code).toBe('kind_has_cameras');
  });

  it('asks for confirmation before deleting a space whose history cannot be checked (FR 3.5)', async () => {
    const [lab] = await ctx.sql`select id from spaces where name = 'Lab 1'`;
    const first = await ctx.app.inject({ method: 'DELETE', url: `/spaces/${lab!.id}`, headers: auth(it_) });
    expect(first.statusCode).toBe(409);
    expect(first.json().error.code).toBe('confirmation_required');
    const confirmed = await ctx.app.inject({ method: 'DELETE', url: `/spaces/${lab!.id}?confirm=true`, headers: auth(it_) });
    expect(confirmed.statusCode).toBe(200);
  });

  it('refuses to delete a building that still has spaces', async () => {
    const res = await ctx.app.inject({ method: 'DELETE', url: `/buildings/${buildingId}`, headers: auth(it_) });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('building_has_spaces');
  });

  it('lets every signed-in role read the campus, and nobody anonymous', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/buildings', headers: auth(student) })).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: 'GET', url: '/buildings' })).statusCode).toBe(401);
  });

  /* ---------------- Smart campus ---------------- */
  const patch = (url: string, token: string, payload: object) => ctx.app.inject({ method: 'PATCH', url, headers: auth(token), payload });

  it('manages departments and links them to buildings (administrator only)', async () => {
    expect((await post('/departments', itAdmin, { code: 'CS', name: 'Computer Science' })).statusCode).toBe(403);
    const res = await post('/departments', it_, { code: 'cs', name: 'Computer Science', nameAr: 'علوم الحاسب' });
    expect(res.statusCode).toBe(201);
    expect(res.json().department.code).toBe('CS');
    expect((await post('/departments', it_, { code: 'CS', name: 'Again' })).json().error.code).toBe('code_taken');
    const dept = res.json().department.id as string;
    const link = await ctx.app.inject({ method: 'PUT', url: `/buildings/${buildingId}/department`, headers: auth(it_), payload: { departmentId: dept } });
    expect(link.statusCode).toBe(200);
    const del = await ctx.app.inject({ method: 'DELETE', url: `/departments/${dept}`, headers: auth(it_) });
    expect(del.json().error.code).toBe('department_in_use');
    const internal = await ctx.app.inject({ method: 'GET', url: `/internal/departments/${crypto.randomUUID()}` });
    expect(internal.statusCode).toBe(401);
  });

  it('lets IT keep equipment lists but not move a room to another department', async () => {
    const [room] = await ctx.sql`select id from spaces where name = 'Room 1'`;
    const ok = await patch(`/spaces/${room!.id}/details`, itAdmin, { equipment: ['projector', 'projector', 'smart_board'] });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().space.equipment).toEqual(['projector', 'smart_board']);
    const bad = await patch(`/spaces/${room!.id}/details`, itAdmin, { departmentId: null });
    expect(bad.statusCode).toBe(403);
    const unknown = await patch(`/spaces/${room!.id}/details`, itAdmin, { equipment: ['teleporter'] });
    expect(unknown.statusCode).toBe(400);
  });

  it('takes a room out of service while a blocking ticket is open and tells the allocation service', async () => {
    const [room] = await ctx.sql`select id from spaces where name = 'Room 1'`;
    // An instructor reports a fault but cannot take the room out of service.
    const reported = await post('/maintenance', instructor, { spaceId: room!.id, category: 'equipment', severity: 'medium', title: 'Projector flickers', makesUnavailable: true });
    expect(reported.statusCode).toBe(201);
    expect(reported.json().ticket.makesUnavailable).toBe(false);
    const res = await post('/maintenance', itAdmin, { spaceId: room!.id, category: 'electrical', severity: 'high', title: 'No power in the room', makesUnavailable: true });
    expect(res.statusCode).toBe(201);
    const [s1] = await ctx.sql`select status from spaces where id = ${room!.id as string}`;
    expect(s1!.status).toBe('maintenance');
    expect(peers.calls.some((c) => c.path === `/internal/spaces/${room!.id}/status` && (c.body as { status: string }).status === 'maintenance')).toBe(true);
    // The room cannot be marked available while the ticket is open.
    const early = await patch(`/spaces/${room!.id}/status`, it_, { status: 'available' });
    expect(early.json().error.code).toBe('open_maintenance');
    // Resolving needs a description of the work.
    const noText = await patch(`/maintenance/${res.json().ticket.id}`, itAdmin, { status: 'resolved' });
    expect(noText.json().error.code).toBe('resolution_required');
    const done = await patch(`/maintenance/${res.json().ticket.id}`, itAdmin, { status: 'resolved', resolution: 'Breaker replaced' });
    expect(done.statusCode).toBe(200);
    const [s2] = await ctx.sql`select status from spaces where id = ${room!.id as string}`;
    expect(s2!.status).toBe('available');
    // The instructor sees only their own ticket.
    const mine = await ctx.app.inject({ method: 'GET', url: '/maintenance?status=all', headers: auth(instructor) });
    expect(mine.json().items).toHaveLength(1);
  });

  it('raises a maintenance pattern alert after repeated faults in one room', async () => {
    const [room] = await ctx.sql`select id from spaces where name = 'Room 1'`;
    await post('/maintenance', itAdmin, { spaceId: room!.id, category: 'hvac', severity: 'low', title: 'Too warm again' });
    expect(peers.calls.some((c) => c.path === '/internal/alerts' && (c.body as { kind: string }).kind === 'maintenance_pattern')).toBe(true);
  });
});
