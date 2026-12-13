export type Thresholds = { lowPercent: number; highPercent: number };
export type BuildingLoad = { current: number; predicted: number; capacity: number };
export type Decision = { kind: 'reduce_cooling_lighting' | 'prepare_additional_cooling'; rule: string } | null;

/**
 * FR 7.1: current AND predicted occupancy both below the low threshold → reduce cooling and lighting.
 * FR 7.2: predicted occupancy above the high threshold → prepare additional cooling.
 */
export function evaluate(load: BuildingLoad, t: Thresholds): Decision {
  if (load.capacity <= 0) return null;
  const cur = (load.current / load.capacity) * 100;
  const pred = (load.predicted / load.capacity) * 100;
  if (pred > t.highPercent) return { kind: 'prepare_additional_cooling', rule: `predicted > ${t.highPercent}%` };
  if (cur < t.lowPercent && pred < t.lowPercent) return { kind: 'reduce_cooling_lighting', rule: `current < ${t.lowPercent}% and predicted < ${t.lowPercent}%` };
  return null;
}

export type ParsedReadings = { rows: { date: string; kwh: number }[]; errors: { line: number; value: string; reason: string }[] };

/** Parses `date,kwh` CSV (header optional). Invalid rows are listed, valid rows kept (US63). */
export function parseReadingsCsv(text: string): ParsedReadings {
  const rows: ParsedReadings['rows'] = [];
  const errors: ParsedReadings['errors'] = [];
  const seen = new Set<string>();
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const parts = line.split(/[,;\t]/).map((p) => p.trim().replace(/^"|"$/g, ''));
    if (i === 0 && /date/i.test(parts[0] ?? '')) return; // header
    const [date, kwhRaw] = parts;
    const lineNo = i + 1;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime()))
      return void errors.push({ line: lineNo, value: line.slice(0, 80), reason: 'invalid_date' });
    if (new Date(`${date}T00:00:00Z`).getTime() > Date.now()) return void errors.push({ line: lineNo, value: line.slice(0, 80), reason: 'future_date' });
    const kwh = Number(kwhRaw);
    if (kwhRaw === undefined || kwhRaw === '' || !Number.isFinite(kwh)) return void errors.push({ line: lineNo, value: line.slice(0, 80), reason: 'invalid_number' });
    if (kwh < 0) return void errors.push({ line: lineNo, value: line.slice(0, 80), reason: 'negative' });
    if (seen.has(date)) return void errors.push({ line: lineNo, value: line.slice(0, 80), reason: 'duplicate_date' });
    seen.add(date);
    rows.push({ date, kwh: Math.round(kwh * 100) / 100 });
  });
  return { rows, errors };
}
