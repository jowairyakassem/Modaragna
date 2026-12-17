/**
 * Access Service: laboratory access policies, grants and requests, the access decision engine,
 * the append-only access log, and the IT alert inbox.
 *
 * No door hardware is integrated yet. Attempts from the web app are recorded as `simulated`;
 * `/internal/hardware-events` is the entry point a door controller would use (`verified_hardware`).
 * A denied decision always tells the door to stay locked.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  accessAttemptInput,
  accessRequestInput,
  ALERT_KINDS,
  ALERT_STATUSES,
  alertUpdateInput,
  campusClock,
  can,
  decideAccess,
  grantInput,
  hasCapability,
  labPolicyInput,
  minutesOf,
  REPEATED_ATTEMPTS,
  SEVERITIES,
  type AccessPolicy,
  type AlertKind,
  type Role,
  type Severity,
} from '@modaragna/contracts';
import { badRequest, conflict, createService, every, HttpError, loadConfig, notFound, notify, start, type Sql } from '@modaragna/service-kit';
import type { FastifyRequest } from 'fastify';
import { unusualUsage } from './anomaly.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const TZ = () => process.env.CAMPUS_TZ ?? 'Africa/Cairo';

type Space = { id: string; name: string; nameAr: string | null; kind: string; status: 'available' | 'unavailable' | 'maintenance'; buildingId: string; buildingName: string; buildingCode: string; effectiveDepartmentId: string | null; capacity: number };
type Profile = { user: { id: string; fullName: string; role: Role; departmentId: string | null; active: boolean }; capabilities: { capability: string; expiresAt: string | null }[] };
type PolicyRow = { spaceId: string; restricted: boolean; allowedRoles: Role[]; departmentIds: string[]; days: string[]; openMin: number; closeMin: number; notes: string | null };

const toPolicy = (p: PolicyRow | undefined): AccessPolicy | null =>
  p ? { restricted: p.restricted, allowedRoles: p.allowedRoles, departmentIds: p.departmentIds, days: p.days as AccessPolicy['days'], openMin: p.openMin, closeMin: p.closeMin } : null;

export async function buildApp(opts: { jobs?: boolean } = {}) {
  const config = loadConfig(4015);
  const ctx = await createService({ name: 'access', schema: 'access', config, migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations') });
  const { app, sql, call } = ctx;
  const audit = (req: FastifyRequest, action: string, detail: Record<string, unknown>, result: 'success' | 'denied' = 'success') =>
    call('user', '/internal/audit', { body: { userId: ctx.user(req).userId, action, result, detail, ip: req.ip } }).catch(() => {});

  const space = async (id: string): Promise<Space> => {
    try {
      return (await call<{ space: Space }>('campus', `/internal/spaces/${id}`)).space;
    } catch (e) {
      if ((e as HttpError).status === 404) throw badRequest('unknown_space', 'Choose an existing laboratory.');
      throw e;
    }
  };
  const labs = async () => (await call<{ items: Space[] }>('campus', '/internal/spaces')).items.filter((s) => s.kind === 'laboratory');
  const profile = (id: string) => call<Profile>('user', `/internal/users/${id}/profile`);
  const activeGrant = async (userId: string, spaceId: string, at = new Date(), tx: Sql = sql) => {
    const [g] = await tx`
      select id from access_grants where user_id = ${userId} and space_id = ${spaceId} and revoked_at is null
        and starts_at <= ${at} and (ends_at is null or ends_at > ${at}) order by kind = 'permanent' desc limit 1`;
    return g ? String(g.id) : null;
  };

  /* ---------------- alerts ---------------- */
  async function raiseAlert(a: {
    kind: AlertKind; severity: Severity; title: string; userId?: string | null; userName?: string | null; role?: string | null; departmentId?: string | null;
    spaceId?: string | null; spaceName?: string | null; buildingName?: string | null; attemptId?: number | null; decision?: string | null; reason?: string | null;
    source?: string | null; detail?: Record<string, unknown>; dedupeKey?: string | null;
  }) {
    const [row] = await sql`
      insert into it_alerts (kind, severity, title, user_id, user_name, role, department_id, space_id, space_name, building_name, attempt_id, decision, reason, source, detail, dedupe_key)
      values (${a.kind}, ${a.severity}, ${a.title}, ${a.userId ?? null}, ${a.userName ?? null}, ${a.role ?? null}, ${a.departmentId ?? null}, ${a.spaceId ?? null},
        ${a.spaceName ?? null}, ${a.buildingName ?? null}, ${a.attemptId ?? null}, ${a.decision ?? null}, ${a.reason ?? null}, ${a.source ?? null},
        ${sql.json((a.detail ?? {}) as never)}, ${a.dedupeKey ?? null})
      on conflict (dedupe_key) do update set occurrences = it_alerts.occurrences + 1, last_seen_at = now()
      returning id, (xmax = 0) as inserted`;
    if (row?.inserted && SEVERITIES.indexOf(a.severity) >= SEVERITIES.indexOf('medium'))
      notify(call, {
        roles: ['it_administrator', ...(a.severity === 'critical' ? ['administrator'] : [])],
        type: 'access_alert',
        titleKey: `access_alert.title`,
        bodyKey: 'access_alert.body',
        params: { title: a.title, severity: a.severity, place: a.spaceName ?? '' },
        link: `/alerts/${row.id}`,
        dedupeKey: `alert:${row.id}`,
      }).catch(() => {});
    return row ? String(row.id) : null;
  }

  /* ---------------- the decision path ---------------- */
  async function attempt(userId: string, spaceId: string, source: 'simulated' | 'verified_hardware', physicalResult: 'opened' | 'stayed_locked' | null, at = new Date()) {
    // 1. Identity and 2. role and department, read fresh. 3. permissions. 4. schedule.
    const [p, lab] = await Promise.all([profile(userId), space(spaceId)]);
    const [policyRow] = (await sql`select * from lab_policies where space_id = ${spaceId}`) as unknown as PolicyRow[];
    const grantId = await activeGrant(userId, spaceId, at);
    const clock = campusClock(at, TZ());
    const d = decideAccess({
      user: { id: userId, role: p.user.role, departmentId: p.user.departmentId, active: p.user.active },
      lab: { id: lab.id, kind: lab.kind, status: lab.status, departmentId: lab.effectiveDepartmentId },
      policy: toPolicy(policyRow),
      hasActiveGrant: !!grantId,
      weekday: clock.weekday,
      minute: clock.minute,
    });
    // 5. Record the attempt.
    const [row] = await sql`
      insert into access_attempts (at, user_id, user_name, role, department_id, space_id, space_name, building_id, building_name, lab_department_id,
        decision, reason, source, door_action, physical_result, grant_id)
      values (${at}, ${userId}, ${p.user.fullName}, ${p.user.role}, ${p.user.departmentId}, ${spaceId}, ${lab.name}, ${lab.buildingId}, ${lab.buildingName},
        ${lab.effectiveDepartmentId}, ${d.decision}, ${d.reason}, ${source}, ${d.doorAction}, ${physicalResult}, ${d.reason === 'granted_grant' ? grantId : null})
      returning id`;
    const attemptId = Number(row!.id);
    const who = { userId, userName: p.user.fullName, role: p.user.role, departmentId: p.user.departmentId, spaceId, spaceName: lab.name, buildingName: lab.buildingName, attemptId, source };
    const alerts: string[] = [];
    // 6. Alerts for refusals, repeated refusals and anything unexpected.
    if (d.alert) {
      const id = await raiseAlert({ ...who, kind: d.alert.kind, severity: d.alert.severity, decision: d.decision, reason: d.reason, title: `${d.reason.replace('denied_', '').replaceAll('_', ' ')}: ${p.user.fullName} at ${lab.name}` });
      if (id) alerts.push(id);
    }
    if (d.decision === 'denied') {
      const [{ n }] = (await sql`
        select count(*)::int as n from access_attempts
        where user_id = ${userId} and decision = 'denied' and at > ${at} - make_interval(mins => ${REPEATED_ATTEMPTS.minutes}) and at <= ${at}`) as unknown as [{ n: number }];
      if (n >= REPEATED_ATTEMPTS.count) {
        const bucket = Math.floor(at.getTime() / (REPEATED_ATTEMPTS.minutes * 60_000));
        const id = await raiseAlert({ ...who, kind: 'repeated_attempts', severity: 'critical', decision: 'denied', reason: d.reason, title: `Repeated refused attempts by ${p.user.fullName}`, detail: { attempts: n, minutes: REPEATED_ATTEMPTS.minutes }, dedupeKey: `repeated:${userId}:${bucket}` });
        if (id) alerts.push(id);
      }
    }
    // Hardware said the door opened although access was refused: the most serious event there is.
    if (source === 'verified_hardware' && d.decision === 'denied' && physicalResult === 'opened') {
      const id = await raiseAlert({ ...who, kind: 'forced_entry', severity: 'critical', decision: 'denied', reason: d.reason, title: `Door opened after a refusal: ${lab.name}` });
      if (id) alerts.push(id);
    }
    return { attemptId, ...d, source, alerts, lab: { id: lab.id, name: lab.name, buildingName: lab.buildingName }, at };
  }

  /** Whether a person could use a lab at its open hours (policy or grant), ignoring the current time. */
  async function eligibility(p: Profile, lab: Space, policy: PolicyRow | undefined, grantIds: Set<string>) {
    if (grantIds.has(lab.id)) return { eligible: true, reason: 'granted_grant' as const };
    const anyTime = toPolicy(policy);
    const pol = anyTime ? { ...anyTime, days: anyTime.days.length ? anyTime.days : (['sat'] as AccessPolicy['days']) } : null;
    const d = decideAccess({
      user: { id: p.user.id, role: p.user.role, departmentId: p.user.departmentId, active: p.user.active },
      lab: { id: lab.id, kind: lab.kind, status: 'available', departmentId: lab.effectiveDepartmentId },
      policy: pol,
      hasActiveGrant: false,
      weekday: pol?.days[0] ?? 'sat',
      minute: pol?.openMin ?? 0,
    });
    return { eligible: d.decision === 'granted', reason: d.reason };
  }

  /* =============== Policies =============== */
  const policyRead = { preHandler: ctx.requirePermission('access.policies.manage', 'access.logs.read') };
  app.get('/policies', policyRead, async () => {
    const [list, policies] = await Promise.all([labs(), sql`select * from lab_policies`]);
    const byId = new Map(policies.map((p) => [String(p.spaceId), p]));
    return { items: list.map((l) => ({ lab: l, policy: byId.get(l.id) ?? null })) };
  });
  app.put<{ Params: { spaceId: string } }>('/policies/:spaceId', { preHandler: ctx.requirePermission('access.policies.manage') }, async (req) => {
    const me = ctx.user(req);
    const spaceId = ctx.parse(z.uuid(), req.params.spaceId);
    const p = ctx.parse(labPolicyInput, { ...(req.body as object), spaceId });
    const lab = await space(spaceId);
    if (lab.kind !== 'laboratory') throw badRequest('not_laboratory', 'Access policies apply to laboratories only.');
    const [row] = await sql`
      insert into lab_policies (space_id, restricted, allowed_roles, department_ids, days, open_min, close_min, notes, updated_by)
      values (${spaceId}, ${p.restricted}, ${p.allowedRoles}, ${p.departmentIds}, ${p.days}, ${minutesOf(p.openTime)}, ${minutesOf(p.closeTime)}, ${p.notes ?? null}, ${me.userId})
      on conflict (space_id) do update set restricted = excluded.restricted, allowed_roles = excluded.allowed_roles, department_ids = excluded.department_ids,
        days = excluded.days, open_min = excluded.open_min, close_min = excluded.close_min, notes = excluded.notes, updated_by = excluded.updated_by, updated_at = now()
      returning *`;
    await audit(req, 'lab_policy_set', { spaceId, restricted: p.restricted, roles: p.allowedRoles, departments: p.departmentIds, days: p.days, open: p.openTime, close: p.closeTime });
    return { policy: row };
  });

  /* =============== Grants =============== */
  app.get('/grants', { preHandler: ctx.requirePermission('access.grants.manage', 'access.logs.read') }, async (req) => {
    const q = ctx.parse(z.object({ userId: z.uuid().optional(), spaceId: z.uuid().optional(), state: z.enum(['active', 'all']).default('active') }), req.query);
    return {
      items: await sql`
        select * from access_grants
        where (${q.userId ?? null}::uuid is null or user_id = ${q.userId ?? null})
          and (${q.spaceId ?? null}::uuid is null or space_id = ${q.spaceId ?? null})
          and (${q.state} = 'all' or (revoked_at is null and (ends_at is null or ends_at > now())))
        order by created_at desc limit 500`,
    };
  });
  async function createGrant(g: z.infer<typeof grantInput>, grantedBy: string, requestId: string | null, tx: Sql = sql) {
    const startsAt = g.startsAt ? new Date(g.startsAt) : new Date();
    if (g.endsAt && new Date(g.endsAt).getTime() <= Date.now()) throw badRequest('end_in_past', 'Choose an end time in the future.');
    const [row] = await tx`
      insert into access_grants (user_id, space_id, kind, starts_at, ends_at, reason, granted_by, request_id)
      values (${g.userId}, ${g.spaceId}, ${g.kind}, ${startsAt}, ${g.kind === 'permanent' ? (g.endsAt ?? null) : g.endsAt!}, ${g.reason}, ${grantedBy}, ${requestId}) returning *`;
    return row!;
  }
  app.post('/grants', { preHandler: ctx.requirePermission('access.grants.manage') }, async (req, reply) => {
    const me = ctx.user(req);
    const g = ctx.parse(grantInput, req.body);
    const [p, lab] = await Promise.all([profile(g.userId).catch(() => null), space(g.spaceId)]);
    if (!p || !p.user.active) throw badRequest('unknown_user', 'Choose an active person.');
    if (lab.kind !== 'laboratory') throw badRequest('not_laboratory', 'Access grants apply to laboratories only.');
    const row = await createGrant(g, me.userId, null);
    await audit(req, 'lab_access_granted', { grantId: row.id, userId: g.userId, spaceId: g.spaceId, kind: g.kind, endsAt: g.endsAt ?? null });
    notify(call, { userIds: [g.userId], type: 'access_grant', titleKey: 'access_grant.title', bodyKey: 'access_grant.body', params: { lab: lab.name }, link: '/access', dedupeKey: `grant:${row.id}` }).catch(() => {});
    return reply.status(201).send({ grant: row });
  });
  app.delete<{ Params: { id: string } }>('/grants/:id', { preHandler: ctx.requirePermission('access.grants.manage') }, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const [row] = await sql`update access_grants set revoked_at = now(), revoked_by = ${me.userId} where id = ${id} and revoked_at is null returning *`;
    if (!row) throw notFound('grant');
    await audit(req, 'lab_access_revoked', { grantId: id, userId: row.userId });
    return { grant: row };
  });

  /* =============== Access requests (a person asks for a lab) =============== */
  app.post('/access-requests', { preHandler: ctx.requirePermission('access.request') }, async (req, reply) => {
    const me = ctx.user(req);
    const b = ctx.parse(accessRequestInput, req.body);
    if (new Date(b.endsAt).getTime() <= Date.now()) throw badRequest('end_in_past', 'Choose an end time in the future.');
    const [p, lab] = await Promise.all([profile(me.userId), space(b.spaceId)]);
    if (lab.kind !== 'laboratory') throw badRequest('not_laboratory', 'Choose a laboratory.');
    // A TA cannot even ask for laboratory access unless an administrator allowed it.
    if (p.user.role === 'teaching_assistant' && !hasCapability(p.capabilities, 'labs.request')) {
      await audit(req, 'lab_access_request_refused', { spaceId: b.spaceId, reason: 'capability_required' }, 'denied');
      throw new HttpError(403, 'capability_required', 'An administrator must allow you to request laboratory access first.', { capability: 'labs.request' });
    }
    const [policy] = (await sql`select * from lab_policies where space_id = ${b.spaceId}`) as unknown as PolicyRow[];
    const grants = await sql`select space_id from access_grants where user_id = ${me.userId} and revoked_at is null and (ends_at is null or ends_at > now())`;
    const el = await eligibility(p, lab, policy, new Set(grants.map((g) => String(g.spaceId))));
    if (el.eligible) throw conflict('already_permitted', 'You can already use this laboratory.');
    const outside = !p.user.departmentId || (lab.effectiveDepartmentId !== p.user.departmentId && !(policy?.departmentIds ?? []).includes(p.user.departmentId));
    const [row] = await sql`
      insert into access_requests (user_id, user_name, role, department_id, space_id, lab_department_id, outside_department, starts_at, ends_at, reason)
      values (${me.userId}, ${p.user.fullName}, ${p.user.role}, ${p.user.departmentId}, ${b.spaceId}, ${lab.effectiveDepartmentId}, ${outside}, ${b.startsAt}, ${b.endsAt}, ${b.reason})
      returning *`;
    await audit(req, 'lab_access_requested', { id: row!.id, spaceId: b.spaceId, outsideDepartment: outside, policyReason: el.reason });
    notify(call, { roles: ['administrator'], type: 'room_request_review', titleKey: 'access_request_new.title', bodyKey: 'access_request_new.body', params: { requester: p.user.fullName, lab: lab.name }, link: '/access/requests', dedupeKey: `access_request:${row!.id}` }).catch(() => {});
    return reply.status(201).send({ request: row, policyReason: el.reason });
  });
  app.get('/access-requests', { preHandler: ctx.requirePermission('access.request', 'access.grants.manage', 'access.logs.read') }, async (req) => {
    const me = ctx.user(req);
    const q = ctx.parse(z.object({ status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).default('all') }), req.query);
    const all = can(me.role as Role, 'access.grants.manage') || can(me.role as Role, 'access.logs.read');
    return {
      items: await sql`
        select * from access_requests where (${all} or user_id = ${me.userId}) and (${q.status} = 'all' or status = ${q.status})
        order by (status = 'pending') desc, created_at desc limit 300`,
    };
  });
  app.post<{ Params: { id: string } }>('/access-requests/:id/review', { preHandler: ctx.requirePermission('access.grants.manage') }, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const b = ctx.parse(z.object({ approve: z.boolean(), note: z.string().trim().max(1000).optional().nullable() }), req.body);
    if (!b.approve && !b.note) throw badRequest('reason_required', 'Give a reason when refusing a request.');
    const out = await sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const [r] = await tx`select * from access_requests where id = ${id} for update`;
      if (!r) throw notFound('request');
      if (r.status !== 'pending') throw conflict('request_closed', 'This request has already been decided.');
      let grantId: string | null = null;
      if (b.approve) {
        const g = await createGrant(
          { userId: String(r.userId), spaceId: String(r.spaceId), kind: 'temporary', startsAt: new Date(r.startsAt as string).toISOString(), endsAt: new Date(r.endsAt as string).toISOString(), reason: `Approved request: ${String(r.reason).slice(0, 400)}` },
          me.userId, id, tx,
        );
        grantId = String(g.id);
      }
      const [row] = await tx`
        update access_requests set status = ${b.approve ? 'approved' : 'rejected'}, decided_by = ${me.userId}, decided_at = now(), decision_note = ${b.note ?? null}, grant_id = ${grantId}
        where id = ${id} returning *`;
      return row!;
    });
    await audit(req, b.approve ? 'lab_access_request_approved' : 'lab_access_request_rejected', { id, grantId: out.grantId ?? null });
    notify(call, { userIds: [String(out.userId)], type: 'access_grant', titleKey: b.approve ? 'access_request_approved.title' : 'access_request_rejected.title', bodyKey: b.approve ? 'access_request_approved.body' : 'access_request_rejected.body', params: { note: b.note ?? '' }, link: '/access', dedupeKey: `access_request:${id}:${b.approve}` }).catch(() => {});
    return { request: out };
  });

  /* =============== Attempts =============== */
  app.post('/attempts', { preHandler: ctx.requirePermission('access.attempt') }, async (req) => {
    const me = ctx.user(req);
    const { spaceId } = ctx.parse(accessAttemptInput, req.body);
    const out = await attempt(me.userId, spaceId, 'simulated', null);
    if (out.decision === 'denied') await audit(req, 'lab_access_denied', { spaceId, reason: out.reason, attemptId: out.attemptId }, 'denied');
    return out;
  });
  app.get('/attempts', { preHandler: ctx.requirePermission('access.logs.read') }, async (req) => {
    const q = ctx.parse(
      z.object({ spaceId: z.uuid().optional(), userId: z.uuid().optional(), decision: z.enum(['granted', 'denied']).optional(), source: z.enum(['simulated', 'verified_hardware']).optional(), limit: z.coerce.number().int().min(1).max(500).default(100) }),
      req.query,
    );
    return {
      items: await sql`
        select * from access_attempts
        where (${q.spaceId ?? null}::uuid is null or space_id = ${q.spaceId ?? null}) and (${q.userId ?? null}::uuid is null or user_id = ${q.userId ?? null})
          and (${q.decision ?? null}::text is null or decision = ${q.decision ?? null}) and (${q.source ?? null}::text is null or source = ${q.source ?? null})
        order by at desc limit ${q.limit}`,
    };
  });

  /* The labs a person may use, and why, for their own screen. */
  app.get('/me/labs', { preHandler: ctx.requirePermission('access.attempt') }, async (req) => {
    const me = ctx.user(req);
    const [p, list, policies, grants, requests] = await Promise.all([
      profile(me.userId),
      labs(),
      sql`select * from lab_policies`,
      sql`select * from access_grants where user_id = ${me.userId} and revoked_at is null and (ends_at is null or ends_at > now()) order by created_at desc`,
      sql`select * from access_requests where user_id = ${me.userId} order by created_at desc limit 50`,
    ]);
    const byId = new Map((policies as unknown as PolicyRow[]).map((x) => [x.spaceId, x]));
    const grantIds = new Set(grants.filter((g) => new Date(g.startsAt as string) <= new Date()).map((g) => String(g.spaceId)));
    const items = [];
    for (const lab of list) {
      const el = await eligibility(p, lab, byId.get(lab.id), grantIds);
      const pol = byId.get(lab.id);
      items.push({ lab, eligible: el.eligible, reason: el.reason, policy: pol ? { restricted: pol.restricted, days: pol.days, openMin: pol.openMin, closeMin: pol.closeMin } : null });
    }
    return { items, grants, requests, capabilities: p.capabilities, simulated: true };
  });

  /* =============== Alerts =============== */
  app.get('/alerts', { preHandler: ctx.requirePermission('alerts.read') }, async (req) => {
    const q = ctx.parse(
      z.object({ status: z.enum([...ALERT_STATUSES, 'open', 'all']).default('open'), severity: z.enum(SEVERITIES).optional(), kind: z.enum(ALERT_KINDS).optional(), spaceId: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(500).default(200) }),
      req.query,
    );
    const statusFilter = q.status === 'all' ? sql`true` : q.status === 'open' ? sql`status in ('new','acknowledged','investigating')` : sql`status = ${q.status}`;
    const items = await sql`
      select * from it_alerts where ${statusFilter}
        and (${q.severity ?? null}::text is null or severity = ${q.severity ?? null}) and (${q.kind ?? null}::text is null or kind = ${q.kind ?? null})
        and (${q.spaceId ?? null}::uuid is null or space_id = ${q.spaceId ?? null})
      order by case severity when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end, last_seen_at desc limit ${q.limit}`;
    const [counts] = await sql`
      select count(*) filter (where status = 'new')::int as new, count(*) filter (where status in ('acknowledged','investigating'))::int as in_progress,
        count(*) filter (where status in ('new','acknowledged','investigating') and severity in ('high','critical'))::int as urgent
      from it_alerts`;
    return { items, counts };
  });
  app.get<{ Params: { id: string } }>('/alerts/:id', { preHandler: ctx.requirePermission('alerts.read') }, async (req) => {
    const id = ctx.parse(z.uuid(), req.params.id);
    const [a] = await sql`select * from it_alerts where id = ${id}`;
    if (!a) throw notFound('alert');
    const [notes, related] = await Promise.all([
      sql`select * from alert_notes where alert_id = ${id} order by created_at`,
      a.userId
        ? sql`select * from access_attempts where user_id = ${a.userId as string} and at > ${a.createdAt as string}::timestamptz - interval '24 hours' order by at desc limit 50`
        : a.spaceId
          ? sql`select * from access_attempts where space_id = ${a.spaceId as string} and at > ${a.createdAt as string}::timestamptz - interval '24 hours' order by at desc limit 50`
          : Promise.resolve([]),
    ]);
    return { alert: a, notes, related };
  });
  /* Investigate, acknowledge, resolve and document. Closing an alert needs a written note. */
  app.patch<{ Params: { id: string } }>('/alerts/:id', { preHandler: ctx.requirePermission('alerts.manage') }, async (req) => {
    const me = ctx.user(req);
    const id = ctx.parse(z.uuid(), req.params.id);
    const b = ctx.parse(alertUpdateInput, req.body);
    if ((b.status === 'resolved' || b.status === 'dismissed') && !b.note) throw badRequest('note_required', 'Document what you found before closing the alert.');
    const row = await sql.begin(async (txRaw) => {
      const tx = txRaw as unknown as Sql;
      const [before] = await tx`select status from it_alerts where id = ${id} for update`;
      if (!before) throw notFound('alert');
      if (['resolved', 'dismissed'].includes(String(before.status)) && b.status && b.status !== before.status && !['new', 'investigating'].includes(b.status))
        throw conflict('alert_closed', 'This alert is already closed.');
      const closing = b.status === 'resolved' || b.status === 'dismissed';
      const reopening = !!b.status && !closing && ['resolved', 'dismissed'].includes(String(before.status));
      const [r] = await tx`
        update it_alerts set
          status = coalesce(${b.status ?? null}, status),
          assigned_to = ${b.assignedTo === undefined ? tx`assigned_to` : b.assignedTo},
          acknowledged_at = case when ${b.status ?? null}::text in ('acknowledged','investigating') and acknowledged_at is null then now() else acknowledged_at end,
          acknowledged_by = case when ${b.status ?? null}::text in ('acknowledged','investigating') and acknowledged_by is null then ${me.userId}::uuid else acknowledged_by end,
          resolved_at = ${closing ? tx`now()` : reopening ? null : tx`resolved_at`},
          resolved_by = ${closing ? me.userId : reopening ? null : tx`resolved_by`}
        where id = ${id} returning *`;
      if (b.note || b.status) await tx`insert into alert_notes (alert_id, author_id, author_name, body, status_change) values (${id}, ${me.userId}, ${me.name}, ${b.note ?? ''}, ${b.status ?? null})`;
      return r!;
    });
    await audit(req, 'alert_updated', { id, status: b.status ?? null });
    return { alert: row };
  });

  /* =============== Internal =============== */
  const svc = { preHandler: ctx.requireService };
  app.post('/internal/alerts', svc, async (req) => {
    const b = ctx.parse(
      z.object({ kind: z.enum(ALERT_KINDS), severity: z.enum(SEVERITIES), title: z.string().max(200), spaceId: z.uuid().nullable().optional(), userId: z.uuid().nullable().optional(), detail: z.record(z.string(), z.unknown()).optional(), dedupeKey: z.string().max(200).optional() }),
      req.body,
    );
    const lab = b.spaceId ? await space(b.spaceId).catch(() => null) : null;
    const id = await raiseAlert({ ...b, spaceName: lab?.name ?? null, buildingName: lab?.buildingName ?? null, source: 'system' });
    return { id };
  });
  /* A door controller reports an attempt. Its answer is the door action; the event is stored as verified. */
  app.post('/internal/hardware-events', svc, async (req) => {
    const b = ctx.parse(z.object({ userId: z.uuid(), spaceId: z.uuid(), at: z.iso.datetime({ offset: true }).optional(), physicalResult: z.enum(['opened', 'stayed_locked']).nullable().optional() }), req.body);
    return attempt(b.userId, b.spaceId, 'verified_hardware', b.physicalResult ?? null, b.at ? new Date(b.at) : new Date());
  });
  app.post('/internal/check-eligibility', svc, async (req) => {
    const b = ctx.parse(z.object({ userId: z.uuid(), spaceIds: z.array(z.uuid()).max(2000) }), req.body);
    if (!b.spaceIds.length) return { permitted: [] };
    const [p, list, policies, grants] = await Promise.all([
      profile(b.userId),
      labs(),
      sql`select * from lab_policies where space_id in ${sql(b.spaceIds)}`,
      sql`select space_id from access_grants where user_id = ${b.userId} and revoked_at is null and (ends_at is null or ends_at > now())`,
    ]);
    const byId = new Map((policies as unknown as PolicyRow[]).map((x) => [x.spaceId, x]));
    const grantIds = new Set(grants.map((g) => String(g.spaceId)));
    const permitted: string[] = [];
    for (const lab of list.filter((l) => b.spaceIds.includes(l.id))) if ((await eligibility(p, lab, byId.get(lab.id), grantIds)).eligible) permitted.push(lab.id);
    return { permitted };
  });
  app.get('/internal/stats', svc, async (req) => {
    const q = ctx.parse(z.object({ from: z.iso.datetime({ offset: true }).optional(), to: z.iso.datetime({ offset: true }).optional() }), req.query);
    const from = q.from ?? new Date(Date.now() - 30 * 86400_000).toISOString();
    const to = q.to ?? new Date().toISOString();
    const [attempts, alerts, byLab, byUser] = await Promise.all([
      sql`select decision, source, reason, count(*)::int as n from access_attempts where at >= ${from} and at < ${to} group by 1, 2, 3`,
      sql`select kind, severity, status, count(*)::int as n from it_alerts where created_at >= ${from} and created_at < ${to} or status in ('new','acknowledged','investigating') group by 1, 2, 3`,
      sql`select space_id, max(space_name) as space_name, max(building_name) as building_name, count(*) filter (where decision = 'denied')::int as denied, count(*) filter (where decision = 'granted')::int as granted
          from access_attempts where at >= ${from} and at < ${to} group by 1 order by denied desc limit 50`,
      sql`select user_id, max(user_name) as user_name, max(role) as role, max(department_id::text) as department_id, count(*)::int as attempts, count(*) filter (where decision = 'denied')::int as denied
          from access_attempts where at >= ${from} and at < ${to} group by 1 order by attempts desc limit 100`,
    ]);
    return { attempts, alerts, byLab, byUser };
  });

  /* =============== Smart alerts: unusual laboratory usage and repeated violations =============== */
  async function detectAnomalies(now = new Date()) {
    const hourStart = new Date(Math.floor(now.getTime() / 3600_000) * 3600_000);
    const history = (await sql`
      select space_id, max(space_name) as space_name, date_trunc('hour', at) as hour, count(*)::int as n
      from access_attempts where decision = 'granted' and at > ${hourStart}::timestamptz - interval '28 days'
      group by 1, 3`) as unknown as { spaceId: string; spaceName: string; hour: Date; n: number }[];
    for (const hit of unusualUsage(history, hourStart, TZ()))
      await raiseAlert({ kind: 'unusual_lab_usage', severity: 'medium', spaceId: hit.spaceId, spaceName: hit.spaceName, title: `Unusual use of ${hit.spaceName}`, detail: hit, dedupeKey: `unusual:${hit.spaceId}:${hourStart.toISOString()}` });
    const violations = await sql`
      select space_id, max(space_name) as space_name, max(building_name) as building_name, count(*)::int as n from access_attempts
      where decision = 'denied' and at > ${now}::timestamptz - interval '24 hours' group by 1 having count(*) >= 10`;
    for (const v of violations)
      await raiseAlert({ kind: 'repeated_attempts', severity: 'high', spaceId: String(v.spaceId), spaceName: String(v.spaceName), buildingName: String(v.buildingName), title: `Many refused attempts at ${v.spaceName}`, detail: { refused: v.n, hours: 24 }, dedupeKey: `lab_violations:${v.spaceId}:${now.toISOString().slice(0, 10)}` });
  }
  app.post('/internal/detect', svc, async () => {
    await detectAnomalies();
    return { ok: true };
  });
  if (opts.jobs !== false) every(sql, 'access.anomalies', 15 * 60, () => detectAnomalies(), app.log, false);

  return ctx;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
