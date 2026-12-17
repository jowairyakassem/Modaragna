/**
 * Pure room logic: which rooms are busy in a time window, and which free rooms best fit a request.
 * No I/O here, so every rule is unit-tested and every recommendation can be explained.
 */
import { campusClock, type Equipment } from '@modaragna/contracts';

export const CAMPUS_TZ = () => process.env.CAMPUS_TZ ?? 'Africa/Cairo';

export type Room = {
  id: string;
  name: string;
  nameAr: string | null;
  kind: 'classroom' | 'laboratory' | 'shared_area';
  capacity: number;
  status: 'available' | 'unavailable' | 'maintenance';
  equipment: string[];
  buildingId: string;
  buildingCode: string;
  buildingName: string;
  effectiveDepartmentId: string | null;
  floor: number;
};
export type WeeklySession = { id: string; roomId: string; weekday: string; startMin: number; endMin: number; instructorId: string; courseId: string };
export type Booking = { spaceId: string; startsAt: Date; endsAt: Date; requestId: string };

/** Campus-local weekday and minute range of a window (a window that crosses midnight is cut at midnight). */
export function localWindow(startsAt: Date, endsAt: Date, tz = CAMPUS_TZ()) {
  const a = campusClock(startsAt, tz);
  const b = campusClock(endsAt, tz);
  return { weekday: a.weekday, startMin: a.minute, endMin: b.date === a.date ? b.minute : 1440, date: a.date };
}

/**
 * Rooms in use during the window: weekly timetable sessions on the same weekday and time,
 * and active one-off reservations. `ignoreSessionId` leaves out the requester's own session,
 * whose room they are asking to leave.
 */
export function busyRooms(
  window: { startsAt: Date; endsAt: Date },
  sessions: WeeklySession[],
  bookings: Booking[],
  opts: { ignoreSessionId?: string | null; ignoreRequestId?: string | null; tz?: string } = {},
): Map<string, 'timetable' | 'reservation'> {
  const busy = new Map<string, 'timetable' | 'reservation'>();
  const w = localWindow(window.startsAt, window.endsAt, opts.tz);
  for (const s of sessions) {
    if (s.id === opts.ignoreSessionId) continue;
    if (s.weekday === w.weekday && s.startMin < w.endMin && w.startMin < s.endMin) busy.set(s.roomId, 'timetable');
  }
  for (const b of bookings) {
    if (b.requestId === opts.ignoreRequestId) continue;
    if (b.startsAt < window.endsAt && window.startsAt < b.endsAt) busy.set(b.spaceId, 'reservation');
  }
  return busy;
}

/** For a term-long move: rooms busy at this weekday and time in any week. */
export function busyWeekly(window: { startsAt: Date; endsAt: Date }, sessions: WeeklySession[], ignoreSessionId: string | null, tz?: string) {
  const w = localWindow(window.startsAt, window.endsAt, tz);
  const busy = new Set<string>();
  for (const s of sessions) if (s.id !== ignoreSessionId && s.weekday === w.weekday && s.startMin < w.endMin && w.startMin < s.endMin) busy.add(s.roomId);
  return busy;
}

export type Reason = { code: string; params?: Record<string, string | number> };
export type Recommendation = { spaceId: string; rank: number; score: number; reasons: Reason[] };
export type Exclusions = Record<'wrong_type' | 'unavailable' | 'too_small' | 'missing_equipment' | 'busy' | 'not_permitted', number>;

export type RecommendInput = {
  students: number;
  roomType: 'classroom' | 'laboratory' | 'any';
  requirements: string[];
  preferredBuildingId: string | null;
  currentRoom: Room | null;
  departmentId: string | null;
  excludeSpaceIds?: string[];
};

/**
 * Hard rules first (type, status, capacity, equipment, availability, permission), then a score
 * for the rooms that pass: a snug fit wastes fewer seats, and staying in the preferred or current
 * building or the requester's department saves walking. Every point comes with a reason.
 */
