import type { Weekday } from './types';

const DAY_INDEX: Record<string, Weekday> = { Sat: 'sat', Sun: 'sun', Mon: 'mon', Tue: 'tue', Wed: 'wed', Thu: 'thu', Fri: 'fri' };
export const WEEK: Weekday[] = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri'];
export const TEACHING_WEEK: Weekday[] = ['sat', 'sun', 'mon', 'tue', 'wed', 'thu'];

/** Weekday and minute of day on campus (Africa/Cairo), whatever the viewer's time zone. */
export function campusNow(t = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Cairo', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(t);
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? '';
  return { weekday: DAY_INDEX[get('weekday')] ?? 'sat', minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

export const toMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** YYYY-MM-DD on campus. */
export function campusDate(t = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(t);
}
