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
  let buildingId: string;
  const auth = (token: string) => ({ cookie: `mod_at=${token}` });

  beforeAll(async () => {
    const keys = await testKeys();
    // Occupancy and attendance are "down" (no answer configured), so history checks cannot be confirmed.
    peers = await fakePeers(keys.jwk, { '/internal/audit': { ok: true }, '/internal/cameras': { ok: true } });
    for (const name of ['USER', 'EXTERNALS', 'OCCUPANCY', 'ATTENDANCE']) process.env[`${name}_SERVICE_URL`] = peers.url;
    const { buildApp } = await import('../src/main.js');
    ctx = await buildApp();
    await resetSchema(ctx.sql);
    it_ = await keys.sign('00000000-0000-4000-8000-000000000001', 'it_administrator');
    student = await keys.sign('00000000-0000-4000-8000-000000000002', 'student');
  });
  afterAll(async () => {
    await ctx?.app.close();
    await peers?.close();
  });

  const post = (url: string, token: string, payload: object) => ctx.app.inject({ method: 'POST', url, headers: auth(token), payload });
  const building = { code: 'TST', name: 'Test Hall', latitude: 30, longitude: 31, planX: 10, planY: 10, planW: 100, planH: 80 };

  it('lets only IT change the campus model and records the change', async () => {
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
});
