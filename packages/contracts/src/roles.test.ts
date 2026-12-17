import { describe, expect, it } from 'vitest';
import { can, canViewReport, PERMISSIONS, ROLES } from './roles.js';
import { areaStatus, sessionInput, spaceInput, thresholdsInput } from './domain.js';

describe('permission matrix', () => {
  it('lets students see no occupancy, camera or admin features (US7)', () => {
    for (const p of ['twin.read', 'occupancy.read', 'cameras.manage', 'users.manage', 'reports.read'] as const)
      expect(can('student', p)).toBe(false);
  });
  it('refuses missing roles', () => expect(can(undefined, 'campus.read')).toBe(false));
  it('only references known roles', () => {
    for (const roles of Object.values(PERMISSIONS)) for (const r of roles) expect(ROLES).toContain(r);
  });
  it('limits reports by role (FR 13.6)', () => {
    expect(canViewReport('student', 'utilization')).toBe(false);
    expect(canViewReport('it_administrator', 'privacy')).toBe(true);
    expect(canViewReport('administrator', 'privacy')).toBe(false);
  });
});

describe('domain rules', () => {
  it('derives area status from count and capacity (FR 5.2, 5.6)', () => {
    expect(areaStatus(null, 100)).toBe('unavailable');
    expect(areaStatus(0, 100)).toBe('empty');
    expect(areaStatus(50, 100)).toBe('normal');
    expect(areaStatus(90, 100)).toBe('near_full');
    expect(areaStatus(130, 120)).toBe('full');
  });
  it('requires an area type for shared areas', () => {
    const base = { buildingId: crypto.randomUUID(), name: 'Main Library', kind: 'shared_area', floor: 1, capacity: 120 };
    expect(spaceInput.safeParse(base).success).toBe(false);
    expect(spaceInput.safeParse({ ...base, areaType: 'library' }).success).toBe(true);
  });
  it('rejects sessions that end before they start', () => {
    const s = { courseId: crypto.randomUUID(), instructorId: crypto.randomUUID(), roomId: crypto.randomUUID(), weekday: 'tue', startTime: '11:00', endTime: '10:00' };
    expect(sessionInput.safeParse(s).success).toBe(false);
  });
  it('keeps the low energy threshold below the high one', () => {
    expect(thresholdsInput.safeParse({ lowPercent: 80, highPercent: 20 }).success).toBe(false);
    expect(thresholdsInput.safeParse({ lowPercent: 15, highPercent: 80 }).success).toBe(true);
  });
});
