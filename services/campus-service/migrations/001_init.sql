-- Campus Registry (FR3)
create table buildings (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  name_ar text,
  latitude double precision not null,
  longitude double precision not null,
  -- Footprint on the campus plan (0..1000 units) used by the Digital Twin map.
  plan_x real not null,
  plan_y real not null,
  plan_w real not null,
  plan_h real not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table spaces (
  id uuid primary key default gen_random_uuid(),
  building_id uuid not null references buildings(id) on delete restrict,
  name text not null,
  name_ar text,
  kind text not null check (kind in ('classroom','laboratory','shared_area')),
  area_type text check (area_type in ('library','corridor','cafeteria','lounge','entrance','waiting_area','other')),
  floor int not null,
  capacity int not null check (capacity > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shared_area_has_type check (kind <> 'shared_area' or area_type is not null),
  unique (building_id, name)
);
create index spaces_building_idx on spaces(building_id);

create table cameras (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references spaces(id) on delete cascade,
  label text not null,
  purpose text not null check (purpose in ('occupancy','attendance')),
  stream_url text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index cameras_space_idx on cameras(space_id);
