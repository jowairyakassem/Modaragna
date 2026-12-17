-- Timetable (FR14). Clashes are impossible at the database level (NFR18):
-- two sessions can never share a room, or an instructor, at overlapping times on the same day.
create table sessions (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null,
  instructor_id uuid not null,
  room_id uuid not null,
  weekday text not null check (weekday in ('sat','sun','mon','tue','wed','thu','fri')),
  start_min int not null check (start_min between 0 and 1439),
  end_min int not null check (end_min between 1 and 1440),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (start_min < end_min),
  constraint no_room_clash exclude using gist (room_id with =, weekday with =, int4range(start_min, end_min) with &&),
  constraint no_instructor_clash exclude using gist (instructor_id with =, weekday with =, int4range(start_min, end_min) with &&)
);
create index sessions_course_idx on sessions(course_id);

create table simulations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id) on delete cascade,
  room_id uuid not null,
  weekday text not null,
  start_min int not null,
  end_min int not null,
  result jsonb not null,
  status text not null default 'draft' check (status in ('draft','applied','discarded')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  applied_at timestamptz
);

create table changes (
  id bigserial primary key,
  session_id uuid not null,
  before jsonb,
  after jsonb,
  changed_by uuid not null,
  source text not null check (source in ('edit','simulation','delete','create')),
  changed_at timestamptz not null default now()
);
