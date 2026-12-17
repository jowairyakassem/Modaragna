/**
 * Allocation Service: room change and reservation requests.
 *
 * Submit → validate rooms and permissions → deterministic priority score → recommendations →
 * administrator review (approve, reject or suggest an alternative) → transactional allocation →
 * notification. AI only advises (urgency reading, explanations); an administrator decides.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  alternativeResponseInput,
  can,
  compareRequests,
  DEFAULT_PRIORITY_WEIGHTS,
  hasCapability,
  MAX_BOOKING_DAYS_AHEAD,
  OPEN_REQUEST_STATUSES,
  priorityScore,
  priorityWeightsInput,
  REQUEST_STATUSES,
  reviewInput,
  roomRequestInput,
  type PriorityWeights,
  type Role,
} from '@modaragna/contracts';
import { aiEnabled, aiJson, badRequest, conflict, createService, forbidden, HttpError, loadConfig, notFound, notify, start, type Sql } from '@modaragna/service-kit';
import type { FastifyRequest } from 'fastify';
import { busyRooms, busyWeekly, recommendRooms, roomProblem, ruleUrgency, URGENCY_LEVELS, type Booking, type Room, type Urgency, type WeeklySession } from './rooms.js';

const here = path.dirname(fileURLToPath(import.meta.url));
/** Three refused allocations for one room within a week raise a smart alert. */
export const CONFLICT_PATTERN = { count: 3, days: 7 } as const;

type Profile = { user: { id: string; fullName: string; role: Role; departmentId: string | null; active: boolean }; capabilities: { capability: string; expiresAt: string | null }[] };
type RequestRow = {
  id: string; requesterId: string; requesterRole: Role; requesterName: string; departmentId: string | null; kind: string; purpose: string;
  roomType: 'classroom' | 'laboratory' | 'any'; scope: 'once' | 'term'; sessionId: string | null; currentSpaceId: string | null; currentCapacity: number | null;
  requestedSpaceId: string | null; preferredBuildingId: string | null; expectedCapacity: number; students: number; startsAt: Date; endsAt: Date;
  emergency: boolean; reason: string; requirements: string[]; notes: string | null; status: string; priorityScore: number; suggestedSpaceId: string | null;
  allocatedSpaceId: string | null; submittedAt: Date; attentionReason: string | null;
};

