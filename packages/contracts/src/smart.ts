/**
 * Smart campus rules: departments, room requests and their priority, laboratory access decisions,
 * IT alerts and maintenance. Every rule here is deterministic and explainable; services enforce
 * them and the web app only displays their results.
 */
import { z } from 'zod';
import { ROLES, GRANT_ONLY_ROLES, type Capability, type Role } from './roles.js';
import { WEEKDAYS, timeOfDay, uuid, isoDateTime } from './domain.js';

/* ---------- departments ---------- */
export const departmentInput = z.object({
  code: z.string().trim().min(2).max(12).regex(/^[A-Za-z0-9_-]+$/, 'code_format'),
  name: z.string().trim().min(2).max(120),
  nameAr: z.string().trim().max(120).optional().nullable(),
});

/* ---------- rooms: equipment and status ---------- */
export const EQUIPMENT = [
  'projector',
  'smart_board',
  'whiteboard',
  'computers',
  'lab_benches',
  'fume_hood',
  'oscilloscopes',
  'network_rack',
  'printer_3d',
  'video_conference',
  'sound_system',
  'wheelchair_access',
] as const;
export type Equipment = (typeof EQUIPMENT)[number];
export const equipmentList = z.array(z.enum(EQUIPMENT)).max(EQUIPMENT.length);

export const SPACE_STATUSES = ['available', 'unavailable', 'maintenance'] as const;
export type SpaceStatus = (typeof SPACE_STATUSES)[number];

export const spaceDetailsInput = z.object({
  departmentId: uuid.nullable().optional(),
  equipment: equipmentList.default([]),
});
export const spaceStatusInput = z.object({
  status: z.enum(['available', 'unavailable']),
  reason: z.string().trim().max(300).optional().nullable(),
});

/* ---------- maintenance ---------- */
export const MAINTENANCE_CATEGORIES = ['equipment', 'network', 'hvac', 'electrical', 'furniture', 'safety', 'cleaning', 'other'] as const;
export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const MAINTENANCE_STATUSES = ['open', 'in_progress', 'resolved', 'cancelled'] as const;
export const maintenanceInput = z.object({
  spaceId: uuid,
  category: z.enum(MAINTENANCE_CATEGORIES),
  severity: z.enum(SEVERITIES),
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  /** Takes the room out of service until the ticket is resolved. */
  makesUnavailable: z.boolean().default(false),
});
export const maintenanceUpdate = z.object({
  status: z.enum(MAINTENANCE_STATUSES).optional(),
  assignedTo: uuid.nullable().optional(),
  resolution: z.string().trim().max(2000).optional().nullable(),
});

/* ---------- room requests ---------- */
export const REQUEST_KINDS = ['larger_room', 'room_change', 'room_unavailable', 'specific_room', 'laboratory', 'equipment'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];
export const REQUEST_PURPOSES = ['exam', 'lecture', 'lab', 'tutorial', 'meeting', 'event'] as const;
export type RequestPurpose = (typeof REQUEST_PURPOSES)[number];
export const REQUEST_STATUSES = ['pending', 'needs_attention', 'alternative_suggested', 'approved', 'rejected', 'cancelled'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
/** Statuses an administrator can still act on. */
export const OPEN_REQUEST_STATUSES: readonly RequestStatus[] = ['pending', 'needs_attention', 'alternative_suggested'];
export const ROOM_TYPES = ['classroom', 'laboratory', 'any'] as const;
export const MAX_BOOKING_HOURS = 12;
export const MAX_BOOKING_DAYS_AHEAD = 180;

export const roomRequestInput = z
  .object({
    kind: z.enum(REQUEST_KINDS),
    purpose: z.enum(REQUEST_PURPOSES),
    roomType: z.enum(ROOM_TYPES),
    /** The room the requester is assigned today, if any. */
    currentSpaceId: uuid.nullable().optional(),
    /** The weekly timetable session this request is about, if any. */
    sessionId: uuid.nullable().optional(),
    /** once: this date only. term: move the weekly session for the rest of the term. */
    scope: z.enum(['once', 'term']).default('once'),
    requestedSpaceId: uuid.nullable().optional(),
    preferredBuildingId: uuid.nullable().optional(),
    expectedCapacity: z.number().int().min(1).max(5000),
    students: z.number().int().min(1).max(5000),
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    emergency: z.boolean().default(false),
    reason: z.string().trim().min(10, 'reason_too_short').max(1000),
    requirements: equipmentList.default([]),
    notes: z.string().trim().max(1000).optional().nullable(),
  })
  .refine((r) => Date.parse(r.endsAt) > Date.parse(r.startsAt), { message: 'end_before_start', path: ['endsAt'] })
  .refine((r) => Date.parse(r.endsAt) - Date.parse(r.startsAt) <= MAX_BOOKING_HOURS * 3600_000, { message: 'booking_too_long', path: ['endsAt'] })
  .refine((r) => r.scope === 'once' || !!r.sessionId, { message: 'session_required', path: ['sessionId'] })
  .refine((r) => r.kind !== 'specific_room' || !!r.requestedSpaceId, { message: 'room_required', path: ['requestedSpaceId'] })
  .refine((r) => r.kind !== 'laboratory' || r.roomType === 'laboratory', { message: 'lab_type_required', path: ['roomType'] });
export type RoomRequestInput = z.infer<typeof roomRequestInput>;

export const reviewInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), spaceId: uuid, note: z.string().trim().max(1000).optional().nullable(), overrideReason: z.string().trim().min(10).max(500).optional() }),
  z.object({ action: z.literal('reject'), note: z.string().trim().min(5, 'reason_required').max(1000) }),
  z.object({ action: z.literal('suggest'), spaceId: uuid, note: z.string().trim().max(1000).optional().nullable() }),
]);
export const alternativeResponseInput = z.object({ accept: z.boolean() });

