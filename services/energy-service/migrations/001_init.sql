-- Energy Optimization (FR7). Advice only: this service has no way to control equipment (FR 7.9).
create table thresholds (
  id boolean primary key default true check (id),
  low_percent int not null default 20 check (low_percent between 1 and 99),
  high_percent int not null default 80 check (high_percent between 1 and 100),
  updated_by uuid,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  check (low_percent < high_percent)
);
insert into thresholds default values;

create table recommendations (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null,
  kind text not null check (kind in ('reduce_cooling_lighting','prepare_additional_cooling')),
  rule text not null,
  current_count int not null,
  predicted_count int not null,
  capacity int not null,
  current_percent real not null,
  predicted_percent real not null,
  low_threshold int not null,
  high_threshold int not null,
  status text not null default 'open' check (status in ('open','accepted','dismissed')),
  created_at timestamptz not null default now(),
  decided_by uuid,
  decided_by_name text,
  decided_at timestamptz,
  decision_note text
);
create unique index one_open_per_kind on recommendations(building_id, kind) where status = 'open';
create index recommendations_created_idx on recommendations(created_at desc);

create table readings (
  building_id uuid not null,
  reading_date date not null,
  kwh numeric(12,2) not null check (kwh >= 0),
  upload_id uuid,
  primary key (building_id, reading_date)
);

create table uploads (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null,
  filename text,
  accepted int not null,
  rejected int not null,
  errors jsonb not null default '[]',
  uploaded_by uuid not null,
  uploaded_at timestamptz not null default now()
);
