/**
 * Realistic daily occupancy curves for simulated cameras. Deterministic for a given
 * camera and minute (plus small noise), so history and live values look consistent.
 */
const PROFILES: Record<string, { peaks: [number, number, number][]; base: number }> = {
  // [hour, width in hours, height as share of capacity]
  library: { base: 0.05, peaks: [[11, 2.5, 0.55], [15, 3, 0.7], [19, 2, 0.35]] },
  cafeteria: { base: 0.03, peaks: [[9, 1, 0.3], [12.75, 1.2, 0.95], [16, 1, 0.35]] },
  corridor: { base: 0.04, peaks: [[8.5, 0.6, 0.7], [10, 0.4, 0.5], [12, 0.5, 0.6], [14, 0.4, 0.5]] },
  entrance: { base: 0.03, peaks: [[8.25, 0.7, 0.9], [13, 0.6, 0.4], [16.5, 0.8, 0.7]] },
  lounge: { base: 0.05, peaks: [[11, 2, 0.45], [14, 2, 0.6]] },
  waiting_area: { base: 0.02, peaks: [[10, 1.5, 0.5], [13.5, 1.5, 0.45]] },
  other: { base: 0.05, peaks: [[12, 3, 0.5]] },
};

/** Campus local time; the demo campus is in Cairo. */
export function campusHour(d: Date, tz = process.env.CAMPUS_TZ ?? 'Africa/Cairo'): { hour: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === 'hour')!.value) % 24;
  const m = Number(parts.find((p) => p.type === 'minute')!.value);
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')!.value);
  return { hour: h + m / 60, weekday: wd };
}

function seeded(n: number): number {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}
function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (Math.imul(31, h) + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function expectedPeople(cameraId: string, capacity: number, areaType: string | null, at: Date): number {
  const profile = PROFILES[areaType ?? 'other'] ?? PROFILES.other!;
  const { hour, weekday } = campusHour(at);
  // Friday is the weekend in Egypt; Saturday is lighter.
  const dayFactor = weekday === 5 ? 0.08 : weekday === 6 ? 0.55 : 1;
  const open = hour >= 7 && hour <= 22 ? 1 : 0.02;
  const personality = 0.75 + (hashId(cameraId) % 50) / 100; // each area is a bit different
  let share = profile.base;
  for (const [h, w, height] of profile.peaks) share += height * Math.exp(-((hour - h) ** 2) / (2 * w * w));
  const minute = Math.floor(at.getTime() / 60000);
  const noise = 1 + (seeded(minute + hashId(cameraId)) - 0.5) * 0.16;
  const value = capacity * share * personality * dayFactor * open * noise;
  return Math.max(0, Math.round(value));
}
