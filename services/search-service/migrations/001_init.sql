-- Lecture Search (FR10). Only published minutes are ever indexed.
create table passages (
  id bigserial primary key,
  minutes_id uuid not null,
  recording_id uuid not null,
  course_id uuid not null,
  lecture_title text not null,
  lecture_date date not null,
  section text not null check (section in ('summary','concept','action','transcript')),
  position int not null,
  text text not null,
  -- normalised terms (Arabic letter forms unified, stopwords removed)
  terms text not null,
  tsv tsvector generated always as (to_tsvector('english', terms)) stored
);
create index passages_tsv_idx on passages using gin (tsv);
create index passages_course_idx on passages(course_id);
create index passages_minutes_idx on passages(minutes_id);

create table questions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  course_id uuid,
  question text not null,
  asked_at timestamptz not null default now()
);
create index questions_student_idx on questions(student_id, asked_at desc);

create table answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references questions(id) on delete cascade,
  found boolean not null,
  text text,
  sources jsonb not null default '[]',
  generator text not null check (generator in ('claude','builtin')),
  latency_ms int not null,
  helpful boolean,
  rated_at timestamptz
);
