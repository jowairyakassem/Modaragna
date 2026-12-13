-- Notification (FR12)
create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  type text not null,
  title_key text not null,
  body_key text not null,
  params jsonb not null default '{}',
  link text,
  dedupe_key text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  emailed_at timestamptz,
  unique (user_id, dedupe_key)
);
create index notifications_user_idx on notifications(user_id, created_at desc);
create index notifications_unread_idx on notifications(user_id) where read_at is null;

-- Per user and type: deliver in the app at all, and also by email.
create table preferences (
  user_id uuid not null,
  type text not null,
  enabled boolean not null default true,
  email boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, type)
);
