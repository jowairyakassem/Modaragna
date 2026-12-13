-- Lecture Management (FR8)
create table recordings (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null,
  instructor_id uuid not null,
  title text not null,
  lecture_date date not null,
  original_name text not null,
  format text not null check (format in ('mp3','mp4','wav','m4a')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 2147483648),
  storage_key text not null,
  -- Optional transcript supplied by the instructor (used when no transcription service is configured).
  provided_transcript text,
  status text not null default 'uploaded' check (status in ('uploaded','processing','ready','failed')),
  failure_reason text,
  created_at timestamptz not null default now(),
  status_changed_at timestamptz not null default now()
);
create index recordings_course_idx on recordings(course_id, lecture_date desc);
create index recordings_instructor_idx on recordings(instructor_id, lecture_date desc);