/* ---------- priority ---------- */
export const PRIORITY_FACTORS = ['emergency', 'capacity', 'conflict', 'academic', 'timeSensitivity', 'waiting'] as const;
export type PriorityFactor = (typeof PRIORITY_FACTORS)[number];
export type PriorityWeights = Record<PriorityFactor, number>;
/** Default points per factor. They add up to 100, so the score reads as a percentage. */
export const DEFAULT_PRIORITY_WEIGHTS: PriorityWeights = { emergency: 30, capacity: 20, conflict: 15, academic: 15, timeSensitivity: 15, waiting: 5 };
export const priorityWeightsInput = z.object(
  Object.fromEntries(PRIORITY_FACTORS.map((f) => [f, z.number().int().min(0).max(100)])) as Record<PriorityFactor, z.ZodNumber>,
).refine((w) => Object.values(w).reduce((a, b) => a + b, 0) > 0, { message: 'weights_all_zero' });

/** Share of the academic-importance points each purpose earns. */
export const ACADEMIC_IMPORTANCE: Record<RequestPurpose, number> = { exam: 1, lecture: 0.7, lab: 0.6, tutorial: 0.4, event: 0.2, meeting: 0.2 };
/** Requests for a slot within this many hours earn every time-sensitivity point; two weeks or more earn none. */
export const URGENT_WITHIN_HOURS = 24;
export const RELAXED_AFTER_HOURS = 14 * 24;
/** Waiting points grow over three days, so an older request is never starved. */
export const WAITING_FULL_HOURS = 72;
/** Students over the current room's capacity: 50% over earns every capacity point. */
export const CAPACITY_FULL_OVERFLOW = 0.5;

export type PriorityInput = {
  emergency: boolean;
  students: number;
  currentCapacity: number | null;
  /** The current room is unavailable, or the slot clashes with another booking. */
  conflict: boolean;
  purpose: RequestPurpose;
  startsAt: Date;
  submittedAt: Date;
  now: Date;
};
export type PriorityBreakdown = {
  score: number;
  factors: { factor: PriorityFactor; points: number; max: number; detail: Record<string, number | string | boolean> }[];
};

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const round1 = (x: number) => Math.round(x * 10) / 10;

/** Deterministic priority score from 0 to 100 with the points each factor contributed. */
export function priorityScore(i: PriorityInput, weights: PriorityWeights = DEFAULT_PRIORITY_WEIGHTS): PriorityBreakdown {
  const overflow = i.currentCapacity && i.currentCapacity > 0 ? (i.students - i.currentCapacity) / i.currentCapacity : 0;
  const hoursUntil = (i.startsAt.getTime() - i.now.getTime()) / 3600_000;
  const hoursWaiting = Math.max(0, (i.now.getTime() - i.submittedAt.getTime()) / 3600_000);
  const share: Record<PriorityFactor, number> = {
    emergency: i.emergency ? 1 : 0,
    capacity: clamp01(overflow / CAPACITY_FULL_OVERFLOW),
    conflict: i.conflict ? 1 : 0,
    academic: ACADEMIC_IMPORTANCE[i.purpose],
    timeSensitivity: hoursUntil <= URGENT_WITHIN_HOURS ? 1 : clamp01(1 - (hoursUntil - URGENT_WITHIN_HOURS) / (RELAXED_AFTER_HOURS - URGENT_WITHIN_HOURS)),
    waiting: clamp01(hoursWaiting / WAITING_FULL_HOURS),
  };
  const detail: Record<PriorityFactor, Record<string, number | string | boolean>> = {
    emergency: { emergency: i.emergency },
    capacity: { students: i.students, currentCapacity: i.currentCapacity ?? 0, overflowPercent: Math.round(Math.max(0, overflow) * 100) },
    conflict: { conflict: i.conflict },
    academic: { purpose: i.purpose },
    timeSensitivity: { hoursUntil: Math.round(hoursUntil) },
    waiting: { hoursWaiting: Math.round(hoursWaiting) },
  };
  const factors = PRIORITY_FACTORS.map((f) => ({ factor: f, points: round1(share[f] * weights[f]), max: weights[f], detail: detail[f] }));
  const total = PRIORITY_FACTORS.reduce((a, f) => a + weights[f], 0) || 1;
  const raw = factors.reduce((a, f) => a + f.points, 0);
  return { score: round1((raw / total) * 100), factors };
}

