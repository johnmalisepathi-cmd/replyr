-- VaradIQ manufacturing marketplace, stage 1: workshops (suppliers), quote
-- requests with uploaded files, and admins. Run once in Supabase → SQL Editor
-- → New query → Run (after schema.sql).
--
-- To make yourself an admin after running this, run (with your own user id
-- from Authentication → Users):
--   insert into public.admins (user_id) values ('<your-user-id>');

-- Who can see and manage everything.
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
grant select on public.admins to authenticated;
drop policy if exists "see own admin row" on public.admins;
create policy "see own admin row" on public.admins for select using (auth.uid() = user_id);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from admins where user_id = auth.uid()) $$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Workshops that make parts. Each signed-in person can have one profile.
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  company text not null,
  abn text,
  contact_name text not null,
  phone text,
  email text not null,
  suburb text not null,
  state text,
  postcode text,
  processes text[] not null default '{}',
  materials text[] not null default '{}',
  max_thickness_mm numeric,
  max_size text,
  lead_time_days int,
  certifications text,
  notes text,
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.suppliers enable row level security;
revoke all on public.suppliers from anon, authenticated;
grant select, insert, delete on public.suppliers to authenticated;
-- Workshops may edit their own details, but not their status or the admin note.
grant update (company, abn, contact_name, phone, email, suburb, state, postcode, processes, materials,
  max_thickness_mm, max_size, lead_time_days, certifications, notes, updated_at) on public.suppliers to authenticated;
grant update (status, admin_note) on public.suppliers to authenticated; -- limited to admins by the policies below

drop policy if exists "supplier read" on public.suppliers;
create policy "supplier read" on public.suppliers for select using (auth.uid() = user_id or public.is_admin());
drop policy if exists "supplier insert" on public.suppliers;
create policy "supplier insert" on public.suppliers for insert with check (auth.uid() = user_id and status = 'pending');
drop policy if exists "supplier update" on public.suppliers;
create policy "supplier update" on public.suppliers for update using (auth.uid() = user_id or public.is_admin()) with check (auth.uid() = user_id or public.is_admin());
drop policy if exists "supplier delete" on public.suppliers;
create policy "supplier delete" on public.suppliers for delete using (auth.uid() = user_id or public.is_admin());

-- A workshop changing its own row can't change its status or admin note.
create or replace function public.suppliers_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_admin() and (new.status is distinct from old.status or new.admin_note is distinct from old.admin_note) then
    raise exception 'Only VaradIQ can change a workshop''s status';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists suppliers_guard on public.suppliers;
create trigger suppliers_guard before update on public.suppliers for each row execute function public.suppliers_guard();

-- Quote requests from customers, with their uploaded files.
create table if not exists public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text,
  quantity int not null default 1 check (quantity > 0),
  material text,
  finish text,
  needed_by date,
  delivery_suburb text,
  contact_name text,
  contact_phone text,
  files jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (status in ('new', 'reviewing', 'quoting', 'quoted', 'ordered', 'in_production', 'delivered', 'cancelled')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.quote_requests enable row level security;
revoke all on public.quote_requests from anon, authenticated;
grant select, insert on public.quote_requests to authenticated;
grant update (status, admin_note, updated_at) on public.quote_requests to authenticated; -- admins only, see policy

drop policy if exists "request read" on public.quote_requests;
create policy "request read" on public.quote_requests for select using (auth.uid() = user_id or public.is_admin());
drop policy if exists "request insert" on public.quote_requests;
create policy "request insert" on public.quote_requests for insert with check (auth.uid() = user_id and status = 'new');
drop policy if exists "request update" on public.quote_requests;
create policy "request update" on public.quote_requests for update using (public.is_admin()) with check (public.is_admin());

-- Private storage for uploaded drawings: each person uploads into a folder
-- named after their user id; admins can read every file.
insert into storage.buckets (id, name, public, file_size_limit)
values ('request-files', 'request-files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "upload own request files" on storage.objects;
create policy "upload own request files" on storage.objects for insert to authenticated
  with check (bucket_id = 'request-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "read own or admin request files" on storage.objects;
create policy "read own or admin request files" on storage.objects for select to authenticated
  using (bucket_id = 'request-files' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
