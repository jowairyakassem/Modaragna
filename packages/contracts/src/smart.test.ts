import { describe, expect, it } from 'vitest';
import { campusClock, compareRequests, decideAccess, DEFAULT_PRIORITY_WEIGHTS, hasCapability, priorityScore, roomRequestInput, tieBreakHash, type AccessPolicy } from './smart.js';

const now = new Date('2026-12-20T08:00:00Z');
const base = { emergency: false, students: 40, currentCapacity: 40, conflict: false, purpose: 'lecture' as const, startsAt: new Date('2027-01-20T08:00:00Z'), submittedAt: now, now };

describe('priority score', () => {
  it('is deterministic and explains every point', () => {
    const a = priorityScore(base);
    expect(priorityScore(base)).toEqual(a);
    expect(a.factors.map((f) => f.factor)).toEqual(['emergency', 'capacity', 'conflict', 'academic', 'timeSensitivity', 'waiting']);
    const sum = a.factors.reduce((s, f) => s + f.points, 0);
    expect(a.score).toBeCloseTo(sum, 0); // default weights add up to 100
    expect(a.factors.find((f) => f.factor === 'academic')!.points).toBeCloseTo(0.7 * DEFAULT_PRIORITY_WEIGHTS.academic);
  });

  it('ranks an emergency exam in an overfull room tomorrow far above a routine meeting next month', () => {
    const urgent = priorityScore({ ...base, emergency: true, students: 80, conflict: true, purpose: 'exam', startsAt: new Date(now.getTime() + 20 * 3600_000) });
    const routine = priorityScore({ ...base, purpose: 'meeting' });
    expect(urgent.score).toBeGreaterThan(90);
    expect(routine.score).toBeLessThan(10);
  });

  it('gives full capacity points at 50% overflow, and grows with waiting time', () => {
    expect(priorityScore({ ...base, students: 60 }).factors.find((f) => f.factor === 'capacity')!.points).toBe(DEFAULT_PRIORITY_WEIGHTS.capacity);
    const waited = priorityScore({ ...base, submittedAt: new Date(now.getTime() - 72 * 3600_000) });
    expect(waited.factors.find((f) => f.factor === 'waiting')!.points).toBe(DEFAULT_PRIORITY_WEIGHTS.waiting);
  });

  it('normalises custom weights to 0–100', () => {
    const w = { emergency: 10, capacity: 0, conflict: 0, academic: 0, timeSensitivity: 0, waiting: 0 };
    expect(priorityScore({ ...base, emergency: true }, w).score).toBe(100);
  });
});

describe('fair queue order', () => {
  it('orders by score, then earlier submission, then a fixed hash', () => {
    const t = '2026-12-01T10:00:00Z';
    expect(compareRequests({ id: 'a', score: 50, submittedAt: t }, { id: 'b', score: 60, submittedAt: t })).toBeGreaterThan(0);
    expect(compareRequests({ id: 'a', score: 60, submittedAt: '2026-12-01T09:00:00Z' }, { id: 'b', score: 60, submittedAt: t })).toBeLessThan(0);
    // Identical score and time: the hash decides, the same way every time and whatever the input order.
    const x = { id: '11111111-1111-4111-8111-111111111111', score: 60, submittedAt: t };
    const y = { id: '22222222-2222-4222-8222-222222222222', score: 60, submittedAt: t };
    const first = [x, y].sort(compareRequests)[0]!.id;
    expect([y, x].sort(compareRequests)[0]!.id).toBe(first);
    expect(first).toBe(tieBreakHash(x.id) < tieBreakHash(y.id) ? x.id : y.id);
  });
});

