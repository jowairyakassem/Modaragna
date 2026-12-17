import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { LOW_CONFIDENCE_DAYS } from '@modaragna/contracts';
import { createService, every, loadConfig, notify, start } from '@modaragna/service-kit';
import { errorPercent, predictNextHour, type Point } from './model.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SLOT_MS = 15 * 60_000;

type Area = { areaId: string; name: string; buildingId: string; capacity: number; count: number | null };
type Building = { id: string; code: string; name: string; nameAr: string | null };

export async function buildApp(opts: { jobs?: boolean } = {}) {
  const config = loadConfig(4005, { FORECAST_HIGH_PERCENT: z.coerce.number().int().min(1).max(100).default(80) });
  const ctx = await createService({
    name: 'prediction',
    schema: 'prediction',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
  });
  const { app, sql, call } = ctx;

  /* FR 6.1, 6.2, 6.5 — forecast every 15 minutes for every shared area and building */
  async function forecastCycle(now = new Date()) {
    const windowStart = new Date(Math.floor(now.getTime() / SLOT_MS) * SLOT_MS);
    const windowEnd = new Date(windowStart.getTime() + 3_600_000);
    const [{ items: areas }, { items: buildings }] = await Promise.all([
      call<{ items: Area[] }>('occupancy', '/internal/current'),
      call<{ items: Building[] }>('campus', '/internal/buildings'),
    ]);
    if (!areas.length) return;
    const ids = areas.map((a) => a.areaId);
    const [{ items: series }, { items: days }] = await Promise.all([
      call<{ items: { areaId: string; t: string; avg: number }[] }>('occupancy', '/internal/series', {
        body: { areaIds: ids, from: new Date(windowStart.getTime() - 29 * 86_400_000).toISOString(), to: windowStart.toISOString(), bucket: '15m' },
        timeoutMs: 20000,
      }),
      call<{ items: { areaId: string; days: number }[] }>('occupancy', '/internal/history-days', { body: { areaIds: ids } }),
    ]);
    const hist = new Map<string, Point[]>();
    for (const r of series) {
      const list = hist.get(r.areaId) ?? [];
      list.push({ t: new Date(r.t), avg: Number(r.avg) });
      hist.set(r.areaId, list);
    }
    const daysBy = new Map(days.map((d) => [d.areaId, Number(d.days)]));
    const perBuilding = new Map<string, { predicted: number; capacity: number; current: number; minDays: number; any: boolean }>();
    for (const a of areas) {
      const historyDays = daysBy.get(a.areaId) ?? 0;
      const p = predictNextHour(hist.get(a.areaId) ?? [], a.count, now);
      if (p === null) continue;
      const low = historyDays < LOW_CONFIDENCE_DAYS;
      await sql`
        insert into predictions (target_kind, target_id, window_start, window_end, predicted, capacity, history_days, low_confidence)
        values ('area', ${a.areaId}, ${windowStart}, ${windowEnd}, ${p}, ${a.capacity}, ${historyDays}, ${low})
        on conflict (target_kind, target_id, window_start) do update set predicted = excluded.predicted, made_at = now(),
          history_days = excluded.history_days, low_confidence = excluded.low_confidence, capacity = excluded.capacity`;
      const b = perBuilding.get(a.buildingId) ?? { predicted: 0, capacity: 0, current: 0, minDays: Infinity, any: false };
      b.predicted += p;
      b.capacity += a.capacity;
      b.current += a.count ?? 0;
      b.minDays = Math.min(b.minDays, historyDays);
      b.any = true;
      perBuilding.set(a.buildingId, b);
    }
    for (const [buildingId, b] of perBuilding) {
      const low = b.minDays < LOW_CONFIDENCE_DAYS;
      await sql`
        insert into predictions (target_kind, target_id, window_start, window_end, predicted, capacity, history_days, low_confidence)
        values ('building', ${buildingId}, ${windowStart}, ${windowEnd}, ${b.predicted}, ${b.capacity}, ${b.minDays}, ${low})
        on conflict (target_kind, target_id, window_start) do update set predicted = excluded.predicted, made_at = now(),
          history_days = excluded.history_days, low_confidence = excluded.low_confidence, capacity = excluded.capacity`;
      // FR 12.1: a predicted building occupancy above 80% notifies administrators and facility managers.
      const pct = (b.predicted / b.capacity) * 100;
      if (pct > config.FORECAST_HIGH_PERCENT) {
        const building = buildings.find((x) => x.id === buildingId);
        await notify(call, {
          roles: ['administrator', 'facility_manager'],
          type: 'occupancy_forecast_high',
          titleKey: 'occupancy_forecast_high.title',
          bodyKey: 'occupancy_forecast_high.body',
          params: { building: building?.name ?? '', predicted: Math.round(pct) },
          link: `/twin?building=${buildingId}`,
          dedupeKey: `forecast_high:${buildingId}:${windowStart.toISOString().slice(0, 13)}`,
        }).catch((err) => app.log.error({ err }, 'forecast notification failed'));
      }
    }
  }

  /* Fill in what actually happened once a window has passed, so errors can be measured. */
  async function settleActuals() {
    const open = await sql`
      select id, target_kind, target_id, window_start, window_end from predictions
      where actual is null and window_end < now() and window_end > now() - interval '3 days' limit 2000`;
    if (!open.length) return;
    const { items: spaces } = await call<{ items: { id: string; buildingId: string; kind: string }[] }>('campus', '/internal/spaces');
    const areasOf = (row: (typeof open)[number]) =>
      row.targetKind === 'area' ? [String(row.targetId)] : spaces.filter((s) => s.buildingId === row.targetId && s.kind === 'shared_area').map((s) => s.id);
    const from = new Date(Math.min(...open.map((o) => (o.windowStart as Date).getTime())));
    const to = new Date(Math.max(...open.map((o) => (o.windowEnd as Date).getTime())));
    const allIds = [...new Set(open.flatMap(areasOf))];
    if (!allIds.length) return;
    const { items } = await call<{ items: { areaId: string; t: string; avg: number }[] }>('occupancy', '/internal/series', {
      body: { areaIds: allIds, from: from.toISOString(), to: to.toISOString(), bucket: '15m' },
      timeoutMs: 20000,
    });
    for (const row of open) {
      const ids = new Set(areasOf(row));
      const s = (row.windowStart as Date).getTime();
      const e = (row.windowEnd as Date).getTime();
      const inWindow = items.filter((i) => ids.has(i.areaId) && new Date(i.t).getTime() >= s && new Date(i.t).getTime() < e);
      if (!inWindow.length) continue;
      // Sum areas per slot, then average the slots: the mean occupancy of the window.
      const bySlot = new Map<number, number>();
      for (const i of inWindow) bySlot.set(new Date(i.t).getTime(), (bySlot.get(new Date(i.t).getTime()) ?? 0) + Number(i.avg));
      const actual = [...bySlot.values()].reduce((a, b) => a + b, 0) / bySlot.size;
      await sql`update predictions set actual = ${actual} where id = ${row.id as number}`;
    }
  }

  const guard = { preHandler: ctx.requirePermission('prediction.read') };
  const latest = (kind: 'area' | 'building') => sql`
    select distinct on (target_id) target_id, window_start, window_end, predicted, capacity, low_confidence, history_days, made_at
    from predictions where target_kind = ${kind} and window_start > now() - interval '30 minutes'
    order by target_id, window_start desc`;

  app.get('/forecast', guard, async () => {
    const [areas, buildings] = await Promise.all([latest('area'), latest('building')]);
    return { areas, buildings };
  });

  /* FR 6.4: prediction error of the last 24 hours as a percentage of capacity */
  async function accuracy(from: Date, to: Date) {
    const rows = await sql`
      select target_kind, target_id, predicted, actual, capacity from predictions
      where actual is not null and window_end > ${from} and window_end <= ${to}`;
    const pick = (kind: string) => rows.filter((r) => r.targetKind === kind).map((r) => ({ predicted: Number(r.predicted), actual: Number(r.actual), capacity: Number(r.capacity), id: String(r.targetId) }));
    const group = (list: ReturnType<typeof pick>) => {
      const m = new Map<string, ReturnType<typeof pick>>();
      for (const r of list) m.set(r.id, [...(m.get(r.id) ?? []), r]);
      return [...m.entries()].map(([id, rs]) => ({ id, errorPercent: errorPercent(rs), samples: rs.length }));
    };
    const areas = pick('area');
    return { overallAreaErrorPercent: errorPercent(areas), samples: areas.length, areas: group(areas), buildings: group(pick('building')) };
  }

  app.get('/accuracy', guard, async (req) => {
    const { hours } = ctx.parse(z.object({ hours: z.coerce.number().int().min(1).max(24 * 31).default(24) }), req.query);
    const to = new Date();
    return { hours, ...(await accuracy(new Date(to.getTime() - hours * 3_600_000), to)) };
  });

  const svc = { preHandler: ctx.requireService };
  app.get('/internal/forecast', svc, async () => {
    const [areas, buildings] = await Promise.all([latest('area'), latest('building')]);
    return { areas, buildings };
  });
  app.post('/internal/accuracy', svc, async (req) => {
    const b = ctx.parse(z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) }), req.body);
    return accuracy(new Date(b.from), new Date(b.to));
  });
  app.post('/internal/run', svc, async () => {
    await forecastCycle();
    await settleActuals();
    return { ok: true };
  });

  if (opts.jobs !== false) {
    every(sql, 'prediction.forecast', 15 * 60, () => forecastCycle(), app.log);
    every(sql, 'prediction.settle', 10 * 60, settleActuals, app.log);
  }
  return Object.assign(ctx, { forecastCycle, settleActuals });
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
