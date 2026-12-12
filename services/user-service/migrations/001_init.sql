-- User Management (FR1 Authentication, FR2 Users, FR11 Audit Logs)

create table users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  full_name text not null,
  full_name_ar text,
  role text not null check (role in ('student','instructor','administrator','facility_manager','it_administrator')),
  student_number text unique,
  active boolean not null default true,
  locale text not null default 'en' check (locale in ('en','ar')),
  failed_attempts int not null default 0,
  locked_until timestamptz,
  password_changed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index users_role_idx on users(role) where active;
create index users_name_trgm on users using gin (lower(full_name) gin_trgm_ops);

create table credentials (
  user_id uuid primary key references users(id) on delete cascade,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

-- Refresh sessions. Only a SHA-256 hash of the refresh token is stored.
create table sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  revoked_at timestamptz,
  user_agent text,
  ip inet
);
create index sessions_user_idx on sessions(user_id) where revoked_at is null;

create table password_resets (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

-- Courses mirror the SIS (read-only source, FR 2.5); instructor assignment is local (FR 2.6).
create table courses (
  id uuid primary key default gen_random_uuid(),
  sis_id text not null unique,
  code text not null,
  title text not null,
  title_ar text,
  term text not null,
  synced_at timestamptz not null default now()
);
create table course_instructors (
  course_id uuid not null references courses(id) on delete cascade,
  instructor_id uuid not null references users(id) on delete cascade,
  assigned_by uuid references users(id),
  assigned_at timestamptz not null default now(),
  primary key (course_id, instructor_id)
);
create index course_instructors_instructor_idx on course_instructors(instructor_id);
create table enrollments (
  course_id uuid not null references courses(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  synced_at timestamptz not null default now(),
  primary key (course_id, student_id)
);
create index enrollments_student_idx on enrollments(student_id);

create table sis_sync_runs (
  id bigserial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  courses int,
  enrollments int,
  unmatched_students int,
  error text
);

-- Audit trail (FR 11.1–11.4). Append-only: no updates, kept at least 12 months.
create table audit_events (
  id bigserial primary key,
  occurred_at timestamptz not null default now(),
  user_id uuid,
  user_email text,
  action text not null,
  result text not null check (result in ('success','failure','denied')),
  detail jsonb not null default '{}',
  ip inet
);
create index audit_occurred_idx on audit_events(occurred_at desc);
create index audit_user_idx on audit_events(user_id, occurred_at desc);
create index audit_action_idx on audit_events(action, occurred_at desc);

create or replace function audit_events_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then raise exception 'audit events are append-only'; end if;
  if tg_op = 'DELETE' and old.occurred_at > now() - interval '12 months' then
    raise exception 'audit events must be kept for at least 12 months';
  end if;
  return old;
end $$;
create trigger audit_events_guard before update or delete on audit_events
  for each row execute function audit_events_append_only();
