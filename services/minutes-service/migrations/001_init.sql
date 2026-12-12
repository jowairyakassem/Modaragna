-- Lecture Minutes (FR9)
create table jobs (
  recording_id uuid primary key,
  state text not null default 'queued' check (state in ('queued','running','done','failed')),
  attempts int not null default 0,
  last_error text,
  queued_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index jobs_queued_idx on jobs(queued_at) where state = 'queued';

create table transcripts (
  recording_id uuid primary key,
  text text not null,
  language text not null,
  -- whisper (real ASR), provided (uploaded by the instructor) or simulated (demo ASR)
  source text not null check (source in ('whisper','provided','simulated')),
  created_at timestamptz not null default now()
);

create table minutes (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid not null unique,
  course_id uuid not null,
  instructor_id uuid not null,
  lecture_title text not null,
  lecture_date date not null,
  content jsonb not null,
  -- claude (LLM) or builtin (extractive, no AI)
  generator text not null check (generator in ('claude','builtin')),
  status text not null default 'draft' check (status in ('draft','published')),
  edited_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now()
);
create index minutes_course_idx on minutes(course_id, lecture_date desc) where status = 'published';

create table minutes_versions (
  id bigserial primary key,
  minutes_id uuid not null references minutes(id) on delete cascade,
  content jsonb not null,
  saved_by uuid,
  saved_at timestamptz not null default now(),
  note text
);
