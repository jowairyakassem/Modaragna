import type { Sql } from '@modaragna/service-kit';

export type AuditInput = {
  userId?: string | null;
  userEmail?: string | null;
  action: string;
  result: 'success' | 'failure' | 'denied';
  detail?: Record<string, unknown>;
  ip?: string | null;
};

/** FR 11.1, 11.2, 2.4: append an audit record. */
export async function recordAudit(sql: Sql, e: AuditInput) {
  let email = e.userEmail ?? null;
  if (!email && e.userId) {
    const [u] = await sql`select email from users where id = ${e.userId}`;
    email = (u?.email as string) ?? null;
  }
  await sql`
    insert into audit_events (user_id, user_email, action, result, detail, ip)
    values (${e.userId ?? null}, ${email}, ${e.action}, ${e.result}, ${sql.json((e.detail ?? {}) as never)}, ${e.ip ?? null})`;
}
