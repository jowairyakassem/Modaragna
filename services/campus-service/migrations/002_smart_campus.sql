-- Smart campus: academic departments, building and room ownership, room equipment and status,
-- and maintenance tickets. Forward-only: every existing building and room is kept, available, unowned.

create table departments (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  name_ar text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A building belongs to at most one department; a room may override it (for example a shared lab).
alter table buildings add column department_id uuid references departments(id) on delete set null;
alter table spaces add column department_id uuid references departments(id) on delete set null;
alter table spaces add column equipment text[] not null default '{}';
alter table spaces add column status text not null default 'available' check (status in ('available','unavailable','maintenance'));
alter table spaces add column status_reason text;
alter table spaces add column status_changed_at timestamptz;
alter table spaces add constraint equipment_known check (equipment <@ array[
  'projector','smart_board','whiteboard','computers','lab_benches','fume_hood','oscilloscopes',
  'network_rack','printer_3d','video_conference','sound_system','wheelchair_access']::text[]);
create index buildings_department_idx on buildings(department_id);
create index spaces_department_idx on spaces(department_id);
create index spaces_status_idx on spaces(status) where status <> 'available';
create index spaces_equipment_idx on spaces using gin (equipment);

create table maintenance_tickets (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references spaces(id) on delete cascade,
  category text not null check (category in ('equipment','network','hvac','electrical','furniture','safety','cleaning','other')),
  severity text not null check (severity in ('low','medium','high','critical')),
  status text not null default 'open' check (status in ('open','in_progress','resolved','cancelled')),
  title text not null,
  description text,
  makes_unavailable boolean not null default false,
  reported_by uuid not null,
  reported_role text not null,
  assigned_to uuid,
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  check ((status in ('resolved','cancelled')) = (resolved_at is not null))
);
create index maintenance_space_idx on maintenance_tickets(space_id, created_at desc);
create index maintenance_open_idx on maintenance_tickets(status) where status in ('open','in_progress');
