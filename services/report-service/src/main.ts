import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { canViewReport, REPORT_ACCESS, REPORT_TYPES, type ReportType, type Role } from '@modaragna/contracts';
import { badRequest, createService, forbidden, loadConfig, notFound, start } from '@modaragna/service-kit';
import { toCsv, toPdf, type ReportDoc } from './render.js';
import { insightRoutes } from './insights.js';

const here = path.dirname(fileURLToPath(import.meta.url));

type Space = { id: string; name: string; nameAr: string | null; kind: string; capacity: number; buildingId: string; buildingCode: string; buildingName: string };
type Building = { id: string; code: string; name: string; nameAr: string | null };

export async function buildApp() {
  const config = loadConfig(4011);
  const ctx = await createService({
    name: 'report',
    schema: 'report',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
  });
  const { app, sql, call } = ctx;

  const period = z.object({ from: z.iso.date(), to: z.iso.date() }).refine((p) => p.from <= p.to, { message: 'from_after_to', path: ['to'] });

  /* FR 13.1: average and peak occupancy per building and shared area */
  async function utilization(from: string, to: string) {
    const [{ items: spaces }, { items: buildings }] = await Promise.all([
      call<{ items: Space[] }>('campus', '/internal/spaces'),
      call<{ items: Building[] }>('campus', '/internal/buildings'),
    ]);
    const areas = spaces.filter((s) => s.kind === 'shared_area');
    const { items } = areas.length
      ? await call<{ items: { areaId: string; t: string; avg: number; max: number }[] }>('occupancy', '/internal/series', {
          body: { areaIds: areas.map((a) => a.id), from: `${from}T00:00:00Z`, to: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000).toISOString(), bucket: '1h' },
          timeoutMs: 30000,
        })
      : { items: [] };
    const open = (t: string) => {
      const h = (new Date(t).getUTCHours() + 2) % 24; // campus opening hours, 07:00–22:00
      return h >= 7 && h < 22;
    };
    const areaRows = areas.map((a) => {
      const pts = items.filter((p) => p.areaId === a.id && open(p.t));
      const avg = pts.length ? pts.reduce((s, p) => s + Number(p.avg), 0) / pts.length : null;
      const peak = pts.length ? Math.max(...pts.map((p) => Number(p.max))) : null;
      return {
        building: a.buildingCode, area: a.name, areaAr: a.nameAr, capacity: a.capacity,
        avg: avg === null ? null : Math.round(avg * 10) / 10, avgPercent: avg === null ? null : Math.round((avg / a.capacity) * 1000) / 10,
        peak, peakPercent: peak === null ? null : Math.round((peak / a.capacity) * 1000) / 10,
      };
    });
    const buildingRows = buildings.map((b) => {
      const inB = areas.filter((a) => a.buildingId === b.id);
      const cap = inB.reduce((s, a) => s + a.capacity, 0);
      const bySlot = new Map<string, { avg: number; max: number }>();
      for (const p of items) {
        if (!inB.some((a) => a.id === p.areaId) || !open(p.t)) continue;
        const v = bySlot.get(p.t) ?? { avg: 0, max: 0 };
        v.avg += Number(p.avg);
        v.max += Number(p.max);
        bySlot.set(p.t, v);
      }
      const vals = [...bySlot.values()];
      const avg = vals.length ? vals.reduce((s, v) => s + v.avg, 0) / vals.length : null;
      const peak = vals.length ? Math.max(...vals.map((v) => v.max)) : null;
      return {
        building: b.code, name: b.name, nameAr: b.nameAr, capacity: cap,
        avg: avg === null ? null : Math.round(avg * 10) / 10, avgPercent: avg === null || !cap ? null : Math.round((avg / cap) * 1000) / 10,
        peak, peakPercent: peak === null || !cap ? null : Math.round((peak / cap) * 1000) / 10,
      };
    });
    return { buildings: buildingRows, areas: areaRows };
  }

  /* FR 13.3: average prediction error per building, as % of capacity */
  async function accuracy(from: string, to: string) {
    const [acc, { items: buildings }] = await Promise.all([
      call<{ overallAreaErrorPercent: number | null; buildings: { id: string; errorPercent: number | null; samples: number }[] }>('prediction', '/internal/accuracy', {
        body: { from: `${from}T00:00:00Z`, to: new Date(new Date(`${to}T00:00:00Z`).getTime() + 86_400_000).toISOString() },
      }),
      call<{ items: Building[] }>('campus', '/internal/buildings'),
    ]);
    return {
      overallAreaErrorPercent: acc.overallAreaErrorPercent === null ? null : Math.round(acc.overallAreaErrorPercent * 10) / 10,
      buildings: buildings.map((b) => {
        const r = acc.buildings.find((x) => x.id === b.id);
        return { building: b.code, name: b.name, nameAr: b.nameAr, errorPercent: r?.errorPercent == null ? null : Math.round(r.errorPercent * 10) / 10, samples: r?.samples ?? 0 };
      }),
    };
  }

  /* FR 13.4: what each feature stores, read from the live database schemas */
  async function privacy() {
    const [occ, att] = await Promise.all([
      call<{ countsColumns: string[]; tables: { tableName: string; columns: string[] }[]; storesImages: boolean }>('occupancy', '/internal/privacy'),
      call<{ tables: { tableName: string; columns: string[] }[]; storesFrames: boolean }>('attendance', '/internal/privacy'),
    ]);
    const expected = ['area_id', 'counted_at', 'people'];
    const countsOk = JSON.stringify(occ.countsColumns) === JSON.stringify(expected);
    const identifiers = /(name|email|face|image|photo|frame|student|user|track|embedding|signature)/i;
    const occupancyIdentifiers = occ.tables.filter((t) => t.tableName === 'counts').flatMap((t) => t.columns.filter((c) => identifiers.test(c)));
    return {
      occupancyHoldsImagesOrIdentifiers: !countsOk || occupancyIdentifiers.length > 0 || occ.storesImages,
      occupancyCountColumns: occ.countsColumns,
      features: [
        { feature: 'Occupancy monitoring', stores: occ.countsColumns.join(', '), personal: 'No', images: 'No — frames are discarded after counting' },
        { feature: 'Camera health', stores: (occ.tables.find((t) => t.tableName === 'camera_health')?.columns ?? []).join(', '), personal: 'No', images: 'No' },
        ...att.tables
          .filter((t) => ['records', 'corrections', 'attempts'].includes(t.tableName))
          .map((t) => ({ feature: `Attendance (${t.tableName})`, stores: t.columns.join(', '), personal: 'Student ID', images: 'No — camera frames are discarded after matching' })),
        { feature: 'Lecture recordings', stores: 'course, instructor, title, date, audio/video file', personal: 'Instructor voice', images: 'Video recordings uploaded by instructors' },
        { feature: 'Audit log', stores: 'user, email, action, result, time, IP address', personal: 'Yes', images: 'No' },
      ],
    };
  }

  async function build(type: ReportType, from: string | null, to: string | null) {
    if (type === 'privacy') return privacy();
    if (!from || !to) throw badRequest('period_required', 'Choose a period for this report.');
    if (type === 'utilization') return utilization(from, to);
    if (type === 'energy') return call('energy', '/internal/report', { body: { from, to }, timeoutMs: 60000 });
    return accuracy(from, to);
  }

  insightRoutes(ctx);

  const guard = { preHandler: ctx.requirePermission('reports.read') };
  const allowed = (role: Role) => REPORT_TYPES.filter((t) => canViewReport(role, t));

  /* FR 13.6: each role sees only its reports */
  app.get('/', guard, async (req) => {
    const me = ctx.user(req);
    return {
      types: allowed(me.role),
      recent: await sql`select id, type, period_from, period_to, generated_at from reports where generated_by = ${me.userId} order by generated_at desc limit 20`,
    };
  });

  app.post('/', guard, async (req, reply) => {
    const me = ctx.user(req);
    const body = ctx.parse(z.object({ type: z.enum(REPORT_TYPES), from: z.iso.date().optional(), to: z.iso.date().optional() }), req.body);
    if (!canViewReport(me.role, body.type)) {
      ctx.auditDenied(req, `report.${body.type}`);
      throw forbidden('This report is not available for your role.');
    }
    if (body.type !== 'privacy') ctx.parse(period, { from: body.from, to: body.to });
    const data = await build(body.type, body.from ?? null, body.to ?? null);
    const [row] = await sql`
      insert into reports (type, period_from, period_to, data, generated_by, generated_by_role)
      values (${body.type}, ${body.from ?? null}, ${body.to ?? null}, ${sql.json(data as never)}, ${me.userId}, ${me.role})
      returning id, type, period_from, period_to, data, generated_at`;
    return reply.status(201).send({ report: row });
  });

  const load = async (id: string, role: Role, req: Parameters<typeof ctx.user>[0]) => {
    const [r] = await sql`select * from reports where id = ${id}`;
    if (!r) throw notFound('report');
    if (!canViewReport(role, r.type as ReportType)) {
      ctx.auditDenied(req, `report.${r.type}`);
      throw forbidden('This report is not available for your role.');
    }
    return r;
  };

  app.get<{ Params: { id: string } }>('/:id', guard, async (req) => {
    const me = ctx.user(req);
    const r = await load(ctx.parse(z.uuid(), req.params.id), me.role, req);
    // The same tables the PDF and CSV exports contain, so the screen matches the files.
    return { report: r, doc: toDoc(r.type as ReportType, r.data as never, r.periodFrom as Date | null, r.periodTo as Date | null) };
  });

  /* FR 13.5 export, FR 11.2 audit of every export */
  app.get<{ Params: { id: string }; Querystring: { format?: string } }>('/:id/export', guard, async (req, reply) => {
    const me = ctx.user(req);
    const format = ctx.parse(z.enum(['pdf', 'csv']), req.query.format ?? 'pdf');
    const r = await load(ctx.parse(z.uuid(), req.params.id), me.role, req);
    const doc = toDoc(r.type as ReportType, r.data as never, r.periodFrom as Date | null, r.periodTo as Date | null);
    await sql`insert into exports (report_id, format, exported_by) values (${r.id as string}, ${format}, ${me.userId})`;
    await call('user', '/internal/audit', {
      body: { userId: me.userId, action: 'report_exported', result: 'success', detail: { reportId: r.id, type: r.type, format }, ip: req.ip },
    });
    const name = `modaragna-${r.type}-${(r.periodFrom as Date | null)?.toISOString().slice(0, 10) ?? new Date().toISOString().slice(0, 10)}.${format}`;
    reply.header('content-disposition', `attachment; filename="${name}"`).header('cache-control', 'no-store');
    if (format === 'csv') return reply.type('text/csv; charset=utf-8').send(toCsv(doc));
    return reply.type('application/pdf').send(await toPdf(doc));
  });

  app.get('/access', guard, async () => ({ access: REPORT_ACCESS }));
  return ctx;
}

