-- Smart campus: teaching assistants, departments on users, and administrator-granted capabilities.
-- Forward-only: existing users keep their role and get no department until an administrator sets one.

alter table users drop constraint users_role_check;
alter table users add constraint users_role_check
  check (role in ('student','instructor','teaching_assistant','administrator','facility_manager','it_administrator'));

-- Departments are owned by the Campus Registry; the id is checked against it when set.
alter table users add column department_id uuid;
create index users_department_idx on users(department_id) where active;

-- Extra rights for one person, for example a TA allowed to request rooms (FR 2.2 extended).
create table user_capabilities (
  user_id uuid not null references users(id) on delete cascade,
  capability text not null check (capability in ('rooms.request','labs.request')),
  granted_by uuid references users(id),
  granted_at timestamptz not null default now(),
  expires_at timestamptz,
  primary key (user_id, capability),
  check (expires_at is null or expires_at > granted_at)
);
