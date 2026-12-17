/**
 * Campus dashboards, forecasts and the campus assistant.
 *
 * Everything is computed from the other services' real records at request time. When a source
 * service cannot be reached, its section is left out and named in `unavailable`, never filled with zeros.
 * AI is optional: the assistant uses Claude with read-only, permission-checked tools when a key is set,
 * and otherwise answers common questions with labelled rules.
 */
import { z } from 'zod';
import { can, type Role } from '@modaragna/contracts';
import { aiEnabled, aiToolLoop, type AiTool, type ServiceContext } from '@modaragna/service-kit';
import {
  linearTrend, openHours, peakHours, roomUtilisation, ruleInsights, weeklyCounts,
  type InsightBooking, type InsightRoom, type InsightSession,
} from './insights-calc.js';

const TZ = () => process.env.CAMPUS_TZ ?? 'Africa/Cairo';
const uuid = z.uuid();
export const insightFilters = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    buildingId: uuid.optional(),
    departmentId: uuid.optional(),
    roomType: z.enum(['classroom', 'laboratory']).optional(),
    instructorId: uuid.optional(),
    labId: uuid.optional(),
  })
  .refine((f) => !f.from || !f.to || f.from <= f.to, { message: 'from_after_to', path: ['to'] });
export type InsightFilters = z.infer<typeof insightFilters>;

type RequestStat = {
  id: string; requesterId: string; requesterName: string; requesterRole: string; departmentId: string | null; kind: string; purpose: string; roomType: string; status: string;
  priorityScore: number; emergency: boolean; students: number; requestedSpaceId: string | null; allocatedSpaceId: string | null; currentSpaceId: string | null;
  preferredBuildingId: string | null; startsAt: string; endsAt: string; submittedAt: string; decidedAt: string | null;
};
type CampusStats = { rooms: (InsightRoom & { buildingName: string; floor: number; equipment: string[]; nameAr: string | null })[]; buildings: { id: string; code: string; name: string; nameAr: string | null; departmentId: string | null }[]; maintenance: { category: string; severity: string; status: string; n: number }[] };
type AccessStats = {
  attempts: { decision: string; source: string; reason: string; n: number }[];
  alerts: { kind: string; severity: string; status: string; n: number }[];
  byLab: { spaceId: string; spaceName: string; buildingName: string; denied: number; granted: number }[];
  byUser: { userId: string; userName: string; role: string; departmentId: string | null; attempts: number; denied: number }[];
};

