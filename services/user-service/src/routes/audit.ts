import { z } from 'zod';
import type { ServiceContext } from '@modaragna/service-kit';
import type { UserConfig } from '../config.js';

const query = z.object({
  user: z.string().trim().max(120).optional(),
  action: z.string().trim().max(60).optional(),
  result: z.enum(['success', 'failure', 'denied']).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(10).max(200).default(50),
});

/** FR 11.3 — IT administrators search audit records by user, date and action. */
export function auditRoutes(ctx: ServiceContext<UserConfig>) {
  const { app, sql } = ctx;
  app.get('/audit', { preHandler: ctx.requirePermission('audit.read') }, async (req) => {
    const q = ctx.parse(query, req.query);
    const user = q.user ? `%${q.user.toLowerCase()}%` : null;
    const where = sql`
      where (${user}::text is null or lower(a.user_email) like ${user})
        and (${q.action ?? null}::text is null or a.action = ${q.action ?? null})
        and (${q.result ?? null}::text is null or a.result = ${q.result ?? null})
        and (${q.from ?? null}::date is null or a.occurred_at >= ${q.from ?? null}::date)
        and (${q.to ?? null}::date is null or a.occurred_at < ${q.to ?? null}::date + 1)`;
    const items = await sql`
      select a.id, a.occurred_at, a.user_id, a.user_email, u.full_name, a.action, a.result, a.detail, host(a.ip) as ip
      from audit_events a left join users u on u.id = a.user_id
      ${where}
      order by a.occurred_at desc
      limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`;
    const [{ total }] = (await sql`select count(*)::int as total from audit_events a ${where}`) as unknown as [{ total: number }];
    const actions = await sql`select distinct action from audit_events order by action`;
    return { items, total, page: q.page, pageSize: q.pageSize, actions: actions.map((a) => a.action) };
  });

  app.get('/audit/summary', { preHandler: ctx.requirePermission('audit.read') }, async () => {
    const [s] = await sql`
      select
        count(*) filter (where action = 'access_denied' and occurred_at > now() - interval '24 hours')::int as denied_24h,
        count(*) filter (where action in ('sign_in','account_locked') and result = 'failure' and occurred_at > now() - interval '24 hours')::int as failed_sign_ins_24h,
        count(*) filter (where action = 'sign_in' and result = 'success' and occurred_at > now() - interval '24 hours')::int as sign_ins_24h,
        min(occurred_at) as oldest
      from audit_events`;
    const recentDenied = await sql`
      select a.occurred_at, a.user_email, a.detail from audit_events a
      where a.action = 'access_denied' order by a.occurred_at desc limit 5`;
    return { ...s, recentDenied };
  });
}
