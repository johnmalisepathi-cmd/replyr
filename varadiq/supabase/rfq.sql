-- VaradIQ request for quote (RFQ), with VaradIQ in the middle.
-- Run once in Supabase → SQL Editor → New query → Run (after market.sql).
--
-- How it flows:
--   1. A customer sends parts from Develop → an RFQ with parts and files (status 'review').
--   2. VaradIQ (admin) checks it and sends it to matching verified workshops (invites, status 'open').
--   3. Workshops see the job WITHOUT the customer's name, download the package and quote
--      (prices in VaradIQ, a filled-in spreadsheet, or their own quote PDF).
--   4. VaradIQ adds its margin and releases offers to the customer as "Offer A, B, C"
--      WITHOUT the workshop's name.
--   5. The customer accepts one offer (status 'awarded'). Payment and the order follow.

create table if not exists public.app_settings (
  key text primary key,
  value int not null
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
insert into public.app_settings (key, value) values ('rfq_margin_pct', 12) on conflict (key) do nothing;

create sequence if not exists public.rfq_number start 1001;

create table if not exists public.rfqs (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('RFQ-' || nextval('public.rfq_number')),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  assy text,
  needed_by date,
  quote_due date,
  delivery_suburb text,
  delivery_state text,
  notes text,
  contact_name text,
  contact_phone text,
  contact_email text,
  processes text[] not null default '{}',
  total_kg numeric,
  status text not null default 'review' check (status in ('review', 'open', 'offers', 'awarded', 'cancelled')),
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rfq_parts (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs (id) on delete cascade,
  line int not null,
  mark text not null,
  description text,
  kind text not null,            -- cone, cylinder, bent, plate, section
  processes text[] not null default '{}',
  material text,
  grade text,
  thickness_mm numeric,
  qty int not null default 1 check (qty > 0),
  kg_each numeric,
  blank text,                    -- e.g. "1,133 × 1,522 mm" or "8,000 mm stock"
  details jsonb not null default '{}'::jsonb,  -- area, cut length, bends, holes, envelope, radius…
  files jsonb not null default '[]'::jsonb     -- [{ path, name, type }]
);
create index if not exists rfq_parts_rfq on public.rfq_parts (rfq_id, line);

create table if not exists public.rfq_invites (
  rfq_id uuid not null references public.rfqs (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  created_at timestamptz not null default now(),
  viewed_at timestamptz,
  declined boolean not null default false,
  primary key (rfq_id, supplier_id)
);

create table if not exists public.supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs (id) on delete cascade,
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  method text not null default 'online' check (method in ('online', 'spreadsheet', 'own_pdf')),
  lines jsonb not null default '[]'::jsonb,   -- [{ part_id, unit_price, note }]
  total numeric not null check (total > 0),   -- ex GST, AUD
  lead_days int not null check (lead_days > 0),
  valid_until date,
  notes text,
  file jsonb,                                 -- { path, name } of the workshop's own quote or spreadsheet
  customer_price numeric,                     -- set by VaradIQ when released (total + margin)
  status text not null default 'submitted' check (status in ('submitted', 'released', 'accepted', 'not_selected', 'withdrawn')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (rfq_id, supplier_id)
);

alter table public.rfqs enable row level security;
alter table public.rfq_parts enable row level security;
alter table public.rfq_invites enable row level security;
alter table public.supplier_quotes enable row level security;
revoke all on public.rfqs, public.rfq_parts, public.rfq_invites, public.supplier_quotes from anon, authenticated;

-- Customers: create and read their own RFQs and parts. Workshops never read these tables
-- directly (they use supplier_jobs() below, which leaves out the customer).
grant select, insert on public.rfqs, public.rfq_parts to authenticated;
grant update (status, admin_note, quote_due, updated_at) on public.rfqs to authenticated;
drop policy if exists "rfq read" on public.rfqs;
create policy "rfq read" on public.rfqs for select using (auth.uid() = user_id or public.is_admin());
drop policy if exists "rfq insert" on public.rfqs;
create policy "rfq insert" on public.rfqs for insert with check (auth.uid() = user_id and status = 'review');
drop policy if exists "rfq update" on public.rfqs;
create policy "rfq update" on public.rfqs for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "rfq parts read" on public.rfq_parts;
create policy "rfq parts read" on public.rfq_parts for select
  using (public.is_admin() or exists (select 1 from public.rfqs r where r.id = rfq_id and r.user_id = auth.uid()));
drop policy if exists "rfq parts insert" on public.rfq_parts;
create policy "rfq parts insert" on public.rfq_parts for insert
  with check (exists (select 1 from public.rfqs r where r.id = rfq_id and r.user_id = auth.uid() and r.status = 'review'));

-- Invites: admins only (workshops see theirs through supplier_jobs()).
grant select, insert, delete on public.rfq_invites to authenticated;
drop policy if exists "invites admin" on public.rfq_invites;
create policy "invites admin" on public.rfq_invites for all using (public.is_admin()) with check (public.is_admin());

-- Supplier quotes: a workshop reads and writes its own; admins everything. Customers never
-- read this table (they use customer_offers(), which hides the workshop and its price).
grant select, insert, update on public.supplier_quotes to authenticated;
drop policy if exists "quotes read" on public.supplier_quotes;
create policy "quotes read" on public.supplier_quotes for select
  using (public.is_admin() or exists (select 1 from public.suppliers s where s.id = supplier_id and s.user_id = auth.uid()));
drop policy if exists "quotes insert" on public.supplier_quotes;
create policy "quotes insert" on public.supplier_quotes for insert
  with check (
    status = 'submitted' and customer_price is null
    and exists (select 1 from public.suppliers s where s.id = supplier_id and s.user_id = auth.uid() and s.status = 'verified')
    and exists (select 1 from public.rfq_invites i join public.rfqs r on r.id = i.rfq_id
                where i.rfq_id = supplier_quotes.rfq_id and i.supplier_id = supplier_quotes.supplier_id and r.status in ('open', 'offers'))
  );
drop policy if exists "quotes update" on public.supplier_quotes;
create policy "quotes update" on public.supplier_quotes for update
  using (public.is_admin() or exists (select 1 from public.suppliers s where s.id = supplier_id and s.user_id = auth.uid()))
  with check (public.is_admin() or exists (select 1 from public.suppliers s where s.id = supplier_id and s.user_id = auth.uid()));

-- A workshop may change its price only while its quote is 'submitted', and never the
-- customer price or the status beyond withdrawing.
create or replace function public.supplier_quotes_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_admin() then
    if old.status not in ('submitted', 'withdrawn') then
      raise exception 'This quote has been released to the customer and can no longer be changed. Contact VaradIQ.';
    end if;
    if new.customer_price is distinct from old.customer_price or new.status not in ('submitted', 'withdrawn')
       or new.rfq_id <> old.rfq_id or new.supplier_id <> old.supplier_id then
      raise exception 'Only VaradIQ can change that';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists supplier_quotes_guard on public.supplier_quotes;
create trigger supplier_quotes_guard before update on public.supplier_quotes for each row execute function public.supplier_quotes_guard();

-- ---------- workshop view: invited jobs, without the customer ----------
create or replace function public.supplier_jobs()
returns json
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(json_agg(j order by j.created_at desc), '[]'::json) from (
    select r.id, r.ref, r.title, r.assy, r.needed_by, r.quote_due, r.delivery_state,
           r.delivery_suburb, r.notes, r.processes, r.total_kg, r.status, i.created_at, i.declined,
           (select coalesce(json_agg(json_build_object(
               'id', p.id, 'line', p.line, 'mark', p.mark, 'description', p.description, 'kind', p.kind,
               'processes', p.processes, 'material', p.material, 'grade', p.grade, 'thickness_mm', p.thickness_mm,
               'qty', p.qty, 'kg_each', p.kg_each, 'blank', p.blank, 'details', p.details,
               'files', (select coalesce(json_agg(json_build_object('name', f->>'name', 'type', f->>'type')), '[]'::json)
                         from jsonb_array_elements(p.files) f)
             ) order by p.line), '[]'::json) from rfq_parts p where p.rfq_id = r.id) as parts,
           (select row_to_json(q) from (select sq.id, sq.method, sq.lines, sq.total, sq.lead_days, sq.valid_until,
                   sq.notes, sq.file, sq.status from supplier_quotes sq where sq.rfq_id = r.id and sq.supplier_id = s.id) q) as my_quote
    from suppliers s
    join rfq_invites i on i.supplier_id = s.id
    join rfqs r on r.id = i.rfq_id
    where s.user_id = auth.uid() and s.status = 'verified' and r.status <> 'cancelled'
  ) j
$$;
revoke all on function public.supplier_jobs() from public, anon;
grant execute on function public.supplier_jobs() to authenticated;

-- ---------- customer view: released offers, without the workshop ----------
create or replace function public.customer_offers(p_rfq uuid)
returns json
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(json_agg(json_build_object(
      'id', o.id,
      'label', 'Offer ' || chr(64 + o.n::int),
      'price', o.customer_price,
      'lead_days', o.lead_days,
      'valid_until', o.valid_until,
      'status', o.status,
      'region', o.state
    ) order by o.customer_price), '[]'::json)
  from (
    select q.*, s.state, row_number() over (order by q.customer_price, q.created_at) as n
    from supplier_quotes q
    join suppliers s on s.id = q.supplier_id
    join rfqs r on r.id = q.rfq_id
    where q.rfq_id = p_rfq and r.user_id = auth.uid() and q.status in ('released', 'accepted', 'not_selected')
  ) o
$$;
revoke all on function public.customer_offers(uuid) from public, anon;
grant execute on function public.customer_offers(uuid) to authenticated;

-- The customer accepts one released offer; the others are marked not selected.
create or replace function public.accept_offer(p_quote uuid)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rfq uuid;
begin
  select q.rfq_id into v_rfq
  from supplier_quotes q join rfqs r on r.id = q.rfq_id
  where q.id = p_quote and r.user_id = auth.uid() and q.status = 'released' and r.status = 'offers';
  if v_rfq is null then
    return json_build_object('ok', false);
  end if;
  update supplier_quotes set status = 'accepted' where id = p_quote;
  update supplier_quotes set status = 'not_selected' where rfq_id = v_rfq and id <> p_quote and status = 'released';
  update rfqs set status = 'awarded', updated_at = now() where id = v_rfq;
  return json_build_object('ok', true, 'rfq', v_rfq);
end;
$$;
revoke all on function public.accept_offer(uuid) from public, anon;
grant execute on function public.accept_offer(uuid) to authenticated;

-- The margin VaradIQ adds (admins only).
create or replace function public.rfq_margin()
returns int
language sql
stable
security definer
set search_path = public
as $$ select case when public.is_admin() then (select value from app_settings where key = 'rfq_margin_pct') end $$;
revoke all on function public.rfq_margin() from public, anon;
grant execute on function public.rfq_margin() to authenticated;

-- ---------- files ----------
-- rfq-files:    {customer id}/{rfq id}/…  drawings VaradIQ generated for the parts.
--               Customers read their own; admins all; workshops get short links from /api/rfq-file.
-- quote-files:  {workshop user id}/{rfq id}/…  a workshop's own quote or filled-in spreadsheet.
insert into storage.buckets (id, name, public, file_size_limit) values ('rfq-files', 'rfq-files', false, 52428800) on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit) values ('quote-files', 'quote-files', false, 20971520) on conflict (id) do nothing;

drop policy if exists "upload own rfq files" on storage.objects;
create policy "upload own rfq files" on storage.objects for insert to authenticated
  with check (bucket_id = 'rfq-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "read own or admin rfq files" on storage.objects;
create policy "read own or admin rfq files" on storage.objects for select to authenticated
  using (bucket_id = 'rfq-files' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "upload own quote files" on storage.objects;
create policy "upload own quote files" on storage.objects for insert to authenticated
  with check (bucket_id = 'quote-files' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "read own or admin quote files" on storage.objects;
create policy "read own or admin quote files" on storage.objects for select to authenticated
  using (bucket_id = 'quote-files' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