const TITLES: Record<ReportType, string> = {
  utilization: 'Utilization report',
  energy: 'Energy report',
  prediction_accuracy: 'Prediction accuracy report',
  privacy: 'Privacy report',
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toDoc(type: ReportType, data: any, from: Date | null, to: Date | null): ReportDoc {
  const period = from && to ? `${from.toISOString().slice(0, 10)} to ${to.toISOString().slice(0, 10)}` : 'Current platform state';
  if (type === 'utilization')
    return {
      title: TITLES[type], subtitle: period, notes: ['Averages and peaks cover opening hours (07:00–22:00). Only shared areas are counted.'],
      tables: [
        { title: 'Buildings', columns: [{ key: 'building', label: 'Building' }, { key: 'name', label: 'Name' }, { key: 'capacity', label: 'Shared capacity', align: 'right' }, { key: 'avg', label: 'Average', align: 'right' }, { key: 'avgPercent', label: 'Average %', align: 'right' }, { key: 'peak', label: 'Peak', align: 'right' }, { key: 'peakPercent', label: 'Peak %', align: 'right' }], rows: data.buildings },
        { title: 'Shared areas', columns: [{ key: 'building', label: 'Building' }, { key: 'area', label: 'Area' }, { key: 'capacity', label: 'Capacity', align: 'right' }, { key: 'avg', label: 'Average', align: 'right' }, { key: 'avgPercent', label: 'Average %', align: 'right' }, { key: 'peak', label: 'Peak', align: 'right' }, { key: 'peakPercent', label: 'Peak %', align: 'right' }], rows: data.areas },
      ],
    };
  if (type === 'energy')
    return {
      title: TITLES[type], subtitle: period, notes: ['Energy comes from uploaded meter readings. Occupancy is the daily average during opening hours.'],
      tables: [{ title: 'Buildings', columns: [{ key: 'code', label: 'Building' }, { key: 'name', label: 'Name' }, { key: 'kwh', label: 'Energy (kWh)', align: 'right' }, { key: 'readingDays', label: 'Days with readings', align: 'right' }, { key: 'avgOccupancy', label: 'Avg occupancy', align: 'right' }, { key: 'avgOccupancyPercent', label: 'Avg occupancy %', align: 'right' }], rows: data.items }],
    };
  if (type === 'prediction_accuracy')
    return {
      title: TITLES[type], subtitle: period,
      notes: [`Mean absolute error of the next-hour prediction as a percentage of capacity. Across shared areas: ${data.overallAreaErrorPercent ?? '—'}%. Target: 15% or less.`],
      tables: [{ title: 'Buildings', columns: [{ key: 'building', label: 'Building' }, { key: 'name', label: 'Name' }, { key: 'errorPercent', label: 'Average error %', align: 'right' }, { key: 'samples', label: 'Predictions checked', align: 'right' }], rows: data.buildings }],
    };
  return {
    title: TITLES[type], subtitle: period,
    notes: [
      data.occupancyHoldsImagesOrIdentifiers
        ? 'WARNING: occupancy data holds fields beyond area, time and count. Investigate immediately.'
        : `Occupancy data holds no image and no personal identifier. Stored fields: ${data.occupancyCountColumns.join(', ')}.`,
    ],
    tables: [{ title: 'Data stored by each feature', columns: [{ key: 'feature', label: 'Feature' }, { key: 'stores', label: 'Fields stored' }, { key: 'personal', label: 'Personal data' }, { key: 'images', label: 'Images' }], rows: data.features }],
  };
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
