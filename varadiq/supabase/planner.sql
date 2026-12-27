-- VaradIQ job planner: your jobs and your own suppliers, saved to your account.
-- Run once in Supabase → SQL Editor → New query → Run. Safe to run again.
--
-- Each row belongs to the signed-in user who made it; nobody else can see it.
-- The job itself (stages, quotes, emails read, notes) is kept as JSON in "data",
-- so new planner features need no database changes.

create table if not exists public.planner_jobs (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists planner_jobs_owner on public.planner_jobs (owner, updated_at desc);

create table if not exists public.planner_suppliers (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 20000),
  created_at timestamptz not null default now()
);
create index if not exists planner_suppliers_owner on public.planner_suppliers (owner);

alter table public.planner_jobs enable row level security;
alter table public.planner_suppliers enable row level security;

drop policy if exists "own jobs" on public.planner_jobs;
create policy "own jobs" on public.planner_jobs
  for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "own suppliers" on public.planner_suppliers;
create policy "own suppliers" on public.planner_suppliers
  for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());

revoke all on public.planner_jobs, public.planner_suppliers from anon;
grant select, insert, update, delete on public.planner_jobs, public.planner_suppliers to authenticated;
