-- Simulated external systems (SIS, University Portal, camera feeds).
-- Everything in this schema is demo data and is labelled as simulated in the interface.
create table sis_courses (
  sis_id text primary key,
  code text not null,
  title text not null,
  title_ar text,
  term text not null
);
create table sis_enrollments (
  sis_id text not null references sis_courses(sis_id) on delete cascade,
  student_number text not null,
  primary key (sis_id, student_number)
);
create table portal_students (
  student_number text primary key,
  full_name text not null,
  -- 64-dimension face signature standing in for a photo-derived embedding.
  signature real[] not null
);
create table camera_sim (
  camera_id uuid primary key,
  online boolean not null default true,
  capacity int not null default 100,
  area_type text,
  purpose text not null default 'occupancy',
  changed_at timestamptz not null default now()
);
