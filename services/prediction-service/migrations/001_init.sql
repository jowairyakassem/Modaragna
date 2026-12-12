-- Occupancy Prediction (FR6)
create table predictions (
  id bigserial primary key,
  target_kind text not null check (target_kind in ('area','building')),
  target_id uuid not null,
  made_at timestamptz not null default now(),
  window_start timestamptz not null,
  window_end timestamptz not null,
  predicted real not null,
  capacity int not null,
  history_days real not null,
  low_confidence boolean not null,
  -- filled in once the window has passed
  actual real,
  unique (target_kind, target_id, window_start)
);
create index predictions_window_idx on predictions(window_end desc);
create index predictions_target_idx on predictions(target_kind, target_id, window_start desc);
