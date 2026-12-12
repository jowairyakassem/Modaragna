-- Attendance (FR15)
-- Sessions are pushed here by the Timetable service (registerSession).
create table sessions (
  id uuid primary key,
  course_id uuid not null,
  instructor_id uuid not null,
  room_id uuid not null,
  weekday text not null,
  start_min int not null,
  end_min int not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

-- One occurrence per session per day it is held.
create table occurrences (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references sessions(id),
  course_id uuid not null,
  room_id uuid not null,
  held_on date not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  method text not null check (method in ('face_recognition','qr_code')),
  qr_secret text not null,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  peak_detected int not null default 0,
  ad_hoc boolean not null default false,
  unique (session_id, held_on)
);
create index occurrences_open_idx on occurrences(ends_at) where closed_at is null;
create index occurrences_room_idx on occurrences(room_id, held_on);

-- FR 15.9: student, course, session, time and method. Unique per student per occurrence (FR 15.8).
create table records (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null references occurrences(id) on delete cascade,
  session_id uuid not null,
  course_id uuid not null,
  student_id uuid not null,
  recorded_at timestamptz not null default now(),
  method text not null check (method in ('face_recognition','qr_code','instructor_correction')),
  status text not null default 'present' check (status in ('present','absent')),
  unique (occurrence_id, student_id)
);
create index records_student_idx on records(student_id, recorded_at desc);

-- FR 15.13–15.15: every correction keeps who, when, before, after and why.
create table corrections (
  id bigserial primary key,
  occurrence_id uuid not null references occurrences(id) on delete cascade,
  student_id uuid not null,
  instructor_id uuid not null,
  corrected_at timestamptz not null default now(),
  previous_status text not null,
  updated_status text not null,
  reason text not null check (length(reason) >= 5)
);

-- Failed and successful requests, so a student can see what happened (FR 15.10, 15.11).
create table attempts (
  id bigserial primary key,
  occurrence_id uuid,
  student_id uuid not null,
  attempted_at timestamptz not null default now(),
  method text not null,
  accepted boolean not null,
  reason text
);
create index attempts_student_idx on attempts(student_id, attempted_at desc);