export function recommendRooms(
  input: RecommendInput,
  rooms: Room[],
  busy: Map<string, string> | Set<string>,
  permitted: (room: Room) => boolean,
  limit = 5,
): { items: Recommendation[]; excluded: Exclusions; considered: number } {
  const excluded: Exclusions = { wrong_type: 0, unavailable: 0, too_small: 0, missing_equipment: 0, busy: 0, not_permitted: 0 };
  const scored: { room: Room; score: number; reasons: Reason[] }[] = [];
  let considered = 0;
  for (const room of rooms) {
    if (room.kind === 'shared_area') continue;
    if (input.excludeSpaceIds?.includes(room.id) || room.id === input.currentRoom?.id) continue;
    considered++;
    if (input.roomType !== 'any' && room.kind !== input.roomType) { excluded.wrong_type++; continue; }
    if (room.status !== 'available') { excluded.unavailable++; continue; }
    if (room.capacity < input.students) { excluded.too_small++; continue; }
    const missing = input.requirements.filter((e) => !room.equipment.includes(e));
    if (missing.length) { excluded.missing_equipment++; continue; }
    if (busy.has(room.id)) { excluded.busy++; continue; }
    if (!permitted(room)) { excluded.not_permitted++; continue; }

    const reasons: Reason[] = [];
    const fill = input.students / room.capacity;
    let score = 50 * fill;
    reasons.push({ code: 'fits', params: { students: input.students, capacity: room.capacity, percent: Math.round(fill * 100) } });
    if (input.requirements.length) reasons.push({ code: 'has_equipment', params: { count: input.requirements.length } });
    if (input.preferredBuildingId && room.buildingId === input.preferredBuildingId) {
      score += 25;
      reasons.push({ code: 'preferred_building', params: { building: room.buildingCode } });
    } else if (input.currentRoom && room.buildingId === input.currentRoom.buildingId) {
      score += 15;
      reasons.push({ code: 'same_building', params: { building: room.buildingCode } });
    }
    if (input.departmentId && room.effectiveDepartmentId === input.departmentId) {
      score += 10;
      reasons.push({ code: 'own_department' });
    }
    if (input.currentRoom && room.floor === input.currentRoom.floor && room.buildingId === input.currentRoom.buildingId) {
      score += 5;
      reasons.push({ code: 'same_floor' });
    }
    if (fill < 0.4) reasons.push({ code: 'large_for_group', params: { spare: room.capacity - input.students } });
    scored.push({ room, score: Math.round(score * 10) / 10, reasons });
  }
  // Highest score first; on a tie, the smaller room (fewer wasted seats), then the room id, so the order never varies.
  scored.sort((a, b) => b.score - a.score || a.room.capacity - b.room.capacity || a.room.id.localeCompare(b.room.id));
  return {
    items: scored.slice(0, limit).map((s, i) => ({ spaceId: s.room.id, rank: i + 1, score: s.score, reasons: s.reasons })),
    excluded,
    considered,
  };
}

/** Why a specific room cannot take the request, or null when it can. */
export function roomProblem(room: Room | undefined, req: { students: number; requirements: string[]; roomType: string }, busy: Map<string, string> | Set<string>):
  | { code: 'unknown_room' | 'room_unavailable' | 'room_too_small' | 'missing_equipment' | 'room_taken' | 'wrong_room_type'; details?: Record<string, unknown> }
  | null {
  if (!room || room.kind === 'shared_area') return { code: 'unknown_room' };
  if (req.roomType !== 'any' && room.kind !== req.roomType) return { code: 'wrong_room_type', details: { kind: room.kind } };
  if (room.status !== 'available') return { code: 'room_unavailable', details: { status: room.status } };
  if (room.capacity < req.students) return { code: 'room_too_small', details: { capacity: room.capacity, students: req.students } };
  const missing = req.requirements.filter((e) => !room.equipment.includes(e as Equipment));
  if (missing.length) return { code: 'missing_equipment', details: { missing } };
  if (busy.has(room.id)) return { code: 'room_taken', details: { by: busy instanceof Map ? busy.get(room.id) : 'timetable' } };
  return null;
}

/* ---------- urgency of the reason text (advisory) ---------- */
export const URGENCY_LEVELS = ['low', 'medium', 'high', 'critical'] as const;
export type Urgency = { level: (typeof URGENCY_LEVELS)[number]; signals: string[]; source: 'rules' | 'ai'; rationale?: string };

const SIGNALS: [RegExp, string, number][] = [
  [/\b(fire|flood|leak|smoke|gas|injur|unsafe|danger|collapse|electric(al)? (fault|shock))/i, 'safety', 3],
  [/(حريق|تسرب|خطر|إصابة|دخان)/, 'safety', 3],
  [/\b(exam|midterm|final|test|assessment|quiz)\b/i, 'assessment', 2],
  [/(امتحان|اختبار)/, 'assessment', 2],
  [/\b(broken|not working|out of order|no power|no (air|ac|cooling)|projector (is )?(down|broken))/i, 'room_fault', 2],
  [/(معطل|لا يعمل|عطل)/, 'room_fault', 2],
  [/\b(today|tomorrow|urgent|asap|immediately|right now)\b/i, 'time_pressure', 1],
  [/(اليوم|غدا|غدًا|عاجل|فورا|فورًا)/, 'time_pressure', 1],
  [/\b(overcrowd|too small|standing|not enough (seats|chairs)|students? (can.?t|cannot) fit)/i, 'overcrowding', 1],
  [/(مزدحم|صغيرة|لا تكفي)/, 'overcrowding', 1],
];

/** Rule-based reading of the request text, used when Claude is not configured. Never changes the score. */
export function ruleUrgency(text: string): Urgency {
  const found = new Map<string, number>();
  for (const [re, signal, w] of SIGNALS) if (re.test(text)) found.set(signal, Math.max(found.get(signal) ?? 0, w));
  const total = [...found.values()].reduce((a, b) => a + b, 0);
  const level = found.has('safety') ? 'critical' : total >= 3 ? 'high' : total >= 1 ? 'medium' : 'low';
  return { level, signals: [...found.keys()], source: 'rules' };
}
