-- Laboratory access control and IT alerts.
-- Deny by default: a person enters a laboratory only through a matching policy, a grant, or a staff role.
-- Every attempt is recorded, append-only, and marked as simulated until door hardware is integrated.

create table lab_policies (
  space_id uuid primary key,
  restricted boolean not null default true,
  allowed_roles text[] not null default '{instructor}',
  department_ids uuid[] not null default '{}',
  days text[] not null default '{sun,mon,tue,wed,thu}',
  open_min int not null default 480 check (open_min between 0 and 1439),
  close_min int not null default 1080 check (close_min between 1 and 1440),
  notes text,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  check (open_min < close_min),
  check (days <@ array['sat','sun','mon','tue','wed','thu','fri']::text[]),
  check (allowed_roles <@ array['student','instructor','teaching_assistant','administrator','facility_manager','it_administrator']::text[])
);

create table access_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  space_id uuid not null,
  kind text not null check (kind in ('temporary','permanent')),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  reason text not null,
  granted_by uuid not null,
  request_id uuid,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  check (kind = 'permanent' or ends_at is not null),
  check (ends_at is null or ends_at > starts_at)
);
create index access_grants_user_idx on access_grants(user_id, space_id) where revoked_at is null;

create table access_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  user_name text not null,
  role text not null,
  department_id uuid,
  space_id uuid not null,
  lab_department_id uuid,
  outside_department boolean not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','cancelled')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  grant_id uuid references access_grants(id),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (status <> 'approved' or grant_id is not null)
);
create index access_requests_status_idx on access_requests(status, created_at desc);

create table access_attempts (
  id bigserial primary key,
  at timestamptz not null default now(),
  user_id uuid not null,
  user_name text,
  role text not null,
  department_id uuid,
  space_id uuid not null,
  space_name text,
  building_id uuid,
  building_name text,
  lab_department_id uuid,
  decision text not null check (decision in ('granted','denied')),
  reason text not null,
  -- simulated: from the web app's test panel. verified_hardware: reported by a door controller.
  source text not null check (source in ('simulated','verified_hardware')),
  door_action text not null check (door_action in ('unlock','keep_locked')),
  -- What the door reported, for hardware events only.
  physical_result text check (physical_result in ('opened','stayed_locked')),
  grant_id uuid,
  check (decision = 'granted' or door_action = 'keep_locked')
);
create index access_attempts_space_idx on access_attempts(space_id, at desc);
create index access_attempts_user_idx on access_attempts(user_id, at desc);
create index access_attempts_denied_idx on access_attempts(at desc) where decision = 'denied';

create or replace function access_attempts_append_only() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then raise exception 'access attempts are append-only'; end if;
  if tg_op = 'DELETE' and old.at > now() - interval '12 months' then
    raise exception 'access attempts must be kept for at least 12 months';
  end if;
  return old;
end $$;
create trigger access_attempts_guard before update or delete on access_attempts
  for each row execute function access_attempts_append_only();

create table it_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('unauthorized_access','ta_restricted_lab','outside_hours','repeated_attempts','unexpected_event',
    'forced_entry','unusual_lab_usage','repeated_booking_conflicts','maintenance_pattern')),
  severity text not null check (severity in ('low','medium','high','critical')),
  status text not null default 'new' check (status in ('new','acknowledged','investigating','resolved','dismissed')),
  title text not null,
  user_id uuid,
  user_name text,
  role text,
  department_id uuid,
  space_id uuid,
  space_name text,
  building_name text,
  attempt_id bigint references access_attempts(id),
  decision text,
  reason text,
  source text,
  detail jsonb not null default '{}',
  dedupe_key text unique,
  occurrences int not null default 1,
  assigned_to uuid,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  resolved_at timestamptz,
  resolved_by uuid,
  check ((status in ('resolved','dismissed')) = (resolved_at is not null))
);
create index it_alerts_status_idx on it_alerts(status, created_at desc);
create index it_alerts_space_idx on it_alerts(space_id, created_at desc);

create table alert_notes (
  id bigserial primary key,
  alert_id uuid not null references it_alerts(id) on delete cascade,
  author_id uuid not null,
  author_name text,
  body text not null,
  status_change text,
  created_at timestamptz not null default now()
);
create index alert_notes_alert_idx on alert_notes(alert_id, created_at);
