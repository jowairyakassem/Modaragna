import type { Sql } from './db.js';

type Logger = { info: (o: object, m?: string) => void; error: (o: object, m?: string) => void };

/**
 * Runs `fn` every `seconds`. A Postgres advisory lock makes sure only one replica of a
 * service runs a given job at a time, so scaling a service out never doubles the work.
 */
export function every(sql: Sql, name: string, seconds: number, fn: () => Promise<void>, log?: Logger, runAtStart = true) {
  const key = hash(name);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      // Session-level advisory locks must be taken and released on the same connection.
      const conn = await sql.reserve();
      try {
        const [row] = await conn`select pg_try_advisory_lock(${key}) as ok`;
        if (!row?.ok) return;
        try {
          await fn();
        } finally {
          await conn`select pg_advisory_unlock(${key})`;
        }
      } finally {
        conn.release();
      }
    } catch (err) {
      log?.error({ err, job: name }, 'scheduled job failed');
    } finally {
      running = false;
    }
  };
  if (runAtStart) setTimeout(tick, 1000);
  const timer = setInterval(tick, seconds * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}