/** FNV-1a hash of the request id: a fixed, arbitrary but reproducible last tie-breaker. */
export function tieBreakHash(id: string): number {
  let h = 0x811c9dc5;
  for (let k = 0; k < id.length; k++) {
    h ^= id.charCodeAt(k);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Queue order: higher score first; on equal scores the earlier submission wins;
 * on equal timestamps the lower hash of the request id wins. The same input always gives the same order.
 */
export function compareRequests(a: { id: string; score: number; submittedAt: Date | string }, b: { id: string; score: number; submittedAt: Date | string }): number {
  if (a.score !== b.score) return b.score - a.score;
  const ta = new Date(a.submittedAt).getTime();
  const tb = new Date(b.submittedAt).getTime();
  if (ta !== tb) return ta - tb;
  return tieBreakHash(a.id) - tieBreakHash(b.id);
}

/* ---------- laboratory access ---------- */
export const labPolicyInput = z
  .object({
    spaceId: uuid,
    restricted: z.boolean(),
    allowedRoles: z.array(z.enum(ROLES)).max(ROLES.length),
    departmentIds: z.array(uuid).max(50),
    days: z.array(z.enum(WEEKDAYS)).min(1).max(7),
    openTime: timeOfDay,
    closeTime: timeOfDay,
    notes: z.string().trim().max(500).optional().nullable(),
  })
  .refine((p) => p.openTime < p.closeTime, { message: 'end_before_start', path: ['closeTime'] });

export const grantInput = z
  .object({
    userId: uuid,
    spaceId: uuid,
    kind: z.enum(['temporary', 'permanent']),
    startsAt: isoDateTime.optional().nullable(),
    endsAt: isoDateTime.optional().nullable(),
    reason: z.string().trim().min(5, 'reason_required').max(500),
  })
  .refine((g) => g.kind === 'permanent' || !!g.endsAt, { message: 'end_required', path: ['endsAt'] })
  .refine((g) => !g.endsAt || !g.startsAt || Date.parse(g.endsAt) > Date.parse(g.startsAt), { message: 'end_before_start', path: ['endsAt'] });

export const capabilityGrantInput = z.object({
  capability: z.enum(['rooms.request', 'labs.request']),
  expiresAt: isoDateTime.optional().nullable(),
});

export const accessAttemptInput = z.object({ spaceId: uuid });
export const accessRequestInput = z.object({
  spaceId: uuid,
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  reason: z.string().trim().min(10, 'reason_too_short').max(1000),
}).refine((r) => Date.parse(r.endsAt) > Date.parse(r.startsAt), { message: 'end_before_start', path: ['endsAt'] });

export const ACCESS_REASONS = [
  'granted_policy',
  'granted_grant',
  'granted_staff',
  'granted_open_lab',
  'denied_inactive_user',
  'denied_not_laboratory',
  'denied_lab_unavailable',
  'denied_no_policy',
  'denied_ta_needs_grant',
  'denied_role',
  'denied_department',
  'denied_outside_hours',
  'denied_closed_day',
] as const;
export type AccessReason = (typeof ACCESS_REASONS)[number];
export const ALERT_KINDS = [
  'unauthorized_access',
  'ta_restricted_lab',
  'outside_hours',
  'repeated_attempts',
  'unexpected_event',
  'forced_entry',
  'unusual_lab_usage',
  'repeated_booking_conflicts',
  'maintenance_pattern',
] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];
export const ALERT_STATUSES = ['new', 'acknowledged', 'investigating', 'resolved', 'dismissed'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];
export const alertUpdateInput = z.object({
  status: z.enum(ALERT_STATUSES).optional(),
  assignedTo: uuid.nullable().optional(),
  note: z.string().trim().min(1).max(2000).optional(),
});
/** Three or more refusals for one person within this window raise a repeated-attempts alert. */
export const REPEATED_ATTEMPTS = { count: 3, minutes: 15 } as const;

export type AccessSubject = { id: string; role: Role; departmentId: string | null; active: boolean };
export type AccessTarget = { id: string; kind: string; status: SpaceStatus; departmentId: string | null };
export type AccessPolicy = {
  restricted: boolean;
  allowedRoles: Role[];
  departmentIds: string[];
  days: (typeof WEEKDAYS)[number][];
  openMin: number;
  closeMin: number;
};
export type AccessDecision = {
  decision: 'granted' | 'denied';
  reason: AccessReason;
  /** Set when the attempt must raise an IT alert. */
  alert: { kind: AlertKind; severity: Severity } | null;
  /** What a door controller must do. A denied decision always keeps the door locked. */
  doorAction: 'unlock' | 'keep_locked';
};

const deny = (reason: AccessReason, alert: AccessDecision['alert']): AccessDecision => ({ decision: 'denied', reason, alert, doorAction: 'keep_locked' });
const allow = (reason: AccessReason): AccessDecision => ({ decision: 'granted', reason, alert: null, doorAction: 'unlock' });

/**
 * The laboratory access decision. Denies by default: access is granted only by an active grant,
 * by staff role, or by a policy that matches role, department, day and time. Grants are checked
 * before hours, because an administrator who grants access for a window has already chosen the time.
 */
export function decideAccess(input: {
  user: AccessSubject;
  lab: AccessTarget;
  policy: AccessPolicy | null;
  hasActiveGrant: boolean;
  /** Campus-local weekday and minute of the day. */
  weekday: (typeof WEEKDAYS)[number];
  minute: number;
}): AccessDecision {
  const { user, lab, policy } = input;
  if (!user.active) return deny('denied_inactive_user', { kind: 'unauthorized_access', severity: 'critical' });
  if (lab.kind !== 'laboratory') return deny('denied_not_laboratory', null);
  if (lab.status !== 'available') return deny('denied_lab_unavailable', { kind: 'unexpected_event', severity: 'medium' });
  if (input.hasActiveGrant) return allow('granted_grant');
  if (user.role === 'administrator' || user.role === 'it_administrator') return allow('granted_staff');
  if (!policy) return deny('denied_no_policy', { kind: 'unauthorized_access', severity: 'medium' });
  const inDays = policy.days.includes(input.weekday);
  const inHours = input.minute >= policy.openMin && input.minute < policy.closeMin;
  if (!policy.restricted) {
    if (!inDays) return deny('denied_closed_day', { kind: 'outside_hours', severity: 'low' });
    if (!inHours) return deny('denied_outside_hours', { kind: 'outside_hours', severity: 'low' });
    return allow('granted_open_lab');
  }
  if (GRANT_ONLY_ROLES.includes(user.role)) return deny('denied_ta_needs_grant', { kind: 'ta_restricted_lab', severity: 'high' });
  if (!policy.allowedRoles.includes(user.role)) return deny('denied_role', { kind: 'unauthorized_access', severity: 'high' });
  const departments = new Set([...policy.departmentIds, ...(lab.departmentId ? [lab.departmentId] : [])]);
  if (!user.departmentId || !departments.has(user.departmentId)) return deny('denied_department', { kind: 'unauthorized_access', severity: 'high' });
  if (!inDays) return deny('denied_closed_day', { kind: 'outside_hours', severity: 'medium' });
  if (!inHours) return deny('denied_outside_hours', { kind: 'outside_hours', severity: 'medium' });
  return allow('granted_policy');
}

/** Raises severity one step, for repeated refusals. */
export function escalate(s: Severity): Severity {
  return SEVERITIES[Math.min(SEVERITIES.length - 1, SEVERITIES.indexOf(s) + 1)]!;
}

/** Whether a person holds a capability (granted and not expired). */
export function hasCapability(caps: { capability: string; expiresAt: string | Date | null }[], cap: Capability, now = new Date()): boolean {
  return caps.some((c) => c.capability === cap && (!c.expiresAt || new Date(c.expiresAt).getTime() > now.getTime()));
}

/* ---------- campus time ---------- */
/** Weekday and minute of the day in the campus timezone. */
export function campusClock(at: Date, tz: string): { weekday: (typeof WEEKDAYS)[number]; minute: number; date: string } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const weekday = get('weekday').toLowerCase().slice(0, 3) as (typeof WEEKDAYS)[number];
  return { weekday, minute: Number(get('hour')) * 60 + Number(get('minute')), date: `${get('year')}-${get('month')}-${get('day')}` };
}
export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
export const hhmm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
