-- Reporting (FR13)
create table reports (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('utilization','energy','prediction_accuracy','privacy')),
  period_from date,
  period_to date,
  data jsonb not null,
  generated_by uuid not null,
  generated_by_role text not null,
  generated_at timestamptz not null default now()
);
create index reports_user_idx on reports(generated_by, generated_at desc);

create table exports (
  id bigserial primary key,
  report_id uuid not null references reports(id) on delete cascade,
  format text not null check (format in ('pdf','csv')),
  exported_by uuid not null,
  exported_at timestamptz not null default now()
);
