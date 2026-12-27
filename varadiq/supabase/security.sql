-- VaradIQ security: AI reading limits and two-step sign-in (Google Authenticator).
-- Run once in Supabase → SQL Editor → New query → Run, AFTER the other files
-- (schema, market, rfq, orders, planner, limits). Safe to run again.
--
-- Change the limits any time in Supabase → Table Editor → app_settings:
--   ai_drawings_per_person_per_day  (default 30)  drawings, sketches, descriptions
--   ai_emails_per_person_per_day    (default 60)  emails read by Rollie
--   ai_chat_per_person_per_day      (default 40)  older goal-agent answers
--   ai_calls_per_day_total          (default 600) everyone together, all kinds
-- Days reset at midnight UTC.

insert into public.app_settings (key, value) values
  ('ai_drawings_per_person_per_day', 30),
  ('ai_emails_per_person_per_day', 60),
  ('ai_chat_per_person_per_day', 40),
  ('ai_calls_per_day_total', 600)
on conflict (key) do nothing;

-- How many AI reads each person used each day, by kind. Nobody can read or
-- edit this directly; only use_ai() below changes it.
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  kind text not null,
  count int not null default 0,
  primary key (user_id, day, kind)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Two-step sign-in. True when this person has NOT turned it on, or when they
-- have and this sign-in passed the 6-digit code (Supabase marks it "aal2").
create or replace function public.mfa_ok()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1 from auth.mfa_factors f
        where f.user_id = auth.uid() and f.status = 'verified'
      );
$$;
revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;

-- Every table: if someone turned on two-step sign-in, a sign-in without the
-- code can't read or change anything. (Restrictive policies only narrow what
-- the existing policies allow; they never open anything up.)
do $$
declare
  t text;
begin
  foreach t in array array[
    'admins', 'alert_prefs', 'goal_watch', 'planner_jobs', 'planner_suppliers',
    'quote_requests', 'rfq_invites', 'rfq_parts', 'rfq_questions', 'rfq_updates',
    'rfqs', 'supplier_quotes', 'suppliers', 'user_state'
  ] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "two-step sign-in when turned on" on public.%I', t);
      execute format(
        'create policy "two-step sign-in when turned on" on public.%I as restrictive for all to authenticated using (public.mfa_ok()) with check (public.mfa_ok())',
        t
      );
    end if;
  end loop;
end $$;

-- Uploaded drawings and quote files too.
drop policy if exists "two-step sign-in when turned on" on storage.objects;
create policy "two-step sign-in when turned on" on storage.objects as restrictive for all to authenticated
  using (public.mfa_ok()) with check (public.mfa_ok());

-- ---------------------------------------------------------------------------
-- Called by the website's server before each AI read, as the signed-in person.
-- kind: 'drawing' | 'email' | 'chat'. Returns {ok, reason, used, limit}.
-- reason: 'signin' | 'mfa' | 'person' | 'total' | 'kind'.
create or replace function public.use_ai(kind text)
returns json
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  setting text;
  per_person int;
  total_cap int;
  mine int;
  everyone int;
begin
  if uid is null then
    return json_build_object('ok', false, 'reason', 'signin');
  end if;
  if not public.mfa_ok() then
    return json_build_object('ok', false, 'reason', 'mfa');
  end if;
  setting := case use_ai.kind
    when 'drawing' then 'ai_drawings_per_person_per_day'
    when 'email' then 'ai_emails_per_person_per_day'
    when 'chat' then 'ai_chat_per_person_per_day'
  end;
  if setting is null then
    return json_build_object('ok', false, 'reason', 'kind');
  end if;
  select value into per_person from app_settings where key = setting;
  select value into total_cap from app_settings where key = 'ai_calls_per_day_total';
  per_person := coalesce(per_person, 30);
  total_cap := coalesce(total_cap, 600);

  -- One read counted at a time, so quick repeated clicks can't slip past a limit.
  perform pg_advisory_xact_lock(hashtext('varadiq_ai_use'));
  select u.count into mine from ai_usage u where u.user_id = uid and u.day = today and u.kind = use_ai.kind;
  mine := coalesce(mine, 0);
  select coalesce(sum(u.count), 0) into everyone from ai_usage u where u.day = today;

  if mine >= per_person then
    return json_build_object('ok', false, 'reason', 'person', 'used', mine, 'limit', per_person);
  end if;
  if everyone >= total_cap then
    return json_build_object('ok', false, 'reason', 'total', 'used', mine, 'limit', per_person);
  end if;

  insert into ai_usage (user_id, day, kind, count) values (uid, today, use_ai.kind, 1)
  on conflict (user_id, day, kind) do update set count = ai_usage.count + 1;
  return json_build_object('ok', true, 'used', mine + 1, 'limit', per_person);
end;
$$;

revoke all on function public.use_ai(text) from public, anon;
grant execute on function public.use_ai(text) to authenticated;