const dayIso = (d: Date) => d.toISOString().slice(0, 10);
const OPEN = ['pending', 'needs_attention', 'alternative_suggested'];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function insightRoutes(ctx: ServiceContext<any>) {
  const { app, call } = ctx;

  async function settle<T>(name: string, p: Promise<T>, missing: string[]): Promise<T | null> {
    try {
      return await p;
    } catch (err) {
      app.log.warn({ err, source: name }, 'insight source unavailable');
      missing.push(name);
      return null;
    }
  }

  /** Reads every source once and applies the filters. */
  async function gather(f: InsightFilters) {
    const to = f.to ?? dayIso(new Date());
    const from = f.from ?? dayIso(new Date(Date.parse(`${to}T00:00:00Z`) - 29 * 86400_000));
    const fromTs = `${from}T00:00:00Z`;
    const toTs = new Date(Date.parse(`${to}T00:00:00Z`) + 86400_000).toISOString();
    const missing: string[] = [];
    const [campus, sessions, reservations, requests, access, departments, staff] = await Promise.all([
      settle('campus', call<CampusStats>('campus', '/internal/stats', { query: { buildingId: f.buildingId, departmentId: f.departmentId, kind: f.roomType } }), missing),
      settle('timetable', call<{ items: InsightSession[] }>('timetable', '/internal/sessions'), missing),
      settle('allocation', call<{ items: (InsightBooking & { requesterId: string })[] }>('allocation', '/internal/reservations', { query: { from: fromTs, to: toTs } }), missing),
      settle('allocation', call<{ requests: RequestStat[]; urgentIds: string[]; conflicts: { spaceId: string; kind: string; n: number }[] }>('allocation', '/internal/stats', { query: { from: fromTs, to: toTs, departmentId: f.departmentId, requesterId: f.instructorId } }), missing),
      settle('access', call<AccessStats>('access', '/internal/stats', { query: { from: fromTs, to: toTs } }), missing),
      settle('campus', call<{ items: { id: string; code: string; name: string; nameAr: string | null }[] }>('campus', '/internal/departments'), missing),
      settle('user', call<{ items: { id: string; fullName: string; role: string; departmentId: string | null }[] }>('user', '/internal/users/staff', { query: { departmentId: f.departmentId } }), missing),
    ]);
    let rooms = campus?.rooms ?? [];
    if (f.labId) rooms = rooms.filter((r) => r.id === f.labId);
    const roomIds = new Set(rooms.map((r) => r.id));
    const scoped = !!(f.buildingId || f.departmentId || f.roomType || f.labId);
    const inScope = (id: string | null) => !!id && roomIds.has(id);
    const sessionList = (sessions?.items ?? []).filter((s) => roomIds.has(s.roomId) && (!f.instructorId || s.instructorId === f.instructorId));
    const bookingList = (reservations?.items ?? []).filter((b) => roomIds.has(b.spaceId) && (!f.instructorId || b.requesterId === f.instructorId));
    const requestList = (requests?.requests ?? []).filter(
      (r) => !scoped || inScope(r.allocatedSpaceId ?? r.requestedSpaceId ?? r.currentSpaceId) || (!!f.buildingId && r.preferredBuildingId === f.buildingId && !f.labId),
    );
    const labs = (access?.byLab ?? []).filter((l) => !scoped || roomIds.has(l.spaceId));
    return {
      period: { from, to }, missing: [...new Set(missing)], campus, rooms, sessions: sessionList, bookings: bookingList, requests: requestList,
      urgentIds: new Set(requests?.urgentIds ?? []), conflicts: requests?.conflicts ?? [], access, labs, departments: departments?.items ?? [], staff: staff?.items ?? [],
    };
  }

  async function campusDashboard(f: InsightFilters) {
    const g = await gather(f);
    const hours = openHours();
    const util = roomUtilisation(g.rooms, g.sessions, g.bookings, g.period, hours, TZ());
    const ranked = [...util.rows].sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1));
    const withPct = util.rows.filter((r) => r.percent !== null);
    const avgUtil = withPct.length ? Math.round((withPct.reduce((s, r) => s + r.percent!, 0) / withPct.length) * 10) / 10 : null;
    const count = <T,>(xs: T[], key: (x: T) => string) => {
      const m = new Map<string, number>();
      for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
      return [...m].map(([k, n]) => ({ key: k, n })).sort((a, b) => b.n - a.n);
    };
    const decided = g.requests.filter((r) => r.decidedAt && (r.status === 'approved' || r.status === 'rejected'));
    const decisionHours = decided.map((r) => (Date.parse(r.decidedAt!) - Date.parse(r.submittedAt)) / 3600_000);
    const attempts = g.access?.attempts ?? [];
    const sumAttempts = (pred: (a: AccessStats['attempts'][number]) => boolean) => attempts.filter(pred).reduce((s, a) => s + a.n, 0);
    const labScoped = !!(f.buildingId || f.departmentId || f.roomType || f.labId);
    const granted = labScoped ? g.labs.reduce((s, l) => s + l.granted, 0) : sumAttempts((a) => a.decision === 'granted');
    const denied = labScoped ? g.labs.reduce((s, l) => s + l.denied, 0) : sumAttempts((a) => a.decision === 'denied');
    const openAlerts = (g.access?.alerts ?? []).filter((a) => ['new', 'acknowledged', 'investigating'].includes(a.status));
    const maintenance = g.campus?.maintenance ?? [];
    const openMaintenance = maintenance.filter((m) => m.status === 'open' || m.status === 'in_progress').reduce((s, m) => s + m.n, 0);
    const byStatus = (s: string) => g.rooms.filter((r) => r.status === s).length;
    const reqWeekly = weeklyCounts(g.requests.map((r) => r.submittedAt), 8, new Date(), TZ());
    const trend = linearTrend(reqWeekly.map((w) => w.n), 0);
    const buildings = (g.campus?.buildings ?? []).map((b) => {
      const rows = util.rows.filter((r) => r.buildingId === b.id);
      const pct = rows.filter((r) => r.percent !== null);
      return {
        id: b.id, code: b.code, name: b.name, nameAr: b.nameAr, rooms: rows.length,
        avgPercent: pct.length ? Math.round((pct.reduce((s, r) => s + r.percent!, 0) / pct.length) * 10) / 10 : null,
        unavailable: rows.filter((r) => r.status !== 'available').length,
      };
    }).filter((b) => b.rooms > 0);
    const weeks = Math.max(1, util.teachingDays / Math.max(1, hours.days.length));
    return {
      period: g.period,
      filters: f,
      unavailable: g.missing,
      openHours: { start: hours.startMin, end: hours.endMin, days: hours.days },
      kpis: {
        rooms: g.rooms.length, available: byStatus('available'), unavailable: byStatus('unavailable'), maintenance: byStatus('maintenance'),
        averageUtilisation: avgUtil,
        requests: g.requests.length,
        openRequests: g.requests.filter((r) => OPEN.includes(r.status)).length,
        urgentRequests: g.requests.filter((r) => g.urgentIds.has(r.id)).length,
        approved: g.requests.filter((r) => r.status === 'approved').length,
        rejected: g.requests.filter((r) => r.status === 'rejected').length,
        approvalRate: decided.length ? Math.round((decided.filter((r) => r.status === 'approved').length / decided.length) * 1000) / 10 : null,
        avgDecisionHours: decisionHours.length ? Math.round((decisionHours.reduce((a, b) => a + b, 0) / decisionHours.length) * 10) / 10 : null,
        accessGranted: g.access ? granted : null,
        accessDenied: g.access ? denied : null,
        openAlerts: g.access ? openAlerts.reduce((s, a) => s + a.n, 0) : null,
        criticalAlerts: g.access ? openAlerts.filter((a) => a.severity === 'critical').reduce((s, a) => s + a.n, 0) : null,
        openMaintenance: g.campus ? openMaintenance : null,
      },
      utilisation: { rows: ranked, availableHoursPerRoom: util.availableHoursPerRoom, teachingDays: util.teachingDays, method: 'timetable_plus_bookings_over_open_hours' },
      buildings,
      peak: peakHours(g.sessions, g.bookings, hours, TZ(), weeks),
      requests: {
        byStatus: count(g.requests, (r) => r.status),
        byKind: count(g.requests, (r) => r.kind),
        byDepartment: count(g.requests, (r) => r.departmentId ?? 'none'),
        byPurpose: count(g.requests, (r) => r.purpose),
        weekly: reqWeekly,
        urgent: g.requests.filter((r) => g.urgentIds.has(r.id)).sort((a, b) => b.priorityScore - a.priorityScore).slice(0, 10),
      },
      labs: g.labs,
      alerts: { open: openAlerts },
      maintenance,
      conflicts: g.conflicts.filter((c) => g.rooms.some((r) => r.id === c.spaceId)),
      insights: ruleInsights({
        utilisation: util.rows,
        openMaintenance,
        unavailableRooms: g.rooms.filter((r) => r.status !== 'available').length,
        urgentRequests: g.requests.filter((r) => g.urgentIds.has(r.id)).length,
        labDenials: g.labs.map((l) => ({ name: l.spaceName, denied: l.denied })),
        openCriticalAlerts: openAlerts.filter((a) => a.severity === 'critical').reduce((s, a) => s + a.n, 0),
        requestTrend: trend.r2 === null ? null : { slope: trend.slope, r2: trend.r2 },
      }),
      options: { buildings: g.campus?.buildings ?? [], departments: g.departments, instructors: g.staff, labs: (g.campus?.rooms ?? []).filter((r) => r.kind === 'laboratory').map((r) => ({ id: r.id, name: r.name, buildingCode: r.buildingCode })) },
    };
  }

  /** Predictive utilisation: weekly demand trends and the bookings already made for the coming weeks. */
  async function forecast(f: InsightFilters, weeksAhead: number) {
    const now = new Date();
    const history = 12;
    const histFrom = dayIso(new Date(now.getTime() - history * 7 * 86400_000));
    const g = await gather({ ...f, from: histFrom, to: dayIso(now) });
    const futureFrom = new Date(now.getTime());
    const futureTo = new Date(now.getTime() + weeksAhead * 7 * 86400_000);
    const upcoming = await settle('allocation', call<{ items: InsightBooking[] }>('allocation', '/internal/reservations', { query: { from: futureFrom.toISOString(), to: futureTo.toISOString() } }), g.missing);
    const roomIds = new Set(g.rooms.map((r) => r.id));
    const series = (type: string | null) => weeklyCounts(g.requests.filter((r) => !type || r.roomType === type).map((r) => r.submittedAt), history, now, TZ());
    const make = (label: string, type: string | null) => {
      const s = series(type);
      const t = linearTrend(s.map((x) => x.n), weeksAhead);
      const weeksWithData = s.filter((x) => x.n > 0).length;
      return {
        label, history: s, forecast: t.forecast, slope: t.slope, r2: t.r2,
        confidence: weeksWithData < 4 ? 'low' : (t.r2 ?? 0) >= 0.6 ? 'high' : 'medium',
      };
    };
    const hours = openHours();
    // Utilisation already fixed for the coming weeks: the timetable repeats, plus bookings already approved.
    const future = roomUtilisation(g.rooms, g.sessions, (upcoming?.items ?? []).filter((b) => roomIds.has(b.spaceId)), { from: dayIso(futureFrom), to: dayIso(futureTo) }, hours, TZ());
    const atRisk = future.rows.filter((r) => (r.percent ?? 0) >= 85 || r.status !== 'available').sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0)).slice(0, 10);
    // Seats: how many rooms can take each group size, against how often requests asked for that size.
    const buckets = [30, 60, 120, 250, 100000];
    const sizes = buckets.map((max, i) => {
      const min = i ? buckets[i - 1]! + 1 : 1;
      return {
        min, max: max === 100000 ? null : max,
        rooms: g.rooms.filter((r) => r.status === 'available' && r.capacity >= min).length,
        requests: g.requests.filter((r) => r.students >= min && r.students <= max).length,
      };
    });
    return {
      generatedAt: now.toISOString(),
      unavailable: g.missing,
      method: { trend: 'least_squares_weekly_counts', historyWeeks: history, weeksAhead, note: 'A straight-line trend on weekly request counts. It does not know about holidays or exam periods.' },
      demand: [make('all', null), make('classroom', 'classroom'), make('laboratory', 'laboratory')],
      fixedUtilisation: { rows: future.rows.sort((a, b) => (b.percent ?? -1) - (a.percent ?? -1)), from: dayIso(futureFrom), to: dayIso(futureTo) },
      atRisk,
      sizes,
      peak: peakHours(g.sessions, upcoming?.items ?? [], hours, TZ(), weeksAhead),
    };
  }

  /* ---------------- routes ---------------- */
  app.get('/insights/campus', { preHandler: ctx.requirePermission('dashboard.campus') }, async (req) => campusDashboard(ctx.parse(insightFilters, req.query)));
  app.get('/insights/forecast', { preHandler: ctx.requirePermission('insights.read') }, async (req) => {
    const q = ctx.parse(z.object({ weeks: z.coerce.number().int().min(1).max(12).default(4) }).and(insightFilters), req.query);
    return forecast(q, q.weeks);
  });

  /* ---------------- the campus assistant ---------------- */
  const assistantInput = z.object({ question: z.string().trim().min(3).max(1000) });

  function toolsFor(role: Role): (AiTool & { permission: string })[] {
    const date = { type: 'string', description: 'YYYY-MM-DD' } as const;
    const all: (AiTool & { permission: string })[] = [
      {
        name: 'campus_overview', permission: 'dashboard.campus',
        description: 'Key figures for the campus or a building/department: rooms by status, utilisation, requests, access attempts, alerts and maintenance, plus rule-based findings. Also lists building, department and lab ids for the other tools.',
        input_schema: { type: 'object', properties: { from: date, to: date, buildingId: { type: 'string' }, departmentId: { type: 'string' }, roomType: { type: 'string', enum: ['classroom', 'laboratory'] } } },
        run: async (i) => {
          const d = await campusDashboard(insightFilters.parse(i));
          return { period: d.period, kpis: d.kpis, buildings: d.buildings, insights: d.insights, unavailable: d.unavailable, options: { buildings: d.options.buildings.map((b) => ({ id: b.id, code: b.code, name: b.name })), departments: d.options.departments, labs: d.options.labs } };
        },
      },
      {
        name: 'room_utilisation', permission: 'dashboard.campus',
        description: 'Per-room share of open hours in use (timetable plus bookings) for a period, most used first.',
        input_schema: { type: 'object', properties: { from: date, to: date, buildingId: { type: 'string' }, departmentId: { type: 'string' }, roomType: { type: 'string', enum: ['classroom', 'laboratory'] }, order: { type: 'string', enum: ['most', 'least'] }, limit: { type: 'integer' } } },
        run: async (i) => {
          const { order, limit, ...rest } = i as { order?: string; limit?: number };
          const d = await campusDashboard(insightFilters.parse(rest));
          const rows = order === 'least' ? [...d.utilisation.rows].reverse() : d.utilisation.rows;
          return { period: d.period, rows: rows.slice(0, Math.min(50, Number(limit) || 10)), availableHoursPerRoom: d.utilisation.availableHoursPerRoom };
        },
      },
      {
        name: 'find_free_rooms', permission: 'rooms.read_all',
        description: 'Free rooms that fit a group at a time, ranked with reasons, using the same rules as real room requests.',
        input_schema: {
          type: 'object',
          properties: { students: { type: 'integer' }, startsAt: { type: 'string', description: 'ISO date-time with offset' }, endsAt: { type: 'string', description: 'ISO date-time with offset' }, roomType: { type: 'string', enum: ['classroom', 'laboratory', 'any'] }, requirements: { type: 'array', items: { type: 'string' } } },
          required: ['students', 'startsAt', 'endsAt'],
        },
        run: async (i) => call('allocation', '/internal/recommend', { body: { roomType: 'any', requirements: [], ...i } }),
      },
      {
        name: 'room_requests', permission: 'rooms.read_all',
        description: 'Room requests in a period with status, priority score, purpose and size. Use status "open" for the review queue.',
        input_schema: { type: 'object', properties: { from: date, to: date, status: { type: 'string' }, departmentId: { type: 'string' } } },
        run: async (i) => {
          const { status, ...rest } = i as { status?: string };
          const g = await gather(insightFilters.parse(rest));
          const list = g.requests.filter((r) => !status || (status === 'open' ? OPEN.includes(r.status) : r.status === status));
          return { period: g.period, count: list.length, items: list.slice(0, 40).map((r) => ({ id: r.id, requester: r.requesterName, status: r.status, score: r.priorityScore, purpose: r.purpose, students: r.students, startsAt: r.startsAt, urgent: g.urgentIds.has(r.id) })) };
        },
      },
      {
        name: 'lab_access_summary', permission: 'access.logs.read',
        description: 'Laboratory access attempts (granted and refused, simulated and verified kept apart) per lab and reason, and open IT alerts by kind and severity.',
        input_schema: { type: 'object', properties: { from: date, to: date } },
        run: async (i) => {
          const g = await gather(insightFilters.parse(i));
          return { period: g.period, attempts: g.access?.attempts ?? null, labs: g.labs, alerts: g.access?.alerts.filter((a) => ['new', 'acknowledged', 'investigating'].includes(a.status)) ?? null, unavailable: g.missing };
        },
      },
      {
        name: 'utilisation_forecast', permission: 'insights.read',
        description: 'Demand trend for room requests and the utilisation already fixed for the coming weeks, with rooms at risk and the method used.',
        input_schema: { type: 'object', properties: { weeks: { type: 'integer' } } },
        run: async (i) => forecast({}, Math.min(12, Math.max(1, Number((i as { weeks?: number }).weeks) || 4))),
      },
    ];
    return all.filter((t) => can(role, t.permission as never));
  }

  /** Without AI: a handful of common questions answered from one tool, clearly labelled as rules. */
  async function ruleAnswer(question: string, tools: ReturnType<typeof toolsFor>) {
    const q = question.toLowerCase();
    const pick = (name: string) => tools.find((t) => t.name === name);
    const intents: [RegExp, string, Record<string, unknown>][] = [
      [/(least|under|idle|empty|أقل)/, 'room_utilisation', { order: 'least', limit: 10 }],
      [/(utili[sz]|busiest|most used|occupied|استخدام|إشغال)/, 'room_utilisation', { order: 'most', limit: 10 }],
      [/(alert|security|denied|refus|access|lab|تنبيه|معمل|دخول)/, 'lab_access_summary', {}],
      [/(forecast|predict|next week|coming|trend|توقع)/, 'utilisation_forecast', { weeks: 4 }],
      [/(request|queue|pending|approv|طلب)/, 'room_requests', { status: 'open' }],
    ];
    for (const [re, name, input] of intents) {
      const tool = pick(name);
      if (re.test(q) && tool) return { tool: name, input, data: await tool.run(input) };
    }
    const tool = pick('campus_overview');
    return tool ? { tool: 'campus_overview', input: {}, data: await tool.run({}) } : null;
  }

  app.post('/insights/assistant', { preHandler: ctx.requirePermission('assistant.ask') }, async (req) => {
    const me = ctx.user(req);
    const { question } = ctx.parse(assistantInput, req.body);
    const tools = toolsFor(me.role as Role);
    const today = dayIso(new Date());
    let out: { mode: 'ai' | 'rules'; answer: string | null; calls: { tool: string; input: Record<string, unknown>; ok: boolean }[]; data?: unknown; refused?: boolean };
    if (aiEnabled()) {
      try {
        const r = await aiToolLoop({
          system:
            `You are the campus operations assistant for a university smart campus system. Today is ${today} (campus time zone ${TZ()}). ` +
            'Answer only from the results of the tools you call. Never invent rooms, people, numbers or dates; if the tools do not give the answer, say so plainly. ' +
            'Name the period and filters behind every figure. Keep answers short, in the language of the question. You can read data but cannot change anything: ' +
            'to act (approve a request, grant access, resolve an alert) tell the user which screen to use. Priority scores and recommendations are advisory; administrators decide.',
          question,
          tools,
        });
        out = { mode: 'ai', answer: r.answer, calls: r.calls, refused: r.refused };
      } catch (err) {
        req.log.warn({ err }, 'assistant AI failed; using rules');
        const r = await ruleAnswer(question, tools);
        out = { mode: 'rules', answer: null, calls: r ? [{ tool: r.tool, input: r.input, ok: true }] : [], data: r };
      }
    } else {
      const r = await ruleAnswer(question, tools);
      out = { mode: 'rules', answer: null, calls: r ? [{ tool: r.tool, input: r.input, ok: true }] : [], data: r };
    }
    call('user', '/internal/audit', { body: { userId: me.userId, action: 'assistant_question', result: 'success', detail: { question: question.slice(0, 300), mode: out.mode, tools: out.calls.map((c) => c.tool) }, ip: req.ip } }).catch(() => {});
    return { ...out, tools: tools.map((t) => t.name) };
  });

  return { campusDashboard, forecast };
}

