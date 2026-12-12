-- Occupancy Monitoring (FR4). Privacy by design (FR 4.2–4.4, NFR12):
-- a count row holds the shared area, the time and the number of people. Nothing else.
create table counts (
  area_id uuid not null,
  counted_at timestamptz not null,
  people int not null check (people >= 0),
  primary key (area_id, counted_at)
);
create index counts_time_idx on counts(counted_at desc);

-- Guard: refuse any later migration that adds a column to counts (checked by the privacy report too).
create or replace function counts_columns() returns text[] language sql stable as $$
  select array_agg(column_name::text order by ordinal_position)
  from information_schema.columns where table_schema = current_schema() and table_name = 'counts'
$$;

create table camera_health (
  camera_id uuid primary key,
  area_id uuid,
  purpose text not null,
  online boolean not null default false,
  last_seen_at timestamptz,
  offline_since timestamptz,
  last_error text,
  alerted_at timestamptz,
  checked_at timestamptz not null default now()
);