describe('lab access decision', () => {
  const lab = { id: 'L', kind: 'laboratory', status: 'available' as const, departmentId: 'chem' };
  const policy: AccessPolicy = { restricted: true, allowedRoles: ['instructor', 'teaching_assistant'], departmentIds: [], days: ['sun', 'mon'], openMin: 480, closeMin: 960 };
  const user = (role: string, departmentId: string | null = 'chem') => ({ id: 'u', role: role as never, departmentId, active: true });
  const at = { weekday: 'sun' as const, minute: 600 };

  it('denies by default and always keeps the door locked on a refusal', () => {
    for (const d of [
      decideAccess({ user: user('instructor'), lab, policy: null, hasActiveGrant: false, ...at }),
      decideAccess({ user: user('teaching_assistant'), lab, policy, hasActiveGrant: false, ...at }),
      decideAccess({ user: user('instructor', 'physics'), lab, policy, hasActiveGrant: false, ...at }),
      decideAccess({ user: user('instructor'), lab, policy, hasActiveGrant: false, weekday: 'fri', minute: 600 }),
      decideAccess({ user: user('instructor'), lab, policy, hasActiveGrant: false, weekday: 'sun', minute: 1000 }),
      decideAccess({ user: { ...user('instructor'), active: false }, lab, policy, hasActiveGrant: true, ...at }),
    ]) {
      expect(d.decision).toBe('denied');
      expect(d.doorAction).toBe('keep_locked');
    }
  });

  it('gives each refusal its reason and alert', () => {
    expect(decideAccess({ user: user('teaching_assistant'), lab, policy, hasActiveGrant: false, ...at })).toMatchObject({ reason: 'denied_ta_needs_grant', alert: { kind: 'ta_restricted_lab', severity: 'high' } });
    expect(decideAccess({ user: user('instructor', 'physics'), lab, policy, hasActiveGrant: false, ...at })).toMatchObject({ reason: 'denied_department', alert: { kind: 'unauthorized_access' } });
    expect(decideAccess({ user: user('instructor'), lab, policy, hasActiveGrant: false, weekday: 'sun', minute: 1000 }).reason).toBe('denied_outside_hours');
    expect(decideAccess({ user: user('instructor'), lab: { ...lab, status: 'maintenance' }, policy, hasActiveGrant: true, ...at }).reason).toBe('denied_lab_unavailable');
  });

  it('grants through policy, an active grant, or a staff role', () => {
    expect(decideAccess({ user: user('instructor'), lab, policy, hasActiveGrant: false, ...at })).toMatchObject({ decision: 'granted', reason: 'granted_policy', doorAction: 'unlock' });
    expect(decideAccess({ user: user('teaching_assistant'), lab, policy, hasActiveGrant: true, ...at }).reason).toBe('granted_grant');
    expect(decideAccess({ user: user('instructor', 'physics'), lab, policy: { ...policy, departmentIds: ['physics'] }, hasActiveGrant: false, ...at }).reason).toBe('granted_policy');
    expect(decideAccess({ user: user('it_administrator', null), lab, policy, hasActiveGrant: false, weekday: 'fri', minute: 0 }).reason).toBe('granted_staff');
  });
});

describe('helpers', () => {
  it('ignores expired capabilities', () => {
    expect(hasCapability([{ capability: 'rooms.request', expiresAt: '2020-01-01T00:00:00Z' }], 'rooms.request')).toBe(false);
    expect(hasCapability([{ capability: 'rooms.request', expiresAt: null }], 'rooms.request')).toBe(true);
  });
  it('reads campus-local time', () => {
    expect(campusClock(new Date('2026-12-20T08:30:00Z'), 'Africa/Cairo')).toEqual({ weekday: 'sun', minute: 630, date: '2026-12-20' });
  });
  it('validates room requests', () => {
    const ok = { kind: 'larger_room', purpose: 'lecture', roomType: 'classroom', expectedCapacity: 50, students: 50, startsAt: '2027-01-01T08:00:00Z', endsAt: '2027-01-01T10:00:00Z', reason: 'Enrolment grew this term.' };
    expect(roomRequestInput.safeParse(ok).success).toBe(true);
    expect(roomRequestInput.safeParse({ ...ok, endsAt: '2027-01-01T07:00:00Z' }).success).toBe(false);
    expect(roomRequestInput.safeParse({ ...ok, endsAt: '2027-01-01T23:00:00Z' }).success).toBe(false);
    expect(roomRequestInput.safeParse({ ...ok, kind: 'specific_room' }).success).toBe(false);
    expect(roomRequestInput.safeParse({ ...ok, scope: 'term' }).success).toBe(false);
  });
});
