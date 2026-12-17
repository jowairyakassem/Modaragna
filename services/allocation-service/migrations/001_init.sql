-- Room requests and allocation.
-- Double booking is impossible at the database level: two active reservations can never share a
-- room at overlapping times (exclusion constraint), and every allocation runs in one transaction.

create table priority_rules (
  id int primary key default 1 check (id = 1),
  weights jsonb not null,
  version int not null default 1,
  updated_by uuid,
  updated_at timestamptz not null default now()
);
insert into priority_rules (weights) values
  ('{"emergency":30,"capacity":20,"conflict":15,"academic":15,"timeSensitivity":15,"waiting":5}');

create table room_requests (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null,
  requester_role text not null check (requester_role in ('instructor','teaching_assistant')),
  requester_name text not null,
  department_id uuid,
  kind text not null check (kind in ('larger_room','room_change','room_unavailable','specific_room','laboratory','equipment')),
  purpose text not null check (purpose in ('exam','lecture','lab','tutorial','meeting','event')),
  room_type text not null check (room_type in ('classroom','laboratory','any')),
  scope text not null default 'once' check (scope in ('once','term')),
  session_id uuid,
  current_space_id uuid,
  current_capacity int,
  requested_space_id uuid,
  preferred_building_id uuid,
  expected_capacity int not null check (expected_capacity between 1 and 5000),
  students int not null check (students between 1 and 5000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  emergency boolean not null default false,
  reason text not null,
  requirements text[] not null default '{}',
  notes text,
  status text not null default 'pending'
    check (status in ('pending','needs_attention','alternative_suggested','approved','rejected','cancelled')),
  priority_score real not null,
  suggested_space_id uuid,
  allocated_space_id uuid,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  attention_reason text,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (scope = 'once' or session_id is not null),
  check (status <> 'approved' or allocated_space_id is not null),
  check (status <> 'alternative_suggested' or suggested_space_id is not null)
);
create index room_requests_status_idx on room_requests(status, priority_score desc, submitted_at);
create index room_requests_requester_idx on room_requests(requester_id, submitted_at desc);
create index room_requests_window_idx on room_requests using gist (tstzrange(starts_at, ends_at));

-- Every evaluation of a request's priority, never overwritten: the score a decision was based on stays visible.
create table priority_scores (
  id bigserial primary key,
  request_id uuid not null references room_requests(id) on delete cascade,
  stage text not null check (stage in ('submitted','reviewed','decided')),
  score real not null,
  factors jsonb not null,
  weights jsonb not null,
  rule_version int not null,
  -- Advisory only: Claude's (or the rule-based fallback's) reading of the urgency of the reason text.
  ai_assessment jsonb,
  computed_at timestamptz not null default now()
);
create index priority_scores_request_idx on priority_scores(request_id, computed_at desc);

create table reservations (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references room_requests(id) on delete restrict,
  space_id uuid not null,
  during tstzrange not null,
  status text not null default 'active' check (status in ('active','cancelled')),
  -- Set when the room later became unavailable, so the requester and administrators can act.
  affected_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  constraint no_double_booking exclude using gist (space_id with =, during with &&) where (status = 'active')
);
create index reservations_space_idx on reservations(space_id, lower(during));
create unique index reservations_one_active_per_request on reservations(request_id) where status = 'active';

-- Ranked rooms proposed for a request, with the reasons for each.
create table recommendations (
  id bigserial primary key,
  request_id uuid not null references room_requests(id) on delete cascade,
  space_id uuid not null,
  rank int not null check (rank >= 1),
  score real not null,
  reasons jsonb not null,
  source text not null check (source in ('rules','rules+ai')),
  explanation text,
  chosen boolean not null default false,
  created_at timestamptz not null default now()
);
create index recommendations_request_idx on recommendations(request_id, rank);

-- What happened to a request, in order.
create table request_events (
  id bigserial primary key,
  request_id uuid not null references room_requests(id) on delete cascade,
  at timestamptz not null default now(),
  actor_id uuid,
  event text not null,
  detail jsonb not null default '{}'
);
create index request_events_request_idx on request_events(request_id, at);

-- Refused allocations (room taken, outranked), for the repeated-booking-conflicts alert.
create table conflict_events (
  id bigserial primary key,
  space_id uuid not null,
  request_id uuid,
  kind text not null check (kind in ('room_taken','outranked','timetable_clash')),
  at timestamptz not null default now()
);
create index conflict_events_space_idx on conflict_events(space_id, at desc);
