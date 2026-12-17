/**
 * Integration tests: the real User Service over a real Postgres database.
 * Needs the test database (scripts/test-db.sh); skipped with a message when none is configured.
 */
import { generateKeyPairSync, createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hash } from '@node-rs/argon2';
import { fakePeers, resetSchema, testKeys, useTestDatabase } from '@modaragna/service-kit/testing';

const hasDb = useTestDatabase();
const PASSWORD = 'Correct-horse-42';

describe.skipIf(!hasDb)('User Service with a real database', () => {
  let app: Awaited<ReturnType<typeof import('../src/app.js').buildApp>>['app'];
  let sql: Awaited<ReturnType<typeof import('../src/app.js').buildApp>>['sql'];
  const ids: Record<string, string> = {};
  const DEPT = '11111111-1111-4111-8111-111111111111';
  let peers: Awaited<ReturnType<typeof fakePeers>>;

  // Sign-in is rate limited per address; give each test request its own.
  let n = 0;
  const login = (email: string, password = PASSWORD) =>
    app.inject({ method: 'POST', url: '/auth/login', payload: { email, password }, remoteAddress: `10.0.0.${++n}` });
  const cookieOf = (res: { cookies: { name: string; value: string }[] }, name: string) => res.cookies.find((c) => c.name === name)?.value;
  const as = async (email: string) => {
    const res = await login(email);
    expect(res.statusCode).toBe(200);
    return { cookie: `mod_at=${cookieOf(res, 'mod_at')}; mod_rt=${cookieOf(res, 'mod_rt')}`, refresh: cookieOf(res, 'mod_rt')! };
  };

  beforeAll(async () => {
    // The Campus Registry knows one department.
    peers = await fakePeers((await testKeys()).jwk, { [`/internal/departments/${DEPT}`]: { department: { id: DEPT } } });
    process.env.CAMPUS_SERVICE_URL = peers.url;
    const { privateKey } = generateKeyPairSync('ed25519');
    process.env.JWT_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const { config } = await import('../src/config.js');
    const { buildApp } = await import('../src/app.js');
    const ctx = await buildApp(config(), { jobs: false });
    app = ctx.app;
    sql = ctx.sql;
    await resetSchema(sql);
    const pw = await hash(PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
    for (const [key, email, role] of [
      ['it', 'it@test.edu', 'it_administrator'],
      ['admin', 'admin@test.edu', 'administrator'],
      ['ta', 'ta@test.edu', 'teaching_assistant'],
      ['student', 'student@test.edu', 'student'],
      ['instructor', 'teacher@test.edu', 'instructor'],
    ] as const) {
      const [u] = await sql`insert into users (email, full_name, role, student_number) values (${email}, ${key}, ${role}, ${role === 'student' ? '2026001' : null}) returning id`;
      ids[key] = String(u!.id);
      await sql`insert into credentials (user_id, password_hash) values (${ids[key]!}, ${pw})`;
    }
  });
  afterAll(async () => {
    await app?.close();
    await peers?.close();
  });

  it('signs in with httpOnly cookies and returns the profile', async () => {
    const res = await login('IT@test.edu ');
    expect(res.statusCode).toBe(200);
    const at = res.cookies.find((c) => c.name === 'mod_at')!;
    expect(at.httpOnly).toBe(true);
    expect(res.json().user).toMatchObject({ email: 'it@test.edu', role: 'it_administrator' });
    expect(JSON.stringify(res.json())).not.toContain('password');
  });

  it('counts down failed attempts, then locks the account for 15 minutes (FR 1.4)', async () => {
    for (let i = 1; i <= 4; i++) {
      const res = await login('teacher@test.edu', 'wrong-password-1');
      expect(res.statusCode).toBe(401);
      expect(res.json().error).toMatchObject({ code: 'invalid_credentials', details: { remaining: 5 - i } });
    }
    expect((await login('teacher@test.edu', 'wrong-password-1')).json().error.code).toBe('account_locked');
    // Even the right password is refused while locked.
    expect((await login('teacher@test.edu')).json().error.code).toBe('account_locked');
    const [audit] = await sql`select count(*)::int as n from audit_events where action = 'account_locked'`;
    expect(audit!.n).toBe(1);
  });

  it('lets IT unlock the account', async () => {
    const it_ = await as('it@test.edu');
    const res = await app.inject({ method: 'POST', url: `/users/${ids.instructor}/unlock`, headers: { cookie: it_.cookie } });
    expect(res.statusCode).toBe(200);
    expect((await login('teacher@test.edu')).statusCode).toBe(200);
  });

  it('answers an unknown email exactly like a wrong password', async () => {
    const res = await login('nobody@test.edu', 'whatever-123');
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('invalid_credentials');
  });

  it('refuses account management to anyone but administrators (FR 2.1)', async () => {
    const student = await as('student@test.edu');
    const res = await app.inject({ method: 'GET', url: '/users', headers: { cookie: student.cookie } });
    expect(res.statusCode).toBe(403);
    const [denied] = await sql`select count(*)::int as n from audit_events where action = 'access_denied' and user_id = ${ids.student!}`;
    expect(denied!.n).toBeGreaterThanOrEqual(1);
  });

  it('lets IT look accounts up but not create or change them', async () => {
    const it_ = await as('it@test.edu');
    expect((await app.inject({ method: 'GET', url: '/users', headers: { cookie: it_.cookie } })).statusCode).toBe(200);
    const create = await app.inject({ method: 'POST', url: '/users', headers: { cookie: it_.cookie }, payload: { email: 'x@test.edu', fullName: 'X Person', role: 'student' } });
    expect(create.statusCode).toBe(403);
    const change = await app.inject({ method: 'PATCH', url: `/users/${ids.student}`, headers: { cookie: it_.cookie }, payload: { role: 'administrator' } });
    expect(change.statusCode).toBe(403);
  });

  it('creates a teaching assistant in a department and grants a capability until a date', async () => {
    const admin = await as('admin@test.edu');
    const res = await app.inject({ method: 'POST', url: '/users', headers: { cookie: admin.cookie }, payload: { email: 'new.ta@test.edu', fullName: 'New TA', role: 'teaching_assistant', departmentId: DEPT } });
    expect(res.statusCode).toBe(201);
    const id = res.json().user.id as string;
    const [row] = await sql`select department_id from users where id = ${id}`;
    expect(row!.departmentId).toBe(DEPT);
    const until = new Date(Date.now() + 7 * 86400_000).toISOString();
    const grant = await app.inject({ method: 'PUT', url: `/users/${id}/capabilities`, headers: { cookie: admin.cookie }, payload: { capability: 'rooms.request', expiresAt: until } });
    expect(grant.statusCode).toBe(200);
    const detail = await app.inject({ method: 'GET', url: `/users/${id}`, headers: { cookie: admin.cookie } });
    expect(detail.json().capabilities).toHaveLength(1);
    // Students cannot hold these rights.
    const bad = await app.inject({ method: 'PUT', url: `/users/${ids.student}/capabilities`, headers: { cookie: admin.cookie }, payload: { capability: 'labs.request' } });
    expect(bad.json().error.code).toBe('capability_not_applicable');
    const revoke = await app.inject({ method: 'DELETE', url: `/users/${id}/capabilities/rooms.request`, headers: { cookie: admin.cookie } });
    expect(revoke.statusCode).toBe(200);
    const [audit] = await sql`select count(*)::int as n from audit_events where action in ('capability_granted','capability_revoked')`;
    expect(audit!.n).toBe(2);
  });

  it('creates an account without a usable password and refuses duplicates', async () => {
    const it_ = await as('admin@test.edu');
    const body = { email: 'new.person@test.edu', fullName: 'New Person', role: 'facility_manager' };
    const res = await app.inject({ method: 'POST', url: '/users', headers: { cookie: it_.cookie }, payload: body });
    expect(res.statusCode).toBe(201);
    const id = res.json().user.id as string;
    // A set-password link was created for the welcome email, valid for 3 days.
    const [link] = await sql`select expires_at from password_resets where user_id = ${id}`;
    expect(new Date(link!.expiresAt as string).getTime() - Date.now()).toBeGreaterThan(71 * 3600_000);
    const dup = await app.inject({ method: 'POST', url: '/users', headers: { cookie: it_.cookie }, payload: body });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe('email_taken');
  });

  it('ends every session of a person whose role changes (US6)', async () => {
    const student = await as('student@test.edu');
    const it_ = await as('admin@test.edu');
    const res = await app.inject({ method: 'PATCH', url: `/users/${ids.student}`, headers: { cookie: it_.cookie }, payload: { role: 'instructor' } });
    expect(res.statusCode).toBe(200);
    const refresh = await app.inject({ method: 'POST', url: '/auth/refresh', headers: { cookie: `mod_rt=${student.refresh}` } });
    expect(refresh.statusCode).toBe(401);
    await app.inject({ method: 'PATCH', url: `/users/${ids.student}`, headers: { cookie: it_.cookie }, payload: { role: 'student', studentNumber: '2026001' } });
  });

  it('stops administrators from removing their own access', async () => {
    const it_ = await as('admin@test.edu');
    const res = await app.inject({ method: 'PATCH', url: `/users/${ids.admin}`, headers: { cookie: it_.cookie }, payload: { active: false } });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('self_change');
  });

  it('resets a password with a one-time link and signs out other devices (FR 1.3)', async () => {
    const other = await as('student@test.edu');
    const token = 'x'.repeat(43);
    await sql`insert into password_resets (token_hash, user_id, expires_at)
      values (${createHash('sha256').update(token).digest('hex')}, ${ids.student!}, now() + interval '30 minutes')`;
    const weak = await app.inject({ method: 'POST', url: '/auth/password-reset/confirm', payload: { token, password: 'short' } });
    expect(weak.statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: '/auth/password-reset/confirm', payload: { token, password: 'Brand-new-pass-7' } });
    expect(ok.statusCode).toBe(200);
    const again = await app.inject({ method: 'POST', url: '/auth/password-reset/confirm', payload: { token, password: 'Another-pass-88' } });
    expect(again.statusCode).toBe(400);
    expect((await login('student@test.edu', 'Brand-new-pass-7')).statusCode).toBe(200);
    const refresh = await app.inject({ method: 'POST', url: '/auth/refresh', headers: { cookie: `mod_rt=${other.refresh}` } });
    expect(refresh.statusCode).toBe(401);
  });

  it('keeps the audit trail append-only (FR 11.2)', async () => {
    await expect(sql`update audit_events set action = 'x'`).rejects.toThrow(/append-only/);
    await expect(sql`delete from audit_events`).rejects.toThrow(/12 months/);
  });

  it('filters the audit log by user and result', async () => {
    const it_ = await as('it@test.edu');
    const res = await app.inject({ method: 'GET', url: '/audit?user=teacher&result=failure', headers: { cookie: it_.cookie } });
    expect(res.statusCode).toBe(200);
    const items = res.json().items as { userEmail: string; result: string }[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.userEmail === 'teacher@test.edu' && i.result === 'failure')).toBe(true);
  });
});
