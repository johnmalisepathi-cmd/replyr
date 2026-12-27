-- VaradIQ orders: questions on a job, progress tracking and payment.
-- Run once in Supabase → SQL Editor → New query → Run (after market.sql and rfq.sql).
--
--   Questions: an invited workshop asks; the customer (or VaradIQ) answers. Every invited
--              workshop sees every answer, and nobody sees who the other side is.
--   Tracking:  the awarded workshop moves each part through the stages below; the customer
--              and VaradIQ see it live with a timeline.
--   Payment:   the customer pays the accepted offer by card (Stripe Checkout). Only the
--              server (Stripe webhook, using the secret key) can mark a job paid.

-- ---------- payment and progress columns ----------
alter table public.rfqs add column if not exists paid_at timestamptz;
alter table public.rfqs add column if not exists amount_paid numeric;          -- incl. GST, AUD
alter table public.rfqs add column if not exists stripe_session text;
alter table public.rfqs add column if not exists supplier_paid_at timestamptz; -- VaradIQ paid the workshop
grant update (supplier_paid_at) on public.rfqs to authenticated;               -- admins only (policy "rfq update")

alter table public.rfq_parts add column if not exists stage text not null default 'ordered';
alter table public.rfq_parts drop constraint if exists rfq_parts_stage_check;
alter table public.rfq_parts add constraint rfq_parts_stage_check
  check (stage in ('ordered', 'cutting', 'forming', 'welding', 'finishing', 'ready', 'dispatched', 'delivered'));

