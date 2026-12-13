/** Campus-local calendar helpers (sessions are defined in campus time). */
export const CAMPUS_TZ = process.env.CAMPUS_TZ ?? 'Africa/Cairo';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

export function local(d = new Date(), tz = CAMPUS_TZ) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  const weekday = DAYS[['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday!)]!;
  return { date: `${p.year}-${p.month}-${p.day}`, weekday, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}

/** The UTC instant of a campus-local date and minute of day. */
export function instant(date: string, minuteOfDay: number, tz = CAMPUS_TZ): Date {
  const guess = new Date(`${date}T00:00:00Z`).getTime() + minuteOfDay * 60_000;
  // Correct by the zone's offset at that moment (handles summer time).
  const l = local(new Date(guess), tz);
  const shown = new Date(`${l.date}T00:00:00Z`).getTime() + l.minutes * 60_000;
  return new Date(guess - (shown - guess));
}
