import { describe, expect, it } from 'vitest';
import { busyRooms, localWindow, recommendRooms, roomProblem, ruleUrgency, type Room } from '../src/rooms.js';

const room = (id: string, capacity: number, extra: Partial<Room> = {}): Room => ({
  id, name: id, nameAr: null, kind: 'classroom', capacity, status: 'available', equipment: ['projector'], buildingId: 'B1', buildingCode: 'B1', buildingName: 'B1', effectiveDepartmentId: 'D1', floor: 1, ...extra,
});
const rooms = [room('small', 30), room('snug', 55), room('huge', 300), room('other', 60, { buildingId: 'B2', buildingCode: 'B2' }), room('broken', 80, { status: 'maintenance' }), room('lab', 60, { kind: 'laboratory' })];
const input = { students: 50, roomType: 'classroom' as const, requirements: ['projector'], preferredBuildingId: null, currentRoom: rooms[0]!, departmentId: 'D1' };

describe('room recommendations', () => {
  it('filters with counted reasons and prefers a snug fit in the same building', () => {
    const r = recommendRooms(input, rooms, new Set(), () => true);
    expect(r.items.map((i) => i.spaceId)).toEqual(['snug', 'other', 'huge']);
    expect(r.excluded).toMatchObject({ wrong_type: 1, unavailable: 1, too_small: 0 });
    expect(r.items[0]!.reasons.map((x) => x.code)).toContain('fits');
  });
  it('skips busy and not-permitted rooms', () => {
    const r = recommendRooms({ ...input, roomType: 'any' }, rooms, new Set(['snug']), (x) => x.kind !== 'laboratory');
    expect(r.items.map((i) => i.spaceId)).not.toContain('snug');
    expect(r.excluded.busy).toBe(1);
    expect(r.excluded.not_permitted).toBe(1);
  });
  it('explains why one room cannot take a request', () => {
    expect(roomProblem(rooms[0], { students: 50, requirements: [], roomType: 'any' }, new Set())?.code).toBe('room_too_small');
    expect(roomProblem(rooms[4], { students: 50, requirements: [], roomType: 'any' }, new Set())?.code).toBe('room_unavailable');
    expect(roomProblem(rooms[1], { students: 50, requirements: ['fume_hood'], roomType: 'any' }, new Set())?.code).toBe('missing_equipment');
    expect(roomProblem(rooms[1], { students: 50, requirements: [], roomType: 'any' }, new Set(['snug']))?.code).toBe('room_taken');
    expect(roomProblem(rooms[1], { students: 50, requirements: [], roomType: 'any' }, new Set())).toBeNull();
  });
  it('finds weekly sessions and bookings that overlap a window', () => {
    const w = { startsAt: new Date('2027-01-03T08:00:00Z'), endsAt: new Date('2027-01-03T10:00:00Z') };
    const lw = localWindow(w.startsAt, w.endsAt, 'Africa/Cairo');
    const busy = busyRooms(w, [{ id: 's', roomId: 'snug', weekday: lw.weekday, startMin: lw.startMin + 60, endMin: lw.endMin + 60, instructorId: 'i', courseId: 'c' }],
      [{ spaceId: 'huge', startsAt: new Date('2027-01-03T09:30:00Z'), endsAt: new Date('2027-01-03T11:00:00Z'), requestId: 'r' }]);
    expect([...busy.keys()].sort()).toEqual(['huge', 'snug']);
  });
});

describe('rule-based urgency', () => {
  it('reads safety and exam signals in English and Arabic', () => {
    expect(ruleUrgency('There is a gas leak in the room').level).toBe('critical');
    expect(ruleUrgency('امتحان نهائي غدا').level).toMatch(/high|critical/);
    expect(ruleUrgency('We would like a nicer room').level).toBe('low');
    expect(ruleUrgency('x').source).toBe('rules');
  });
});
