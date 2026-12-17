/**
 * Pure analytics for the campus dashboards and forecasts. Every number comes from real
 * timetable sessions, bookings, requests and access attempts passed in; nothing is invented.
 * Methods are simple on purpose (counts, shares, a least-squares trend) so each figure can be explained.
 */
import { campusClock, minutesOf } from '@modaragna/contracts';

export type InsightRoom = { id: string; name: string; nameAr?: string | null; kind: string; capacity: number; status: string; buildingId: string; buildingCode: string; departmentId: string | null };
export type InsightSession = { id: string; roomId: string; weekday: string; startMin: number; endMin: number; instructorId: string; courseId: string };
export type InsightBooking = { spaceId: string; startsAt: string | Date; endsAt: string | Date };
export type OpenHours = { startMin: number; endMin: number; days: string[] };

export const WEEKDAY_ORDER = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'] as const;

export function openHours(env = process.env): OpenHours {
  const [a, b] = (env.CAMPUS_OPEN_HOURS ?? '08:00-20:00').split('-');
  const days = (env.CAMPUS_TEACHING_DAYS ?? 'sat,sun,mon,tue,wed,thu').split(',').map((d) => d.trim()).filter((d) => (WEEKDAY_ORDER as readonly string[]).includes(d));
  return { startMin: minutesOf(a ?? '08:00'), endMin: minutesOf(b ?? '20:00'), days };
}

