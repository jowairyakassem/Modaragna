-- Digital Twin (FR5): flag history so past overcrowding can be reviewed.
create table area_flags (
  id bigserial primary key,
  area_id uuid not null,
  flag text not null check (flag in ('overcrowded','underused')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  peak int,
  capacity int not null
);
create unique index area_flags_open on area_flags(area_id, flag) where ended_at is null;
create index area_flags_started_idx on area_flags(started_at desc);