export async function buildApp() {
  const config = loadConfig(4014);
  const ctx = await createService({ name: 'allocation', schema: 'allocation', config, migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations') });
  const { app, sql, call } = ctx;
  const audit = (req: FastifyRequest, action: string, detail: Record<string, unknown>, result: 'success' | 'denied' | 'failure' = 'success') =>
    call('user', '/internal/audit', { body: { userId: ctx.user(req).userId, action, result, detail, ip: req.ip } }).catch(() => {});

  /* ---------------- peers ---------------- */
  const rooms = async () => (await call<{ items: Room[] }>('campus', '/internal/spaces')).items.filter((r) => r.kind !== 'shared_area');
  const sessions = async () => (await call<{ items: WeeklySession[] }>('timetable', '/internal/sessions')).items;
  const profile = (userId: string) => call<Profile>('user', `/internal/users/${userId}/profile`);
  /** Labs this person may use under the access policies or a grant (ignoring today's hours). */
  const permittedLabs = async (userId: string, labIds: string[]): Promise<Set<string>> => {
    if (!labIds.length) return new Set();
    const r = await call<{ permitted: string[] }>('access', '/internal/check-eligibility', { body: { userId, spaceIds: labIds } });
    return new Set(r.permitted);
  };
  const bookings = async (tx: Sql = sql, from?: Date, to?: Date): Promise<Booking[]> =>
    (
      await tx`
        select r.space_id, lower(r.during) as starts_at, upper(r.during) as ends_at, r.request_id from reservations r
        where r.status = 'active' and (${from ?? null}::timestamptz is null or upper(r.during) > ${from ?? null})
          and (${to ?? null}::timestamptz is null or lower(r.during) < ${to ?? null})`
    ).map((b) => ({ spaceId: String(b.spaceId), startsAt: new Date(b.startsAt as string), endsAt: new Date(b.endsAt as string), requestId: String(b.requestId) }));

  const weights = async (): Promise<{ weights: PriorityWeights; version: number }> => {
    const [r] = await sql`select weights, version from priority_rules where id = 1`;
    return r ? { weights: { ...DEFAULT_PRIORITY_WEIGHTS, ...(r.weights as PriorityWeights) }, version: Number(r.version) } : { weights: DEFAULT_PRIORITY_WEIGHTS, version: 0 };
  };
  const scoreOf = (r: RequestRow, conflictFlag: boolean, w: PriorityWeights, now = new Date()) =>
    priorityScore(
      { emergency: r.emergency, students: r.students, currentCapacity: r.currentCapacity, conflict: conflictFlag, purpose: r.purpose as never, startsAt: new Date(r.startsAt), submittedAt: new Date(r.submittedAt), now },
      w,
    );
  /** The conflict factor: the requester's current room is out of service, or the request was flagged after a room change. */
  const conflictFor = (r: Pick<RequestRow, 'currentSpaceId' | 'status'>, roomList: Room[]) => {
    const current = roomList.find((x) => x.id === r.currentSpaceId);
    return (!!current && current.status !== 'available') || r.status === 'needs_attention';
  };

  const event = (tx: Sql, requestId: string, actorId: string | null, name: string, detail: Record<string, unknown> = {}) =>
    tx`insert into request_events (request_id, actor_id, event, detail) values (${requestId}, ${actorId}, ${name}, ${sql.json(detail as never)})`;

  /** Advisory urgency: Claude when configured, otherwise the keyword rules. */
  async function assessUrgency(r: { reason: string; notes: string | null; purpose: string; emergency: boolean }): Promise<Urgency> {
    const text = `${r.reason}\n${r.notes ?? ''}`;
    const fallback = ruleUrgency(text);
    try {
      const ai = await aiJson({
        system:
          'You triage university room requests. Read the requester’s reason and rate how urgent it is. You only advise: an administrator decides. ' +
          'Use critical only for safety risks, high for exams or rooms that cannot be used, medium for real but non-blocking problems, low otherwise. Answer in English.',
        prompt: `Purpose: ${r.purpose}\nMarked as emergency by the requester: ${r.emergency ? 'yes' : 'no'}\nReason:\n${text.slice(0, 3000)}`,
        jsonSchema: {
          type: 'object',
          additionalProperties: false,
          properties: { level: { type: 'string', enum: [...URGENCY_LEVELS] }, signals: { type: 'array', items: { type: 'string' } }, rationale: { type: 'string' } },
          required: ['level', 'signals', 'rationale'],
        },
        validate: z.object({ level: z.enum(URGENCY_LEVELS), signals: z.array(z.string().max(60)).max(10), rationale: z.string().max(600) }),
      });
      return ai ? { ...ai, source: 'ai' } : fallback;
    } catch (err) {
      app.log.warn({ err }, 'AI urgency assessment failed; using rules');
      return fallback;
    }
  }

  /** Ranked rooms for a request, stored with their reasons. */
  async function recommendFor(r: RequestRow, tx: Sql = sql) {
    const [roomList, sessionList, bookingList] = await Promise.all([rooms(), sessions(), bookings(tx, new Date(r.startsAt), new Date(r.endsAt))]);
    const window = { startsAt: new Date(r.startsAt), endsAt: new Date(r.endsAt) };
    const busy = r.scope === 'term' ? busyWeekly(window, sessionList, r.sessionId) : busyRooms(window, sessionList, bookingList, { ignoreSessionId: r.sessionId, ignoreRequestId: r.id });
    const labs = roomList.filter((x) => x.kind === 'laboratory').map((x) => x.id);
    const allowed = await permittedLabs(r.requesterId, labs).catch(() => new Set<string>());
    const current = roomList.find((x) => x.id === r.currentSpaceId) ?? null;
    const result = recommendRooms(
      { students: r.students, roomType: r.roomType, requirements: r.requirements, preferredBuildingId: r.preferredBuildingId, currentRoom: current, departmentId: r.departmentId },
      roomList,
      busy,
      (room) => room.kind !== 'laboratory' || allowed.has(room.id),
    );
    await tx`delete from recommendations where request_id = ${r.id} and not chosen`;
    for (const it of result.items)
      await tx`insert into recommendations (request_id, space_id, rank, score, reasons, source) values (${r.id}, ${it.spaceId}, ${it.rank}, ${it.score}, ${sql.json(it.reasons as never)}, 'rules')`;
    return { ...result, rooms: roomList };
  }

  async function loadRequest(id: string, tx: Sql = sql, lock = false): Promise<RequestRow> {
    const [r] = (lock ? await tx`select * from room_requests where id = ${id} for update` : await tx`select * from room_requests where id = ${id}`) as unknown as RequestRow[];
    if (!r) throw notFound('request');
    return r;
  }

  /* =============== Submit =============== */
  app.post('/requests', { preHandler: ctx.requirePermission('rooms.request') }, async (req, reply) => {
    const me = ctx.user(req);
    const body = ctx.parse(roomRequestInput, req.body);
    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);
    if (startsAt.getTime() <= Date.now()) throw badRequest('start_in_past', 'Choose a start time in the future.');
    if (startsAt.getTime() > Date.now() + MAX_BOOKING_DAYS_AHEAD * 86400_000) throw badRequest('too_far_ahead', `Requests can be made up to ${MAX_BOOKING_DAYS_AHEAD} days ahead.`);

    // Step 2: permissions, read fresh from the User Service.
    const p = await profile(me.userId);
    if (!p.user.active) throw forbidden();
    const wantsLab = body.roomType === 'laboratory' || body.kind === 'laboratory';
    if (p.user.role === 'teaching_assistant') {
      if (!hasCapability(p.capabilities, 'rooms.request')) {
        await audit(req, 'room_request_refused', { reason: 'capability_required', capability: 'rooms.request' }, 'denied');
        throw new HttpError(403, 'capability_required', 'An administrator must allow you to submit room requests first.', { capability: 'rooms.request' });
      }
      if (wantsLab && !hasCapability(p.capabilities, 'labs.request')) {
        await audit(req, 'room_request_refused', { reason: 'capability_required', capability: 'labs.request' }, 'denied');
        throw new HttpError(403, 'capability_required', 'Teaching assistants need an administrator’s permission to request laboratories.', { capability: 'labs.request' });
      }
      if (body.scope === 'term') throw new HttpError(403, 'forbidden', 'Only the instructor of a session can move it for the whole term.');
    }

    // Step 2: the rooms named in the request.
    const [roomList, sessionList] = await Promise.all([rooms(), sessions()]);
    let currentSpaceId = body.currentSpaceId ?? null;
    if (body.sessionId) {
      const s = sessionList.find((x) => x.id === body.sessionId);
      if (!s) throw badRequest('unknown_session', 'Choose one of your timetable sessions.');
      if (p.user.role === 'instructor' && s.instructorId !== me.userId) throw new HttpError(403, 'forbidden', 'You can only change the room of your own sessions.');
      currentSpaceId = s.roomId;
    }
    const current = currentSpaceId ? roomList.find((x) => x.id === currentSpaceId) : null;
    if (currentSpaceId && !current) throw badRequest('unknown_room', 'Choose an existing room.');
    if (body.preferredBuildingId && !roomList.some((x) => x.buildingId === body.preferredBuildingId)) throw badRequest('unknown_building', 'Choose an existing building.');

    if (body.requestedSpaceId) {
      const target = roomList.find((x) => x.id === body.requestedSpaceId);
      const window = { startsAt, endsAt };
      const busy = body.scope === 'term' ? busyWeekly(window, sessionList, body.sessionId ?? null) : busyRooms(window, sessionList, await bookings(sql, startsAt, endsAt), { ignoreSessionId: body.sessionId });
      const problem = roomProblem(target, { students: body.students, requirements: body.requirements, roomType: body.roomType }, busy);
      if (problem) throw new HttpError(problem.code === 'unknown_room' ? 400 : 409, problem.code, 'The room you asked for cannot take this request.', problem.details);
      if (target!.kind === 'laboratory') {
        const ok = await permittedLabs(me.userId, [target!.id]);
        if (!ok.has(target!.id)) {
          await audit(req, 'room_request_refused', { reason: 'department_restricted', spaceId: target!.id }, 'denied');
          throw new HttpError(403, 'department_restricted', 'This laboratory is restricted to another department. Ask an administrator for access first.', { spaceId: target!.id });
        }
      }
    }

    // Step 4: deterministic priority.
    const { weights: w, version } = await weights();
    const now = new Date();
    const draft = {
      emergency: body.emergency, students: body.students, currentCapacity: current?.capacity ?? null, purpose: body.purpose, startsAt, submittedAt: now,
    } as unknown as RequestRow;
    const conflictFlag = (!!current && current.status !== 'available') || body.kind === 'room_unavailable' && !!current && current.status !== 'available';
    const breakdown = scoreOf({ ...draft, status: 'pending' }, conflictFlag, w, now);
    const urgency = await assessUrgency({ reason: body.reason, notes: body.notes ?? null, purpose: body.purpose, emergency: body.emergency });

    const created = await sql.begin(async (tx) => {
      const [row] = (await tx`
        insert into room_requests (requester_id, requester_role, requester_name, department_id, kind, purpose, room_type, scope, session_id, current_space_id, current_capacity,
          requested_space_id, preferred_building_id, expected_capacity, students, starts_at, ends_at, emergency, reason, requirements, notes, priority_score, submitted_at)
        values (${me.userId}, ${p.user.role}, ${p.user.fullName}, ${p.user.departmentId}, ${body.kind}, ${body.purpose}, ${body.roomType}, ${body.scope}, ${body.sessionId ?? null},
          ${currentSpaceId}, ${current?.capacity ?? null}, ${body.requestedSpaceId ?? null}, ${body.preferredBuildingId ?? null}, ${body.expectedCapacity}, ${body.students},
          ${startsAt}, ${endsAt}, ${body.emergency}, ${body.reason}, ${body.requirements}, ${body.notes ?? null}, ${breakdown.score}, ${now})
        returning *`) as unknown as [RequestRow];
      await tx`insert into priority_scores (request_id, stage, score, factors, weights, rule_version, ai_assessment)
        values (${row.id}, 'submitted', ${breakdown.score}, ${sql.json(breakdown.factors as never)}, ${sql.json(w as never)}, ${version}, ${sql.json(urgency as never)})`;
      await event(tx as unknown as Sql, row.id, me.userId, 'submitted', { score: breakdown.score });
      return row;
    });
    const recs = await recommendFor(created).catch((err) => {
      req.log.warn({ err }, 'could not compute recommendations');
      return null;
    });
    await audit(req, 'room_request_submitted', { id: created.id, kind: body.kind, score: breakdown.score });
    // Step 5: route to the administrators.
    notify(call, {
      roles: ['administrator'],
      type: 'room_request_review',
      titleKey: body.emergency || urgency.level === 'critical' ? 'room_request_urgent.title' : 'room_request_new.title',
      bodyKey: 'room_request_new.body',
      params: { requester: p.user.fullName, students: body.students, score: breakdown.score },
      link: `/requests/${created.id}`,
      dedupeKey: `request:${created.id}:new`,
    }).catch(() => {});
    return reply.status(201).send({ request: created, priority: breakdown, urgency, recommendations: recs?.items ?? [], excluded: recs?.excluded ?? null });
  });

  /* =============== List and read =============== */
  app.get('/requests', { preHandler: ctx.requirePermission('rooms.request', 'rooms.review', 'rooms.read_all') }, async (req) => {
    const me = ctx.user(req);
    const q = ctx.parse(
      z.object({
        status: z.enum([...REQUEST_STATUSES, 'open', 'all']).default('all'),
        requesterId: z.uuid().optional(),
        departmentId: z.uuid().optional(),
        from: z.iso.datetime({ offset: true }).optional(),
        to: z.iso.datetime({ offset: true }).optional(),
        limit: z.coerce.number().int().min(1).max(500).default(200),
      }),
      req.query,
    );
    const all = can(me.role as Role, 'rooms.review') || can(me.role as Role, 'rooms.read_all');
    const statusFilter = q.status === 'all' ? sql`true` : q.status === 'open' ? sql`status in ${sql(OPEN_REQUEST_STATUSES as string[])}` : sql`status = ${q.status}`;
    const rows = (await sql`
      select * from room_requests
      where ${statusFilter}
        and (${all} or requester_id = ${me.userId})
        and (${q.requesterId ?? null}::uuid is null or requester_id = ${q.requesterId ?? null})
        and (${q.departmentId ?? null}::uuid is null or department_id = ${q.departmentId ?? null})
        and (${q.from ?? null}::timestamptz is null or ends_at > ${q.from ?? null})
        and (${q.to ?? null}::timestamptz is null or starts_at < ${q.to ?? null})
      order by submitted_at desc limit ${q.limit}`) as unknown as RequestRow[];
    // Open requests are re-scored now (waiting time grows), then put in fair queue order.
    const { weights: w } = await weights();
    const roomList = all ? await rooms().catch(() => [] as Room[]) : [];
    const now = new Date();
    const items = rows.map((r) => {
      const open = OPEN_REQUEST_STATUSES.includes(r.status as never);
      const live = open ? scoreOf(r, conflictFor(r, roomList), w, now).score : r.priorityScore;
      return { ...r, liveScore: live };
    });
    if (all) items.sort((a, b) => {
      const ao = OPEN_REQUEST_STATUSES.includes(a.status as never), bo = OPEN_REQUEST_STATUSES.includes(b.status as never);
      if (ao !== bo) return ao ? -1 : 1;
      return ao ? compareRequests({ id: a.id, score: a.liveScore, submittedAt: a.submittedAt }, { id: b.id, score: b.liveScore, submittedAt: b.submittedAt }) : new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime();
    });
    return { items, queueRule: 'score_desc_then_submitted_asc_then_hash' };
  });

  app.get<{ Params: { id: string } }>('/requests/:id', { preHandler: ctx.requirePermission('rooms.request', 'rooms.review', 'rooms.read_all') }, async (req) => {
    const me = ctx.user(req);
    const r = await loadRequest(ctx.parse(z.uuid(), req.params.id));
    const staff = can(me.role as Role, 'rooms.review') || can(me.role as Role, 'rooms.read_all');
    if (!staff && r.requesterId !== me.userId) {
      ctx.auditDenied(req, 'rooms.read');
      throw notFound('request');
    }
    const [scores, recs, events, reservation, roomList] = await Promise.all([
      sql`select * from priority_scores where request_id = ${r.id} order by computed_at`,
      sql`select * from recommendations where request_id = ${r.id} order by rank`,
      sql`select * from request_events where request_id = ${r.id} order by at, id`,
      sql`select id, space_id, lower(during) as starts_at, upper(during) as ends_at, status, affected_at from reservations where request_id = ${r.id} order by created_at desc limit 1`,
      rooms().catch(() => [] as Room[]),
    ]);
    const { weights: w } = await weights();
    const open = OPEN_REQUEST_STATUSES.includes(r.status as never);
    const live = open ? scoreOf(r, conflictFor(r, roomList), w) : null;
    // Contenders: other open requests that overlap in time and want the same rooms. Shown to administrators for fairness.
    let contenders: unknown[] = [];
    if (staff && open) {
      const wanted = [r.requestedSpaceId, r.suggestedSpaceId, ...recs.map((x) => String(x.spaceId))].filter(Boolean) as string[];
      if (wanted.length) {
        const others = (await sql`
          select distinct q.* from room_requests q
          left join recommendations rc on rc.request_id = q.id
          where q.id <> ${r.id} and q.status in ${sql(OPEN_REQUEST_STATUSES as string[])}
            and tstzrange(q.starts_at, q.ends_at) && tstzrange(${r.startsAt}, ${r.endsAt})
            and (q.requested_space_id in ${sql(wanted)} or q.suggested_space_id in ${sql(wanted)} or rc.space_id in ${sql(wanted)})`) as unknown as RequestRow[];
        contenders = others
          .map((o) => ({ id: o.id, requesterName: o.requesterName, students: o.students, submittedAt: o.submittedAt, liveScore: scoreOf(o, conflictFor(o, roomList), w).score, status: o.status }))
          .sort((a, b) => compareRequests({ id: a.id, score: a.liveScore, submittedAt: a.submittedAt }, { id: b.id, score: b.liveScore, submittedAt: b.submittedAt }));
      }
    }
    const visibleRooms = new Map(roomList.map((x) => [x.id, x]));
    const roomInfo = (id: string | null) => {
      const x = id ? visibleRooms.get(id) : undefined;
      return x ? { id: x.id, name: x.name, nameAr: x.nameAr, buildingCode: x.buildingCode, buildingName: x.buildingName, capacity: x.capacity, kind: x.kind, status: x.status, equipment: x.equipment } : null;
    };
    return {
      request: r,
      live,
      scores,
      recommendations: recs.map((x) => ({ ...x, room: roomInfo(String(x.spaceId)) })),
      events,
      reservation: reservation[0] ?? null,
      contenders,
      rooms: { current: roomInfo(r.currentSpaceId), requested: roomInfo(r.requestedSpaceId), suggested: roomInfo(r.suggestedSpaceId), allocated: roomInfo(r.allocatedSpaceId) },
      ai: { enabled: aiEnabled() },
    };
  });

  app.post<{ Params: { id: string } }>('/requests/:id/recommendations', { preHandler: ctx.requirePermission('rooms.review') }, async (req) => {
    const r = await loadRequest(ctx.parse(z.uuid(), req.params.id));
    if (!OPEN_REQUEST_STATUSES.includes(r.status as never)) throw conflict('request_closed', 'This request is already closed.');
    const recs = await recommendFor(r);
    return { recommendations: recs.items, excluded: recs.excluded, considered: recs.considered };
  });

  /* =============== Allocation =============== */
  /**
   * Books a room for a request inside one transaction. The request row is locked, the room is
   * re-checked against the latest timetable and bookings, a per-room advisory lock serialises
   * concurrent approvals, and the exclusion constraint is the last guard against double booking.
   */
  async function allocate(requestId: string, spaceId: string, actorId: string, opts: { overrideReason?: string; note?: string | null; via: 'approve' | 'accept_alternative' }) {
    const [roomList, sessionList] = await Promise.all([rooms(), sessions()]);
    const { weights: w, version } = await weights();
    const target = roomList.find((x) => x.id === spaceId);
    try {
      return await sql.begin(async (txRaw) => {
        const tx = txRaw as unknown as Sql;
        await tx`select pg_advisory_xact_lock(hashtext(${'room:' + spaceId}))`;
        const r = await loadRequest(requestId, tx, true);
        if (!OPEN_REQUEST_STATUSES.includes(r.status as never)) throw conflict('request_closed', 'This request has already been decided.');
        const window = { startsAt: new Date(r.startsAt), endsAt: new Date(r.endsAt) };
        const busy =
          r.scope === 'term'
            ? new Map([...busyWeekly(window, sessionList, r.sessionId)].map((id) => [id, 'timetable']))
            : busyRooms(window, sessionList, await bookings(tx, window.startsAt, window.endsAt), { ignoreSessionId: r.sessionId, ignoreRequestId: r.id });
        const problem = roomProblem(target, { students: r.students, requirements: r.requirements, roomType: r.roomType }, busy);
        if (problem) {
          if (problem.code === 'room_taken') await tx`insert into conflict_events (space_id, request_id, kind) values (${spaceId}, ${r.id}, 'room_taken')`;
          throw new HttpError(problem.code === 'unknown_room' ? 400 : 409, problem.code, 'This room cannot take the request.', problem.details);
        }
        if (target!.kind === 'laboratory' && !(await permittedLabs(r.requesterId, [spaceId])).has(spaceId))
          throw new HttpError(409, 'department_restricted', 'The requester is not allowed in this laboratory. Grant access first.');

        // Fairness: a higher-ranked open request for the same room and time goes first, unless the administrator records why not.
        const rivals = (await tx`
          select distinct q.* from room_requests q left join recommendations rc on rc.request_id = q.id and rc.rank = 1
          where q.id <> ${r.id} and q.status in ${sql(OPEN_REQUEST_STATUSES as string[])}
            and tstzrange(q.starts_at, q.ends_at) && tstzrange(${r.startsAt}, ${r.endsAt})
            and (q.requested_space_id = ${spaceId} or q.suggested_space_id = ${spaceId} or rc.space_id = ${spaceId})`) as unknown as RequestRow[];
        const mine = { id: r.id, score: scoreOf(r, conflictFor(r, roomList), w).score, submittedAt: r.submittedAt };
        const ahead = rivals
          .map((o) => ({ id: o.id, score: scoreOf(o, conflictFor(o, roomList), w).score, submittedAt: o.submittedAt, requesterName: o.requesterName }))
          .filter((o) => compareRequests(o, mine) < 0)
          .sort(compareRequests);
        if (ahead.length && opts.via === 'approve' && !opts.overrideReason) {
          await tx`insert into conflict_events (space_id, request_id, kind) values (${spaceId}, ${r.id}, 'outranked')`;
          throw new HttpError(409, 'priority_override_required', 'A higher-priority request wants this room at the same time.', { ahead, mine });
        }

        const [res] = await tx`
          insert into reservations (request_id, space_id, during, created_by)
          values (${r.id}, ${spaceId}, tstzrange(${r.startsAt}, ${r.endsAt}, '[)'), ${actorId}) returning id`;
        if (r.scope === 'term' && r.sessionId)
          await call('timetable', `/internal/sessions/${r.sessionId}/move`, { body: { roomId: spaceId, changedBy: actorId, requestId: r.id } });
        const breakdown = scoreOf(r, conflictFor(r, roomList), w);
        await tx`
          update room_requests set status = 'approved', allocated_space_id = ${spaceId}, decided_by = ${actorId}, decided_at = now(),
            decision_note = ${opts.note ?? null}, updated_at = now()
          where id = ${r.id}`;
        await tx`insert into priority_scores (request_id, stage, score, factors, weights, rule_version) values (${r.id}, 'decided', ${breakdown.score}, ${sql.json(breakdown.factors as never)}, ${sql.json(w as never)}, ${version})`;
        await tx`update recommendations set chosen = (space_id = ${spaceId}) where request_id = ${r.id}`;
        await event(tx, r.id, actorId, opts.via === 'approve' ? 'approved' : 'alternative_accepted', {
          spaceId, reservationId: res!.id, overrideReason: opts.overrideReason ?? null, outranked: ahead.map((a) => a.id),
        });
        return { request: r, reservationId: String(res!.id), room: target!, overridden: ahead.length > 0 };
      });
    } catch (err) {
      if ((err as { code?: string }).code === '23P01') {
        await sql`insert into conflict_events (space_id, request_id, kind) values (${spaceId}, ${requestId}, 'room_taken')`;
        await checkConflictPattern(spaceId, target?.name ?? spaceId);
        throw conflict('room_taken', 'Another booking took this room at the same time. Choose another room.');
      }
      if (err instanceof HttpError && (err.code === 'room_taken' || err.code === 'priority_override_required' || err.code === 'room_clash'))
        await checkConflictPattern(spaceId, target?.name ?? spaceId);
      throw err;
    }
  }

  async function checkConflictPattern(spaceId: string, name: string) {
    const [{ n }] = (await sql`select count(*)::int as n from conflict_events where space_id = ${spaceId} and at > now() - make_interval(days => ${CONFLICT_PATTERN.days})`) as unknown as [{ n: number }];
    if (n < CONFLICT_PATTERN.count) return;
    await call('access', '/internal/alerts', {
      body: {
        kind: 'repeated_booking_conflicts', severity: n >= CONFLICT_PATTERN.count * 2 ? 'high' : 'medium', spaceId,
        title: `Repeated booking conflicts for ${name}`, detail: { conflicts: n, days: CONFLICT_PATTERN.days },
        dedupeKey: `booking_conflicts:${spaceId}:${Math.floor(Date.now() / (7 * 86400_000))}`,
      },
    }).catch((err) => app.log.warn({ err }, 'could not raise the booking conflict alert'));
  }

  const tellRequester = (r: Pick<RequestRow, 'id' | 'requesterId'>, outcome: 'approved' | 'rejected' | 'alternative', params: Record<string, string | number>) =>
    notify(call, {
      userIds: [r.requesterId], type: 'room_request_update', titleKey: `room_request_${outcome}.title`, bodyKey: `room_request_${outcome}.body`,
      params, link: `/requests/${r.id}`, dedupeKey: `request:${r.id}:${outcome}:${Date.now()}`,
    }).catch(() => {});

  /* Steps 6–8: the administrator approves, rejects or suggests an alternative; the requester is told. */
  app.post<{ Params: { id: string } }>('/requests/:id/review', { preHandler: ctx.requirePermission('rooms.review') }, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const body = ctx.parse(reviewInput, req.body);
    if (body.action === 'approve') {
      const out = await allocate(id, body.spaceId, me.userId, { overrideReason: body.overrideReason, note: body.note, via: 'approve' });
      await audit(req, 'room_request_approved', { id, spaceId: body.spaceId, override: out.overridden ? body.overrideReason : null });
      tellRequester(out.request, 'approved', { room: `${out.room.buildingCode} ${out.room.name}` });
      return { request: await loadRequest(id), reservationId: out.reservationId };
    }
    const updated = await sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const r = await loadRequest(id, tx, true);
      if (!OPEN_REQUEST_STATUSES.includes(r.status as never)) throw conflict('request_closed', 'This request has already been decided.');
      if (body.action === 'reject') {
        await tx`update room_requests set status = 'rejected', decided_by = ${me.userId}, decided_at = now(), decision_note = ${body.note}, updated_at = now() where id = ${id}`;
        await event(tx, id, me.userId, 'rejected', { note: body.note });
      } else {
        const roomList = await rooms();
        const target = roomList.find((x) => x.id === body.spaceId);
        const window = { startsAt: new Date(r.startsAt), endsAt: new Date(r.endsAt) };
        const busy = busyRooms(window, await sessions(), await bookings(tx, window.startsAt, window.endsAt), { ignoreSessionId: r.sessionId, ignoreRequestId: r.id });
        const problem = roomProblem(target, { students: r.students, requirements: r.requirements, roomType: r.roomType }, busy);
        if (problem) throw new HttpError(409, problem.code, 'This room cannot take the request.', problem.details);
        await tx`update room_requests set status = 'alternative_suggested', suggested_space_id = ${body.spaceId}, decision_note = ${body.note ?? null}, updated_at = now() where id = ${id}`;
        await event(tx, id, me.userId, 'alternative_suggested', { spaceId: body.spaceId, note: body.note ?? null });
      }
      return r;
    });
    await audit(req, body.action === 'reject' ? 'room_request_rejected' : 'room_request_alternative', { id });
    if (body.action === 'reject') tellRequester(updated, 'rejected', { note: body.note });
    else tellRequester(updated, 'alternative', {});
    return { request: await loadRequest(id) };
  });

  /* The requester accepts or declines the suggested alternative. Accepting books it through the same transactional path. */
  app.post<{ Params: { id: string } }>('/requests/:id/respond', { preHandler: ctx.requirePermission('rooms.request') }, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const { accept } = ctx.parse(alternativeResponseInput, req.body);
    const r = await loadRequest(id);
    if (r.requesterId !== me.userId) throw notFound('request');
    if (r.status !== 'alternative_suggested' || !r.suggestedSpaceId) throw conflict('request_closed', 'There is no suggestion to answer.');
    if (accept) {
      await allocate(id, r.suggestedSpaceId, me.userId, { via: 'accept_alternative' });
    } else {
      await sql.begin(async (tx) => {
        await tx`update room_requests set status = 'pending', suggested_space_id = null, updated_at = now() where id = ${id}`;
        await event(tx as unknown as Sql, id, me.userId, 'alternative_declined');
      });
    }
    await audit(req, accept ? 'room_alternative_accepted' : 'room_alternative_declined', { id });
    return { request: await loadRequest(id) };
  });

  app.post<{ Params: { id: string } }>('/requests/:id/cancel', { preHandler: ctx.requirePermission('rooms.request', 'rooms.review') }, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    await sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const r = await loadRequest(id, tx, true);
      if (r.requesterId !== me.userId && !can(me.role as Role, 'rooms.review')) throw notFound('request');
      if (['rejected', 'cancelled'].includes(r.status)) throw conflict('request_closed', 'This request is already closed.');
      await tx`update reservations set status = 'cancelled', cancelled_at = now() where request_id = ${id} and status = 'active'`;
      await tx`update room_requests set status = 'cancelled', updated_at = now() where id = ${id}`;
      await event(tx, id, me.userId, 'cancelled');
    });
    await audit(req, 'room_request_cancelled', { id });
    return { request: await loadRequest(id) };
  });

  /* =============== Priority rules =============== */
  app.get('/priority/rules', { preHandler: ctx.requirePermission('rooms.request', 'rooms.review', 'rooms.read_all') }, async () => {
    const w = await weights();
    return { ...w, ai: { enabled: aiEnabled() } };
  });
  app.put('/priority/rules', { preHandler: ctx.requirePermission('priority.configure') }, async (req) => {
    const me = ctx.user(req);
    const w = ctx.parse(priorityWeightsInput, req.body);
    const [row] = await sql`update priority_rules set weights = ${sql.json(w as never)}, version = version + 1, updated_by = ${me.userId}, updated_at = now() where id = 1 returning weights, version`;
    await audit(req, 'priority_rules_changed', { weights: w, version: row!.version });
    return { weights: row!.weights, version: row!.version };
  });

  /* =============== Own overview (instructor and TA dashboard) =============== */
  app.get('/me/overview', { preHandler: ctx.requirePermission('dashboard.own') }, async (req) => {
    const me = ctx.user(req);
    const [sessionList, roomList] = await Promise.all([sessions().catch(() => [] as WeeklySession[]), rooms().catch(() => [] as Room[])]);
    const byId = new Map(roomList.map((x) => [x.id, x]));
    const mine = sessionList.filter((s) => s.instructorId === me.userId);
    const upcoming = await sql`
      select r.id, r.space_id, lower(r.during) as starts_at, upper(r.during) as ends_at, r.affected_at, q.id as request_id, q.purpose
      from reservations r join room_requests q on q.id = r.request_id
      where q.requester_id = ${me.userId} and r.status = 'active' and upper(r.during) > now() order by lower(r.during) limit 20`;
    const [counts] = await sql`
      select count(*) filter (where status in ('pending','needs_attention','alternative_suggested'))::int as open,
             count(*) filter (where status = 'approved')::int as approved,
             count(*) filter (where status = 'rejected')::int as rejected,
             count(*)::int as total
      from room_requests where requester_id = ${me.userId}`;
    const room = (id: string) => {
      const x = byId.get(id);
      return x ? { id: x.id, name: x.name, nameAr: x.nameAr, buildingCode: x.buildingCode, capacity: x.capacity, kind: x.kind, status: x.status, equipment: x.equipment } : null;
    };
    return {
      sessions: mine.map((s) => ({ ...s, room: room(s.roomId) })),
      reservations: upcoming.map((u) => ({ ...u, room: room(String(u.spaceId)) })),
      counts,
    };
  });

  /* =============== Internal =============== */
  const svc = { preHandler: ctx.requireService };

  /* A room changed status: open requests that depended on it, and bookings in it, need attention. */
  app.post<{ Params: { id: string } }>('/internal/spaces/:id/status', svc, async (req) => {
    const spaceId = ctx.parse(z.uuid(), req.params.id);
    const { status } = ctx.parse(z.object({ status: z.enum(['available', 'unavailable', 'maintenance']), reason: z.string().nullable().optional() }), req.body);
    if (status === 'available') return { affected: 0 };
    const affected = await sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const open = (await tx`
        update room_requests set status = 'needs_attention', attention_reason = 'room_unavailable', updated_at = now()
        where status in ('pending','alternative_suggested') and ends_at > now()
          and (requested_space_id = ${spaceId} or suggested_space_id = ${spaceId} or current_space_id = ${spaceId})
        returning id, requester_id`) as unknown as { id: string; requesterId: string }[];
      for (const r of open) await event(tx, r.id, null, 'room_became_unavailable', { spaceId, status });
      const booked = (await tx`
        update reservations set affected_at = now() where space_id = ${spaceId} and status = 'active' and upper(during) > now() and affected_at is null
        returning request_id`) as unknown as { requestId: string }[];
      const bookedRequests = booked.length
        ? ((await tx`select id, requester_id from room_requests where id in ${sql(booked.map((b) => b.requestId))}`) as unknown as { id: string; requesterId: string }[])
        : [];
      for (const r of bookedRequests) await event(tx, r.id, null, 'booked_room_became_unavailable', { spaceId, status });
      return [...open, ...bookedRequests];
    });
    for (const r of affected)
      notify(call, {
        userIds: [r.requesterId], roles: ['administrator'], type: 'room_request_update', titleKey: 'room_request_attention.title', bodyKey: 'room_request_attention.body',
        params: {}, link: `/requests/${r.id}`, dedupeKey: `request:${r.id}:attention:${spaceId}:${status}`,
      }).catch(() => {});
    return { affected: affected.length };
  });

  /* Counts and bookings behind the dashboards and forecasts. */
  app.get('/internal/stats', svc, async (req) => {
    const q = ctx.parse(z.object({ from: z.iso.datetime({ offset: true }).optional(), to: z.iso.datetime({ offset: true }).optional(), requesterId: z.uuid().optional(), departmentId: z.uuid().optional() }), req.query);
    const where = sql`
      (${q.from ?? null}::timestamptz is null or submitted_at >= ${q.from ?? null})
      and (${q.to ?? null}::timestamptz is null or submitted_at < ${q.to ?? null})
      and (${q.requesterId ?? null}::uuid is null or requester_id = ${q.requesterId ?? null})
      and (${q.departmentId ?? null}::uuid is null or department_id = ${q.departmentId ?? null})`;
    const requests = await sql`
      select id, requester_id, requester_name, requester_role, department_id, kind, purpose, room_type, status, priority_score, emergency, students,
        requested_space_id, allocated_space_id, current_space_id, preferred_building_id, starts_at, ends_at, submitted_at, decided_at
      from room_requests where ${where} order by submitted_at desc limit 5000`;
    const urgent = await sql`select id from room_requests q where status in ('pending','needs_attention') and (emergency or priority_score >= 70) and ${where}`;
    const conflicts = await sql`select space_id, kind, count(*)::int as n from conflict_events where at > now() - interval '30 days' group by 1, 2`;
    return { requests, urgentIds: urgent.map((u) => u.id), conflicts };
  });
  app.get('/internal/reservations', svc, async (req) => {
    const q = ctx.parse(z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) }), req.query);
    return {
      items: await sql`
        select r.space_id, lower(r.during) as starts_at, upper(r.during) as ends_at, q.students, q.requester_id, q.purpose
        from reservations r join room_requests q on q.id = r.request_id
        where r.status = 'active' and upper(r.during) > ${q.from} and lower(r.during) < ${q.to}`,
    };
  });
  /* Room suggestions for the assistant, with the same rules as a real request. */
  app.post('/internal/recommend', svc, async (req) => {
    const b = ctx.parse(
      z.object({
        userId: z.uuid().nullable().optional(), students: z.number().int().min(1).max(5000), roomType: z.enum(['classroom', 'laboratory', 'any']).default('any'),
        requirements: z.array(z.string()).default([]), startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }), preferredBuildingId: z.uuid().nullable().optional(),
      }),
      req.body,
    );
    const window = { startsAt: new Date(b.startsAt), endsAt: new Date(b.endsAt) };
    const [roomList, sessionList, bookingList] = await Promise.all([rooms(), sessions(), bookings(sql, window.startsAt, window.endsAt)]);
    const busy = busyRooms(window, sessionList, bookingList);
    const allowed = b.userId ? await permittedLabs(b.userId, roomList.filter((x) => x.kind === 'laboratory').map((x) => x.id)).catch(() => new Set<string>()) : null;
    const result = recommendRooms(
      { students: b.students, roomType: b.roomType, requirements: b.requirements, preferredBuildingId: b.preferredBuildingId ?? null, currentRoom: null, departmentId: null },
      roomList, busy, (room) => room.kind !== 'laboratory' || !allowed || allowed.has(room.id),
    );
    const byId = new Map(roomList.map((x) => [x.id, x]));
    return { ...result, items: result.items.map((i) => ({ ...i, room: byId.get(i.spaceId) })) };
  });

  return ctx;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