/** Campus-local calendar days from `from` to `to` inclusive (YYYY-MM-DD), with their weekday. */
export function daysBetween(from: string, to: string, tz: string): { date: string; weekday: string }[] {
  const out: { date: string; weekday: string }[] = [];
  // Noon UTC never crosses a date line for campus time zones within ±11 hours.
  for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`) && out.length < 400; t += 86400_000) {
    const c = campusClock(new Date(t), tz);
    out.push({ date: c.date, weekday: c.weekday });
  }
  return out;
}

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * Share of open hours each room is in use in the period: weekly timetable sessions on each
 * matching day plus one-off bookings, both clipped to opening hours.
 */
export function roomUtilisation(rooms: InsightRoom[], sessions: InsightSession[], bookings: InsightBooking[], period: { from: string; to: string }, hours: OpenHours, tz: string) {
  const days = daysBetween(period.from, period.to, tz).filter((d) => hours.days.includes(d.weekday));
  const openPerDay = Math.max(0, hours.endMin - hours.startMin);
  const available = days.length * openPerDay;
  const dayCount = new Map<string, number>();
  for (const d of days) dayCount.set(d.weekday, (dayCount.get(d.weekday) ?? 0) + 1);
  const dates = new Set(days.map((d) => d.date));
  const used = new Map<string, { scheduled: number; booked: number }>();
  for (const s of sessions) {
    const n = dayCount.get(s.weekday) ?? 0;
    if (!n) continue;
    const m = overlap(s.startMin, s.endMin, hours.startMin, hours.endMin) * n;
    const u = used.get(s.roomId) ?? { scheduled: 0, booked: 0 };
    u.scheduled += m;
    used.set(s.roomId, u);
  }
  for (const b of bookings) {
    const s = new Date(b.startsAt), e = new Date(b.endsAt);
    const cs = campusClock(s, tz), ce = campusClock(e, tz);
    if (!dates.has(cs.date)) continue;
    const end = ce.date === cs.date ? ce.minute : 1440;
    const u = used.get(b.spaceId) ?? { scheduled: 0, booked: 0 };
    u.booked += overlap(cs.minute, end, hours.startMin, hours.endMin);
    used.set(b.spaceId, u);
  }
  const rows = rooms.map((r) => {
    const u = used.get(r.id) ?? { scheduled: 0, booked: 0 };
    const minutes = Math.min(available, u.scheduled + u.booked);
    return {
      roomId: r.id, name: r.name, nameAr: r.nameAr ?? null, kind: r.kind, buildingId: r.buildingId, buildingCode: r.buildingCode, departmentId: r.departmentId, capacity: r.capacity, status: r.status,
      scheduledHours: round1(u.scheduled / 60), bookedHours: round1(u.booked / 60), availableHours: round1(available / 60),
      percent: available ? round1((minutes / available) * 100) : null,
    };
  });
  return { rows, availableHoursPerRoom: round1(available / 60), teachingDays: days.length };
}

/** How many rooms are in use in each weekday × hour slot of a typical week (timetable) plus bookings in the period. */
export function peakHours(sessions: InsightSession[], bookings: InsightBooking[], hours: OpenHours, tz: string, weeks: number) {
  const slots: { weekday: string; hour: number; rooms: number }[] = [];
  const firstHour = Math.floor(hours.startMin / 60), lastHour = Math.ceil(hours.endMin / 60);
  const add = new Map<string, number>();
  for (const b of bookings) {
    const s = campusClock(new Date(b.startsAt), tz), e = campusClock(new Date(b.endsAt), tz);
    const end = e.date === s.date ? e.minute : 1440;
    for (let h = Math.floor(s.minute / 60); h * 60 < end; h++) add.set(`${s.weekday}:${h}`, (add.get(`${s.weekday}:${h}`) ?? 0) + 1);
  }
  for (const weekday of hours.days)
    for (let h = firstHour; h < lastHour; h++) {
      const busy = new Set(sessions.filter((s) => s.weekday === weekday && s.startMin < (h + 1) * 60 && h * 60 < s.endMin).map((s) => s.roomId)).size;
      slots.push({ weekday, hour: h, rooms: round1(busy + (add.get(`${weekday}:${h}`) ?? 0) / Math.max(1, weeks)) });
    }
  return slots;
}

/** Least-squares line through equally spaced points, with its fit, and the next `ahead` values. */
export function linearTrend(values: number[], ahead: number) {
  const n = values.length;
  if (n < 2) return { slope: 0, intercept: values[0] ?? 0, r2: null as number | null, forecast: Array(ahead).fill(round1(values[0] ?? 0)) as number[] };
  const xs = values.map((_, i) => i);
  const mx = (n - 1) / 2, my = values.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (values[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (values[i]! - my) ** 2;
  }
  const slope = sxx ? sxy / sxx : 0;
  const intercept = my - slope * mx;
  const r2 = syy ? (sxy * sxy) / (sxx * syy) : null;
  const forecast = Array.from({ length: ahead }, (_, k) => round1(Math.max(0, intercept + slope * (n + k))));
  return { slope: round2(slope), intercept: round2(intercept), r2: r2 === null ? null : round2(r2), forecast };
}

/** Monday-free ISO-like week keys: the campus-local date of the Saturday that starts each week. */
export function weekStart(d: Date, tz: string): string {
  const c = campusClock(d, tz);
  const back = WEEKDAY_ORDER.indexOf(c.weekday as (typeof WEEKDAY_ORDER)[number]);
  const t = Date.parse(`${c.date}T12:00:00Z`) - back * 86400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** Counts per week for the last `weeks` weeks (oldest first), zero-filled. */
export function weeklyCounts(dates: (string | Date)[], weeks: number, now: Date, tz: string) {
  const keys: string[] = [];
  const thisWeek = Date.parse(`${weekStart(now, tz)}T12:00:00Z`);
  for (let k = weeks - 1; k >= 0; k--) keys.push(new Date(thisWeek - k * 7 * 86400_000).toISOString().slice(0, 10));
  const counts = new Map(keys.map((k) => [k, 0]));
  for (const d of dates) {
    const k = weekStart(new Date(d), tz);
    if (counts.has(k)) counts.set(k, counts.get(k)! + 1);
  }
  return keys.map((week) => ({ week, n: counts.get(week)! }));
}

export type Insight = { code: string; severity: 'info' | 'warning' | 'critical'; params: Record<string, string | number> };

/** Plain rules that turn the figures into short findings. Each one names the numbers behind it. */
export function ruleInsights(input: {
  utilisation: { name: string; buildingCode: string; percent: number | null; status: string }[];
  openMaintenance: number;
  unavailableRooms: number;
  urgentRequests: number;
  labDenials: { name: string; denied: number }[];
  openCriticalAlerts: number;
  requestTrend: { slope: number; r2: number | null } | null;
}): Insight[] {
  const out: Insight[] = [];
  const ranked = input.utilisation.filter((u) => u.percent !== null).sort((a, b) => b.percent! - a.percent!);
  for (const u of ranked.filter((x) => x.percent! >= 85).slice(0, 3)) out.push({ code: 'room_overused', severity: 'warning', params: { room: `${u.buildingCode} ${u.name}`, percent: u.percent! } });
  const idle = ranked.filter((x) => x.percent! <= 10 && x.status === 'available');
  if (idle.length) out.push({ code: 'rooms_underused', severity: 'info', params: { count: idle.length, example: `${idle[idle.length - 1]!.buildingCode} ${idle[idle.length - 1]!.name}` } });
  if (input.unavailableRooms) out.push({ code: 'rooms_unavailable', severity: 'warning', params: { count: input.unavailableRooms, tickets: input.openMaintenance } });
  if (input.urgentRequests) out.push({ code: 'urgent_requests', severity: 'critical', params: { count: input.urgentRequests } });
  const worst = [...input.labDenials].sort((a, b) => b.denied - a.denied)[0];
  if (worst && worst.denied >= 5) out.push({ code: 'lab_denials', severity: 'warning', params: { lab: worst.name, count: worst.denied } });
  if (input.openCriticalAlerts) out.push({ code: 'critical_alerts', severity: 'critical', params: { count: input.openCriticalAlerts } });
  if (input.requestTrend && input.requestTrend.slope >= 0.5 && (input.requestTrend.r2 ?? 0) >= 0.5)
    out.push({ code: 'requests_rising', severity: 'info', params: { perWeek: input.requestTrend.slope } });
  return out;
}

const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;
