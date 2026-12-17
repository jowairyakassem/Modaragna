import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { areaStatus, UNDERUSED_RATIO } from '@modaragna/contracts';
import { createService, every, loadConfig, notFound, start } from '@modaragna/service-kit';

const here = path.dirname(fileURLToPath(import.meta.url));

type Area = {
  areaId: string; name: string; nameAr: string | null; areaType: string | null; floor: number; buildingId: string;
  capacity: number; count: number | null; countedAt: string | null; status: string; unavailableReason: string | null;
};
type Building = { id: string; code: string; name: string; nameAr: string | null; latitude: number; longitude: number; planX: number; planY: number; planW: number; planH: number };
type Forecast = { targetId: string; predicted: number; capacity: number; lowConfidence: boolean; historyDays: number; windowStart: string; windowEnd: string };
type Rec = { id: string; buildingId: string; kind: string };

export async function buildApp(opts: { jobs?: boolean } = {}) {
  const config = loadConfig(4004);
  const ctx = await createService({
    name: 'twin',
    schema: 'twin',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
  });
  const { app, sql, call } = ctx;

  /** Gathers ICampus, IOccupancy, IPrediction and IEnergy into one picture of the campus. */
  async function state() {
    const [{ items: buildings }, { items: areas }, forecast, recs, openFlags] = await Promise.all([
      call<{ items: Building[] }>('campus', '/internal/buildings'),
      call<{ items: Area[] }>('occupancy', '/internal/current'),
      call<{ areas: Forecast[]; buildings: Forecast[] }>('prediction', '/internal/forecast').catch(() => ({ areas: [], buildings: [] })),
      call<{ items: Rec[] }>('energy', '/internal/recommendations').catch(() => ({ items: [] })),
      sql`select area_id, flag, started_at from area_flags where ended_at is null`,
    ]);
    const fArea = new Map(forecast.areas.map((f) => [f.targetId, f]));
    const fBuilding = new Map(forecast.buildings.map((f) => [f.targetId, f]));
    const flagsBy = new Map<string, string[]>();
    for (const f of openFlags) flagsBy.set(String(f.areaId), [...(flagsBy.get(String(f.areaId)) ?? []), String(f.flag)]);

    const areaView = areas.map((a) => {
      const f = fArea.get(a.areaId);
      const flags = new Set(flagsBy.get(a.areaId) ?? []);
      if (a.count !== null && a.count > a.capacity) flags.add('overcrowded'); // FR 5.6, immediate
      return {
        ...a,
        prediction: f ? { predicted: Math.round(Number(f.predicted)), lowConfidence: f.lowConfidence, historyDays: Math.floor(Number(f.historyDays)), windowEnd: f.windowEnd } : null,
        flags: [...flags],
      };
    });
    const buildingView = buildings.map((b) => {
      const inB = areaView.filter((a) => a.buildingId === b.id);
      const live = inB.filter((a) => a.count !== null);
      const capacity = inB.reduce((s, a) => s + a.capacity, 0);
      const liveCapacity = live.reduce((s, a) => s + a.capacity, 0);
      const count = live.length ? live.reduce((s, a) => s + (a.count ?? 0), 0) : null;
      const f = fBuilding.get(b.id);
      return {
        ...b,
        sharedAreas: inB.length,
        unavailableAreas: inB.length - live.length,
        capacity,
        count,
        // Level relative to the capacity of the areas that are reporting right now.
        percent: count === null || !liveCapacity ? null : Math.round((count / liveCapacity) * 100),
        status: count === null ? 'unavailable' : areaStatus(count, liveCapacity),
        prediction: f ? { predicted: Math.round(Number(f.predicted)), percent: capacity ? Math.round((Number(f.predicted) / capacity) * 100) : null, lowConfidence: f.lowConfidence } : null,
        overcrowdedAreas: inB.filter((a) => a.flags.includes('overcrowded')).length,
        openRecommendations: recs.items.filter((r) => r.buildingId === b.id).map((r) => ({ id: r.id, kind: r.kind })),
      };
    });
    return { buildings: buildingView, areas: areaView, generatedAt: new Date().toISOString() };
  }

  const guard = { preHandler: ctx.requirePermission('twin.read') };

  /* FR 5.1, 5.6, 6.3 — the campus map */
  app.get('/map', guard, async () => state());

  /* FR 5.2, 5.3 — a building's shared areas */
  app.get<{ Params: { id: string } }>('/buildings/:id', guard, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const s = await state();
    const building = s.buildings.find((b) => b.id === id);
    if (!building) throw notFound('building');
    return { building, areas: s.areas.filter((a) => a.buildingId === id).sort((a, b) => a.floor - b.floor || a.name.localeCompare(b.name)), generatedAt: s.generatedAt };
  });

  /* FR 5.5 — shared areas whose average over the period is below 30% of capacity */
  app.get('/utilization', guard, async (req) => {
    const q = ctx.parse(z.object({ from: z.iso.date(), to: z.iso.date() }), req.query);
    const { items: areas } = await call<{ items: Area[] }>('occupancy', '/internal/current');
    if (!areas.length) return { items: [], threshold: UNDERUSED_RATIO * 100 };
    const from = new Date(`${q.from}T00:00:00Z`);
    const to = new Date(new Date(`${q.to}T00:00:00Z`).getTime() + 86_400_000);
    const { items } = await call<{ items: { areaId: string; t: string; avg: number; max: number }[] }>('occupancy', '/internal/series', {
      body: { areaIds: areas.map((a) => a.areaId), from: from.toISOString(), to: to.toISOString(), bucket: '1h' },
      timeoutMs: 20000,
    });
    const agg = new Map<string, { sum: number; n: number; peak: number }>();
    for (const p of items) {
      // Opening hours only (07:00–22:00 campus time, UTC+2), so empty nights don't make every area look underused.
      const h = (new Date(p.t).getUTCHours() + 2) % 24;
      if (h < 7 || h >= 22) continue;
      const a = agg.get(p.areaId) ?? { sum: 0, n: 0, peak: 0 };
      a.sum += Number(p.avg);
      a.n++;
      a.peak = Math.max(a.peak, Number(p.max));
      agg.set(p.areaId, a);
    }
    return {
      threshold: UNDERUSED_RATIO * 100,
      items: areas
        .map((a) => {
          const g = agg.get(a.areaId);
          const avg = g && g.n ? g.sum / g.n : null;
          const pct = avg === null ? null : (avg / a.capacity) * 100;
          return {
            areaId: a.areaId, name: a.name, nameAr: a.nameAr, buildingId: a.buildingId, capacity: a.capacity,
            avg: avg === null ? null : Math.round(avg), peak: g?.peak ?? null, percent: pct === null ? null : Math.round(pct * 10) / 10,
            underused: pct !== null && pct < UNDERUSED_RATIO * 100,
          };
        })
        .sort((x, y) => (x.percent ?? 999) - (y.percent ?? 999)),
    };
  });

  app.get('/flags/history', guard, async () => ({
    items: await sql`select area_id, flag, started_at, ended_at, peak, capacity from area_flags order by started_at desc limit 100`,
  }));

  /* Keeps a record of when each area became and stopped being overcrowded. */
  async function trackFlags() {
    const { items: areas } = await call<{ items: Area[] }>('occupancy', '/internal/current');
    for (const a of areas) {
      if (a.count !== null && a.count > a.capacity) {
        await sql`
          insert into area_flags (area_id, flag, peak, capacity) values (${a.areaId}, 'overcrowded', ${a.count}, ${a.capacity})
          on conflict (area_id, flag) where ended_at is null do update set peak = greatest(area_flags.peak, excluded.peak)`;
      } else if (a.count !== null) {
        await sql`update area_flags set ended_at = now() where area_id = ${a.areaId} and flag = 'overcrowded' and ended_at is null`;
      }
    }
  }
  if (opts.jobs !== false) every(sql, 'twin.flags', 60, trackFlags, app.log);

  return ctx;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
