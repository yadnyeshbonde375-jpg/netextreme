-- NetXtreme Supabase schema
-- Run this once in Supabase Dashboard -> SQL Editor.

create table if not exists public.teams (
  id text primary key,
  name text not null,
  members text not null default '',
  r1_score integer not null default 0,
  r2_score integer not null default 0,
  r3_score integer not null default 0,
  r1_checks jsonb not null default '{}'::jsonb,
  r2_checks jsonb not null default '{}'::jsonb,
  r3_checks jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Keep team names unique without allowing "Team A" and "team a".
create unique index if not exists teams_name_lower_unique
on public.teams (lower(name));

-- The NetXtreme backend uses the Supabase service-role key.
-- RLS is enabled so the public client cannot directly modify the table.
alter table public.teams enable row level security;

-- No public policies are required. The server talks to Supabase with the
-- service-role key, which bypasses RLS. Keep that key server-side only.