-- ---------- questions ----------
create table if not exists public.rfq_questions (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs (id) on delete cascade,
  supplier_id uuid references public.suppliers (id) on delete set null,
  question text not null check (length(question) between 3 and 2000),
  answer text check (answer is null or length(answer) <= 4000),
  answered_by text check (answered_by in ('customer', 'varadiq')),
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists rfq_questions_rfq on public.rfq_questions (rfq_id);
alter table public.rfq_questions enable row level security;
revoke all on public.rfq_questions from anon, authenticated;
grant select on public.rfq_questions to authenticated;
drop policy if exists "questions admin read" on public.rfq_questions;
create policy "questions admin read" on public.rfq_questions for select using (public.is_admin());

-- ---------- progress timeline ----------
create table if not exists public.rfq_updates (
  id uuid primary key default gen_random_uuid(),
  rfq_id uuid not null references public.rfqs (id) on delete cascade,
  part_id uuid references public.rfq_parts (id) on delete cascade,
  stage text not null,
  note text check (note is null or length(note) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists rfq_updates_rfq on public.rfq_updates (rfq_id);
alter table public.rfq_updates enable row level security;
revoke all on public.rfq_updates from anon, authenticated;
grant select on public.rfq_updates to authenticated;
drop policy if exists "updates read" on public.rfq_updates;
create policy "updates read" on public.rfq_updates for select
  using (public.is_admin() or exists (select 1 from public.rfqs r where r.id = rfq_id and r.user_id = auth.uid()));

-- Helpers: the caller's verified workshop, and whether it was invited to / won a job.
create or replace function public.my_supplier_id()
returns uuid language sql stable security definer set search_path = public
as $$ select id from suppliers where user_id = auth.uid() and status = 'verified' limit 1 $$;

create or replace function public.won_job(p_rfq uuid)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (select 1 from supplier_quotes q where q.rfq_id = p_rfq and q.status = 'accepted'
                 and q.supplier_id = public.my_supplier_id())
$$;

-- An invited workshop asks a question (while the job is out for quote, or after winning it).
create or replace function public.ask_question(p_rfq uuid, p_text text)
returns json language plpgsql security definer set search_path = public
as $$
declare
  v_sup uuid := public.my_supplier_id();
  v_id uuid;
begin
  if v_sup is null or not exists (
       select 1 from rfq_invites i join rfqs r on r.id = i.rfq_id
       where i.rfq_id = p_rfq and i.supplier_id = v_sup and r.status in ('open', 'offers', 'awarded')) then
    return json_build_object('ok', false, 'error', 'not_invited');
  end if;
  insert into rfq_questions (rfq_id, supplier_id, question) values (p_rfq, v_sup, trim(p_text)) returning id into v_id;
  return json_build_object('ok', true, 'id', v_id);
end;
$$;

-- Questions on a job. The customer sees "Workshop 1, 2…"; workshops see every question and
-- answer (marked "yours" for their own); admins also get the workshop's name.
create or replace function public.job_questions(p_rfq uuid)
returns json language sql stable security definer set search_path = public
as $$
  with access as (
    select
      public.is_admin() as admin,
      exists (select 1 from rfqs r where r.id = p_rfq and r.user_id = auth.uid()) as customer,
      exists (select 1 from rfq_invites i where i.rfq_id = p_rfq and i.supplier_id = public.my_supplier_id()) as workshop
  ), numbered as (
    select q.*, dense_rank() over (order by first_q) as n
    from (select q.*, min(q.created_at) over (partition by q.supplier_id) as first_q
          from rfq_questions q where q.rfq_id = p_rfq) q
  )
  select coalesce(json_agg(json_build_object(
      'id', q.id, 'question', q.question, 'answer', q.answer, 'answered_by', q.answered_by,
      'answered_at', q.answered_at, 'created_at', q.created_at,
      'from', 'Workshop ' || q.n,
      'mine', q.supplier_id = public.my_supplier_id(),
      'company', case when a.admin then (select company from suppliers s where s.id = q.supplier_id) end
    ) order by q.created_at), '[]'::json)
  from numbered q, access a
  where a.admin or a.customer or a.workshop
$$;

-- The customer (or VaradIQ) answers. Answers can be corrected later.
create or replace function public.answer_question(p_question uuid, p_text text)
returns json language plpgsql security definer set search_path = public
as $$
declare
  v_rfq uuid;
  v_by text;
begin
  select q.rfq_id into v_rfq from rfq_questions q where q.id = p_question;
  if v_rfq is null then return json_build_object('ok', false); end if;
  if exists (select 1 from rfqs r where r.id = v_rfq and r.user_id = auth.uid()) then v_by := 'customer';
  elsif public.is_admin() then v_by := 'varadiq';
  else return json_build_object('ok', false);
  end if;
  update rfq_questions set answer = nullif(trim(p_text), ''), answered_by = v_by, answered_at = now() where id = p_question;
  return json_build_object('ok', true, 'rfq', v_rfq);
end;
$$;

-- The awarded workshop (or VaradIQ) moves parts to a stage. p_parts null = every part.
create or replace function public.set_stage(p_rfq uuid, p_parts uuid[], p_stage text, p_note text)
returns json language plpgsql security definer set search_path = public
as $$
declare
  v_n int;
begin
  if not (public.won_job(p_rfq) or public.is_admin()) then
    return json_build_object('ok', false, 'error', 'not_yours');
  end if;
  if not exists (select 1 from rfqs where id = p_rfq and status = 'awarded') then
    return json_build_object('ok', false, 'error', 'not_awarded');
  end if;
  update rfq_parts set stage = p_stage
  where rfq_id = p_rfq and (p_parts is null or id = any (p_parts));
  get diagnostics v_n = row_count;
  if p_parts is null or cardinality(p_parts) <> 1 then
    insert into rfq_updates (rfq_id, part_id, stage, note) values (p_rfq, null, p_stage, nullif(trim(p_note), ''));
  else
    insert into rfq_updates (rfq_id, part_id, stage, note) values (p_rfq, p_parts[1], p_stage, nullif(trim(p_note), ''));
  end if;
  update rfqs set updated_at = now() where id = p_rfq;
  return json_build_object('ok', true, 'parts', v_n);
end;
$$;

-- Timeline and part stages for the awarded workshop (customers and admins read the tables).
create or replace function public.job_progress(p_rfq uuid)
returns json language sql stable security definer set search_path = public
as $$
  select case when public.won_job(p_rfq) or public.is_admin()
              or exists (select 1 from rfqs r where r.id = p_rfq and r.user_id = auth.uid()) then
    json_build_object(
      'paid', (select paid_at is not null from rfqs where id = p_rfq),
      'parts', (select coalesce(json_agg(json_build_object('id', id, 'mark', mark, 'stage', stage) order by line), '[]'::json)
                from rfq_parts where rfq_id = p_rfq),
      'updates', (select coalesce(json_agg(json_build_object('stage', u.stage, 'note', u.note, 'created_at', u.created_at,
                    'mark', (select mark from rfq_parts p where p.id = u.part_id)) order by u.created_at desc), '[]'::json)
                  from rfq_updates u where u.rfq_id = p_rfq))
  end
$$;

-- The column the stage check uses also limits set_stage's p_stage.
revoke all on function public.my_supplier_id(), public.won_job(uuid), public.ask_question(uuid, text),
  public.job_questions(uuid), public.answer_question(uuid, text), public.set_stage(uuid, uuid[], text, text),
  public.job_progress(uuid) from public, anon;
grant execute on function public.ask_question(uuid, text), public.job_questions(uuid),
  public.answer_question(uuid, text), public.set_stage(uuid, uuid[], text, text), public.job_progress(uuid) to authenticated;
