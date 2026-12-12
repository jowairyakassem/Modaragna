import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { NOTIFICATION_RETENTION_DAYS, NOTIFICATION_TYPES, NOTIFICATION_TYPES_BY_ROLE, ROLES, type Role } from '@modaragna/contracts';
import { createMailer, createService, emailLayout, escapeHtml, every, loadConfig, notFound, start } from '@modaragna/service-kit';
import { render } from './messages.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const notifyBody = z.object({
  userIds: z.array(z.uuid()).max(5000).optional(),
  roles: z.array(z.enum(ROLES)).optional(),
  type: z.enum(NOTIFICATION_TYPES),
  titleKey: z.string().max(80),
  bodyKey: z.string().max(80),
  params: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  link: z.string().max(300).optional(),
  dedupeKey: z.string().max(200).optional(),
});

type Recipient = { id: string; email: string; locale: string; role: Role };

export async function buildApp(opts: { jobs?: boolean } = {}) {
  const config = loadConfig(4010);
  const ctx = await createService({
    name: 'notification',
    schema: 'notification',
    config,
    migrationsDir: process.env.MIGRATIONS_DIR ?? path.resolve(here, '../migrations'),
  });
  const { app, sql, call } = ctx;
  const mailer = createMailer();

  /* INotification.notify — FR 12.1, 12.3, 12.4 */
  app.post('/internal/notify', { preHandler: ctx.requireService }, async (req) => {
    const n = ctx.parse(notifyBody, req.body);
    const { items } = await call<{ items: Recipient[] }>('user', '/internal/users/lookup', { body: { ids: n.userIds, roles: n.roles } });
    if (!items.length) return { delivered: 0 };
    const prefs = await sql`select user_id, enabled, email from preferences where type = ${n.type} and user_id in ${sql(items.map((i) => i.id))}`;
    const pref = new Map(prefs.map((p) => [String(p.userId), p]));
    let delivered = 0;
    for (const u of items) {
      const p = pref.get(u.id);
      if (p && !p.enabled) continue; // the user turned this type off
      const [row] = await sql`
        insert into notifications (user_id, type, title_key, body_key, params, link, dedupe_key)
        values (${u.id}, ${n.type}, ${n.titleKey}, ${n.bodyKey}, ${sql.json((n.params ?? {}) as never)}, ${n.link ?? null}, ${n.dedupeKey ?? null})
        on conflict (user_id, dedupe_key) do nothing
        returning id`;
      if (!row) continue;
      delivered++;
      if (p?.email) {
        const title = render(u.locale, n.titleKey, n.params);
        const body = render(u.locale, n.bodyKey, n.params);
        const url = n.link ? `${config.PUBLIC_APP_URL}${n.link}` : config.PUBLIC_APP_URL;
        mailer
          .send(u.email, title, `${body}\n\n${url}`, emailLayout(title, `<p>${escapeHtml(body)}</p>`, { label: u.locale === 'ar' ? 'فتح في مدرجنا' : 'Open in Modaragna', url }))
          .then(() => sql`update notifications set emailed_at = now() where id = ${row.id as string}`)
          .catch((err) => app.log.error({ err }, 'notification email failed'));
      }
    }
    return { delivered };
  });

  const own = { preHandler: ctx.requirePermission('notifications.own') };
  const visible = sql`created_at > now() - make_interval(days => ${NOTIFICATION_RETENTION_DAYS})`;

  /* FR 12.2: list, unread count, mark as read */
  app.get('/notifications', own, async (req) => {
    const me = ctx.user(req);
    const q = ctx.parse(z.object({ filter: z.enum(['all', 'unread']).default('all'), limit: z.coerce.number().int().min(1).max(100).default(30) }), req.query);
    const items = await sql`
      select id, type, title_key, body_key, params, link, created_at, read_at from notifications
      where user_id = ${me.userId} and ${visible} ${q.filter === 'unread' ? sql`and read_at is null` : sql``}
      order by created_at desc limit ${q.limit}`;
    const [{ unread }] = (await sql`select count(*)::int as unread from notifications where user_id = ${me.userId} and read_at is null and ${visible}`) as unknown as [{ unread: number }];
    return { items, unread };
  });

  app.get('/notifications/unread-count', own, async (req) => {
    const me = ctx.user(req);
    const [{ unread }] = (await sql`select count(*)::int as unread from notifications where user_id = ${me.userId} and read_at is null and ${visible}`) as unknown as [{ unread: number }];
    return { unread };
  });

  app.post<{ Params: { id: string } }>('/notifications/:id/read', own, async (req) => {
    const me = ctx.user(req);
    const [r] = await sql`update notifications set read_at = coalesce(read_at, now()) where id = ${ctx.parse(z.uuid(), req.params.id)} and user_id = ${me.userId} returning id`;
    if (!r) throw notFound('notification');
    return { ok: true };
  });

  app.post('/notifications/read-all', own, async (req) => {
    const me = ctx.user(req);
    await sql`update notifications set read_at = now() where user_id = ${me.userId} and read_at is null`;
    return { ok: true };
  });

  /* FR 12.3: per-type on/off, FR 12.4: email copy */
  app.get('/notifications/preferences', own, async (req) => {
    const me = ctx.user(req);
    const types = NOTIFICATION_TYPES_BY_ROLE[me.role];
    const rows = await sql`select type, enabled, email from preferences where user_id = ${me.userId}`;
    const byType = new Map(rows.map((r) => [String(r.type), r]));
    return { items: types.map((t) => ({ type: t, enabled: byType.get(t)?.enabled ?? true, email: byType.get(t)?.email ?? false })) };
  });

  app.put('/notifications/preferences', own, async (req) => {
    const me = ctx.user(req);
    const { items } = ctx.parse(z.object({ items: z.array(z.object({ type: z.enum(NOTIFICATION_TYPES), enabled: z.boolean(), email: z.boolean() })).max(10) }), req.body);
    const allowed = new Set(NOTIFICATION_TYPES_BY_ROLE[me.role]);
    for (const it of items.filter((i) => allowed.has(i.type)))
      await sql`
        insert into preferences (user_id, type, enabled, email) values (${me.userId}, ${it.type}, ${it.enabled}, ${it.enabled && it.email})
        on conflict (user_id, type) do update set enabled = excluded.enabled, email = excluded.email, updated_at = now()`;
    return { ok: true };
  });

  /* FR 12.5: remove after 30 days */
  if (opts.jobs !== false)
    every(sql, 'notification.retention', 3600, async () => {
      await sql`delete from notifications where created_at < now() - make_interval(days => ${NOTIFICATION_RETENTION_DAYS})`;
    }, app.log);

  return ctx;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) await start(await buildApp());
