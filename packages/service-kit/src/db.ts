import postgres from 'postgres';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export type Sql = postgres.Sql<Record<string, unknown>>;

/**
 * Each service connects with its own database role and only sees its own schema
 * (search_path), so a service cannot read another service's tables.
 */
export function createDb(url: string, schema: string, max = Number(process.env.DB_POOL_MAX ?? 10)): Sql {
  return postgres(url, {
    max,
    idle_timeout: 30,
    prepare: process.env.DB_PREPARE !== 'false',
    // search_path is also sent as a startup option: some hosted proxies (Neon) drop the plain parameter.
    // DB_ROLE_SEARCH_PATH=true: the role already sets search_path (needed behind poolers that refuse it at start-up).
    connection:
      process.env.DB_ROLE_SEARCH_PATH === 'true'
        ? { application_name: `modaragna-${schema}` }
        : { search_path: `${schema}, public`, options: `-c search_path=${schema},public`, application_name: `modaragna-${schema}` },
    transform: postgres.camel,
    onnotice: () => {},
  }) as Sql;
}

/** Applies migrations/*.sql in name order, once each, inside a transaction per file. */
export async function migrate(sql: Sql, schema: string, dir: string, log: (m: string) => void = console.log) {
  // In production the schema is created by the database init script and owned by the service role.
  const [exists] = await sql`select 1 from pg_namespace where nspname = ${schema}`;
  if (!exists) await sql.unsafe(`create schema "${schema}"`);
  await sql.unsafe(
    `create table if not exists "${schema}".schema_migrations (name text primary key, applied_at timestamptz not null default now())`,
  );
  const applied = new Set(
    (await sql.unsafe(`select name from "${schema}".schema_migrations`)).map((r) => String(r.name)),
  );
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (applied.has(file)) continue;
    const body = await readFile(path.join(dir, file), 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(`set local search_path to "${schema}", public`);
      await tx.unsafe(body);
      await tx.unsafe(`insert into "${schema}".schema_migrations(name) values ($1)`, [file]);
    });
    log(`[${schema}] applied ${file}`);
  }
}
