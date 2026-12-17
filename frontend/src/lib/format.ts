export type Locale = 'en' | 'ar';
export const TIME_ZONE = 'Africa/Cairo';

/** Data is shown with Western digits in both languages so tables and charts line up. */
const tag = (l: Locale) => (l === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');

export function makeFormat(locale: Locale) {
  const t = tag(locale);
  const dt = new Intl.DateTimeFormat(t, { timeZone: TIME_ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const d = new Intl.DateTimeFormat(t, { timeZone: TIME_ZONE, day: 'numeric', month: 'short', year: 'numeric' });
  const dShort = new Intl.DateTimeFormat(t, { timeZone: TIME_ZONE, day: 'numeric', month: 'short' });
  const wd = new Intl.DateTimeFormat(t, { timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long' });
  const tm = new Intl.DateTimeFormat(t, { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' });
  const n = new Intl.NumberFormat(t, { maximumFractionDigits: 1 });
  const pct = new Intl.NumberFormat(t, { style: 'percent', maximumFractionDigits: 0 });
  const rel = new Intl.RelativeTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en', { numeric: 'auto' });
  const toDate = (v: string | number | Date) => (v instanceof Date ? v : new Date(v));
  return {
    locale,
    dateTime: (v: string | number | Date) => dt.format(toDate(v)),
    date: (v: string | number | Date) => d.format(toDate(v)),
    dateShort: (v: string | number | Date) => dShort.format(toDate(v)),
    weekdayDate: (v: string | number | Date) => wd.format(toDate(v)),
    time: (v: string | number | Date) => tm.format(toDate(v)),
    number: (v: number) => n.format(v),
    percent: (ratio: number) => pct.format(ratio),
    relative: (v: string | number | Date) => {
      const diff = (toDate(v).getTime() - Date.now()) / 1000;
      const abs = Math.abs(diff);
      if (abs < 60) return rel.format(Math.round(diff), 'second');
      if (abs < 3600) return rel.format(Math.round(diff / 60), 'minute');
      if (abs < 86400) return rel.format(Math.round(diff / 3600), 'hour');
      return rel.format(Math.round(diff / 86400), 'day');
    },
    bytes: (b: number) => {
      const u = ['B', 'KB', 'MB', 'GB'];
      let i = 0;
      while (b >= 1024 && i < u.length - 1) {
        b /= 1024;
        i++;
      }
      return `${n.format(b)} ${u[i]}`;
    },
  };
}
export type Format = ReturnType<typeof makeFormat>;

/** Replaces {name} placeholders. */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? `{${k}}`));
}

/** Shortens text at a word boundary, adding an ellipsis when something was cut. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:،]+$/, '')}…`;
}
