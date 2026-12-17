import { describe, expect, it } from 'vitest';
import { daysBetween, linearTrend, peakHours, roomUtilisation, ruleInsights, weeklyCounts } from '../src/insights-calc.js';

const hours = { startMin: 8 * 60, endMin: 20 * 60, days: ['sat', 'sun', 'mon', 'tue', 'wed', 'thu'] };
const room = (id: string) => ({ id, name: id, kind: 'classroom', capacity: 40, status: 'available', buildingId: 'B', buildingCode: 'B', departmentId: null });

describe('room utilisation', () => {
  it('counts weekly sessions on each matching day plus bookings, over open hours', () => {
    // 2026-12-19 is a Saturday; two weeks = 12 teaching days of 12 open hours.
    const period = { from: '2026-12-19', to: '2027-01-01' };
    expect(daysBetween(period.from, period.to, 'Africa/Cairo')).toHaveLength(14);
    const sessions = [{ id: 's', roomId: 'A', weekday: 'sun', startMin: 600, endMin: 720, instructorId: 'i', courseId: 'c' }];
    const bookings = [{ spaceId: 'A', startsAt: '2026-12-22T08:00:00Z', endsAt: '2026-12-22T11:00:00Z' }]; // 10:00–13:00 Cairo
    const u = roomUtilisation([room('A'), room('B')], sessions, bookings, period, hours, 'Africa/Cairo');
    expect(u.teachingDays).toBe(12);
    expect(u.availableHoursPerRoom).toBe(144);
    const a = u.rows.find((r) => r.roomId === 'A')!;
    expect(a.scheduledHours).toBe(4); // two Sundays × 2 h
    expect(a.bookedHours).toBe(3);
    expect(a.percent).toBeCloseTo((7 / 144) * 100, 1);
    expect(u.rows.find((r) => r.roomId === 'B')!.percent).toBe(0);
  });
  it('clips sessions to opening hours', () => {
    const u = roomUtilisation([room('A')], [{ id: 's', roomId: 'A', weekday: 'sat', startMin: 7 * 60, endMin: 9 * 60, instructorId: 'i', courseId: 'c' }], [], { from: '2026-12-19', to: '2026-12-19' }, hours, 'Africa/Cairo');
    expect(u.rows[0]!.scheduledHours).toBe(1);
  });
});

describe('peak hours and trends', () => {
  it('counts rooms in use per weekday and hour', () => {
    const slots = peakHours([{ id: 's', roomId: 'A', weekday: 'mon', startMin: 600, endMin: 720, instructorId: 'i', courseId: 'c' }], [], hours, 'Africa/Cairo', 1);
    expect(slots.find((s) => s.weekday === 'mon' && s.hour === 10)!.rooms).toBe(1);
    expect(slots.find((s) => s.weekday === 'mon' && s.hour === 12)!.rooms).toBe(0);
  });
  it('fits a straight line and projects it', () => {
    const t = linearTrend([1, 2, 3, 4], 2);
    expect(t.slope).toBe(1);
    expect(t.r2).toBe(1);
    expect(t.forecast).toEqual([5, 6]);
    expect(linearTrend([4, 3, 2, 1, 0], 2).forecast).toEqual([0, 0]); // never negative
  });
  it('buckets dates into weeks starting on Saturday', () => {
    const w = weeklyCounts(['2026-12-19T10:00:00Z', '2026-12-24T10:00:00Z', '2026-12-12T10:00:00Z'], 2, new Date('2026-12-24T12:00:00Z'), 'Africa/Cairo');
    expect(w).toEqual([{ week: '2026-12-12', n: 1 }, { week: '2026-12-19', n: 2 }]);
  });
});

describe('rule findings', () => {
  it('names the numbers behind each finding', () => {
    const out = ruleInsights({
      utilisation: [{ name: 'E1', buildingCode: 'B', percent: 91, status: 'available' }, { name: 'E2', buildingCode: 'B', percent: 2, status: 'available' }],
      openMaintenance: 2, unavailableRooms: 1, urgentRequests: 3, labDenials: [{ name: 'Chem', denied: 7 }], openCriticalAlerts: 1, requestTrend: { slope: 1.2, r2: 0.8 },
    });
    expect(out.map((i) => i.code)).toEqual(['room_overused', 'rooms_underused', 'rooms_unavailable', 'urgent_requests', 'lab_denials', 'critical_alerts', 'requests_rising']);
    expect(out[0]!.params).toEqual({ room: 'B E1', percent: 91 });
  });
});
