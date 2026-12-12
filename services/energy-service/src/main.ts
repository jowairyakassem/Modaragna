import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { thresholdsInput } from '@modaragna/contracts';
import { badRequest, conflict, createService, every, loadConfig, notFound, notify, start } from '@modaragna/service-kit';
import { evaluate, parseReadingsCsv, type Thresholds } from './rules.js';

const here = path.dirname(fileURLToPath(import.meta.url));

type Area = { areaId: string; buildingId: string; capacity: number; count: number | null };
type Forecast = { targetId: string; predicted: number; capacity: number; lowConfidence: boolean };
type Building = { id: string; code: string; name: string; nameAr: string | null };

export async function buildApp(opts: { jobs?: boolean } = {}) {
  const config = loadConfig(4006);
  const ctx = await createService({
    name: 'energy',
    schema: 'energy',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
    bodyLimit: 5 * 1024 * 1024,
  });
  const { app, sql, call } = ctx;
  const audit = (req: Parameters<typeof ctx.user>[0], action: string, detail: Record<string, unknown>) =>
    call('user', '/internal/audit', { body: { userId: ctx.user(req).userId, action, result: 'success', detail, ip: req.ip } }).catch(() => {});

  const getThresholds = async (): Promise<Thresholds & { updatedAt: Date; updatedByName: string | null }> => {
    const [t] = await sql`select low_percent, high_percent, updated_at, updated_by_name from thresholds`;
    return t as never;
  };

  /* FR 7.1, 7.2: check each building against current and predicted occupancy */
  async function checkCycle() {
    const [{ items: areas }, { buildings: forecasts }, { items: buildings }] = await Promise.all([
      call<{ items: Area[] }>('occupancy', '/internal/current'),
      call<{ buildings: Forecast[] }>('prediction', '/internal/forecast'),
      call<{ items: Building[] }>('campus', '/internal/buildings'),
    ]);
    const t = await getThresholds();
    for (const f of forecasts) {
      const inB = areas.filter((a) => a.buildingId === f.targetId);
      // Only judge a building when every one of its areas has a live count.
      if (!inB.length || inB.some((a) => a.count === null)) continue;
      const current = inB.reduce((s, a) => s + (a.count ?? 0), 0);
      const capacity = inB.reduce((s, a) => s + a.capacity, 0);
      const decision = evaluate({ current, predicted: Number(f.predicted), capacity }, t);
      if (!decision) continue;
      const [row] = await sql`
        insert into recommendations (building_id, kind, rule, current_count, predicted_count, capacity, current_percent, predicted_percent, low_threshold, high_threshold)
        values (${f.targetId}, ${decision.kind}, ${decision.rule}, ${current}, ${Math.round(Number(f.predicted))}, ${capacity},
                ${(current / capacity) * 100}, ${(Number(f.predicted) / capacity) * 100}, ${t.lowPercent}, ${t.highPercent})
        on conflict (building_id, kind) where status = 'open' do nothing
        returning id, current_percent, predicted_percent`;
      if (!row) continue; // an open recommendation of this kind already exists
      const b = buildings.find((x) => x.id === f.targetId);
      await notify(call, {
        roles: ['facility_manager'],
        type: 'energy_recommendation',
        titleKey: 'energy_recommendation.title',
        bodyKey: 'energy_recommendation.body',
        params: {
          building: b?.name ?? '',
          action: decision.kind === 'reduce_cooling_lighting' ? 'energy.reduce' : 'energy.prepare',
          current: Math.round(Number(row.currentPercent)),
          predicted: Math.round(Number(row.predictedPercent)),
        },
        link: `/energy?recommendation=${row.id}`,
        dedupeKey: `energy:${row.id}`,
      }).catch((err) => app.log.error({ err }, 'energy notification failed'));
    }
  }

  const read = { preHandler: ctx.requirePermission('energy.read') };

  /* FR 7.3, 7.4: each recommendation shows its occupancy values and triggering rule */
  app.get('/recommendations', read, async (req) => {
    const q = ctx.parse(z.object({ status: z.enum(['open', 'accepted', 'dismissed', 'all']).default('open'), buildingId: z.uuid().optional() }), req.query);
    return {
      items: await sql`
        select * from recommendations
        where (${q.status} = 'all' or status = ${q.status}) and (${q.buildingId ?? null}::uuid is null or building_id = ${q.buildingId ?? null})
        order by created_at desc limit 200`,
    };
  });

  /* FR 7.5, 7.6, 7.7: accept or dismiss, recording who and when */
  app.post<{ Params: { id: string } }>('/recommendations/:id/decision', { preHandler: ctx.requirePermission('energy.decide') }, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const body = ctx.parse(z.object({ decision: z.enum(['accepted', 'dismissed']), note: z.string().trim().max(300).optional() }), req.body);
    const [row] = await sql`
      update recommendations set status = ${body.decision}, decided_by = ${me.userId}, decided_by_name = ${me.name}, decided_at = now(), decision_note = ${body.note ?? null}
      where id = ${id} and status = 'open' returning *`;
    if (!row) {
      const [exists] = await sql`select status from recommendations where id = ${id}`;
      if (!exists) throw notFound('recommendation');
      throw conflict('already_decided', 'Someone already decided on this recommendation.', { status: exists.status });
    }
    await audit(req, `energy_recommendation_${body.decision}`, { id, kind: row.kind, buildingId: row.buildingId });
    return { recommendation: row };
  });

  /* FR 7.8: change the thresholds */
  app.get('/thresholds', read, async () => ({ thresholds: await getThresholds() }));
  app.put('/thresholds', { preHandler: ctx.requirePermission('energy.configure') }, async (req) => {
    const me = ctx.user(req);
    const t = ctx.parse(thresholdsInput, req.body);
    const before = await getThresholds();
    await sql`update thresholds set low_percent = ${t.lowPercent}, high_percent = ${t.highPercent}, updated_by = ${me.userId}, updated_by_name = ${me.name}, updated_at = now()`;
    await audit(req, 'energy_thresholds_changed', { from: { low: before.lowPercent, high: before.highPercent }, to: t });
    return { thresholds: await getThresholds() };
  });

  /* FR 7.10: upload daily readings per building */
  app.post('/readings/upload', { preHandler: ctx.requirePermission('energy.upload') }, async (req, reply) => {
    const me = ctx.user(req);
    const body = ctx.parse(z.object({ buildingId: z.uuid(), filename: z.string().max(200).optional(), csv: z.string().min(1).max(4_000_000) }), req.body);
    const { items: buildings } = await call<{ items: Building[] }>('campus', '/internal/buildings');
    if (!buildings.some((b) => b.id === body.buildingId)) throw badRequest('unknown_building', 'Choose an existing building.');
    const parsed = parseReadingsCsv(body.csv);
    if (!parsed.rows.length && !parsed.errors.length) throw badRequest('empty_file', 'The file has no readings.');
    const [upload] = await sql`
      insert into uploads (building_id, filename, accepted, rejected, errors, uploaded_by)
      values (${body.buildingId}, ${body.filename ?? null}, ${parsed.rows.length}, ${parsed.errors.length}, ${sql.json(parsed.errors as never)}, ${me.userId})
      returning id, uploaded_at`;
    for (const r of parsed.rows)
      await sql`
        insert into readings (building_id, reading_date, kwh, upload_id) values (${body.buildingId}, ${r.date}, ${r.kwh}, ${upload!.id as string})
        on conflict (building_id, reading_date) do update set kwh = excluded.kwh, upload_id = excluded.upload_id`;
    await audit(req, 'energy_readings_uploaded', { buildingId: body.buildingId, accepted: parsed.rows.length, rejected: parsed.errors.length });
    return reply.status(201).send({ uploadId: upload!.id, accepted: parsed.rows.length, rejected: parsed.errors.length, errors: parsed.errors });
  });

  app.get('/uploads', read, async () => ({
    items: await sql`select id, building_id, filename, accepted, rejected, uploaded_at from uploads order by uploaded_at desc limit 20`,
  }));

  /* FR 7.11: energy against occupancy over a period */
  app.get('/comparison', read, async (req) => {
    const q = ctx.parse(z.object({ buildingId: z.uuid(), from: z.iso.date(), to: z.iso.date() }), req.query);
    return { days: await comparison(q.buildingId, q.from, q.to) };
  });

  async function comparison(buildingId: string, from: string, to: string) {
    const readings = await sql`select reading_date::text as date, kwh::float as kwh from readings where building_id = ${buildingId} and reading_date between ${from} and ${to} order by reading_date`;
    const { items: spaces } = await call<{ items: { id: string; buildingId: string; kind: string; capacity: number }[] }>('campus', '/internal/spaces');
    const areaIds = spaces.filter((s) => s.buildingId === buildingId && s.kind === 'shared_area').map((s) => s.id);
    const { items: occ } = areaIds.length
      ? await call<{ items: { areaId: string; t: string; avg: number }[] }>('occupancy', '/internal/series', {
          body: { areaIds, from: `${from}T00:00:00Z`, to: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000).toISOString(), bucket: '1h' },
          timeoutMs: 20000,
        })
      : { items: [] };
    // Average people in the building per day, counting opening hours only (07:00–22:00 campus time).
    const perDay = new Map<string, Map<string, number>>();
    for (const p of occ) {
      const t = new Date(p.t);
      const local = new Date(t.getTime() + 2 * 3_600_000); // Cairo, UTC+2
      const h = local.getUTCHours();
      if (h < 7 || h >= 22) continue;
      const day = local.toISOString().slice(0, 10);
      const slot = t.toISOString();
      const m = perDay.get(day) ?? new Map<string, number>();
      m.set(slot, (m.get(slot) ?? 0) + Number(p.avg));
      perDay.set(day, m);
    }
    const capacity = spaces.filter((s) => areaIds.includes(s.id)).reduce((a, s) => a + s.capacity, 0);
    const days: { date: string; kwh: number | null; avgOccupancy: number | null; occupancyPercent: number | null }[] = [];
    for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d = new Date(d.getTime() + 86_400_000)) {
      const key = d.toISOString().slice(0, 10);
      const slots = perDay.get(key);
      const avg = slots && slots.size ? [...slots.values()].reduce((a, b) => a + b, 0) / slots.size : null;
      days.push({
        date: key,
        kwh: (readings.find((r) => r.date === key)?.kwh as number | undefined) ?? null,
        avgOccupancy: avg === null ? null : Math.round(avg),
        occupancyPercent: avg === null || !capacity ? null : Math.round((avg / capacity) * 1000) / 10,
      });
    }
    return days;
  }

  const svc = { preHandler: ctx.requireService };
  app.get('/internal/recommendations', svc, async () => ({ items: await sql`select * from recommendations where status = 'open' order by created_at desc` }));
  app.post('/internal/report', svc, async (req) => {
    const b = ctx.parse(z.object({ from: z.iso.date(), to: z.iso.date() }), req.body);
    const { items: buildings } = await call<{ items: Building[] }>('campus', '/internal/buildings');
    const out = [];
    for (const bd of buildings) {
      const days = await comparison(bd.id, b.from, b.to);
      const kwh = days.reduce((a, d) => a + (d.kwh ?? 0), 0);
      const occDays = days.filter((d) => d.avgOccupancy !== null);
      const readingDays = days.filter((d) => d.kwh !== null).length;
      out.push({
        buildingId: bd.id,
        code: bd.code,
        name: bd.name,
        nameAr: bd.nameAr,
        kwh: readingDays ? Math.round(kwh * 10) / 10 : null,
        readingDays,
        avgOccupancy: occDays.length ? Math.round(occDays.reduce((a, d) => a + d.avgOccupancy!, 0) / occDays.length) : null,
        avgOccupancyPercent: occDays.length ? Math.round((occDays.reduce((a, d) => a + (d.occupancyPercent ?? 0), 0) / occDays.length) * 10) / 10 : null,
      });
    }
    return { items: out };
  });
  app.post('/internal/run', svc, async () => {
    await checkCycle();
    return { ok: true };
  });

  if (opts.jobs !== false) every(sql, 'energy.check', 5 * 60, checkCycle, app.log, false);
  return Object.assign(ctx, { checkCycle });
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
