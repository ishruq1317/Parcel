-- Phase 1: accounts, roles, the demo sandbox and the audit log.

create extension if not exists postgis with schema extensions;

create type public.user_role as enum ('buyer', 'seller', 'admin');

-- Roles live here. The browser is never trusted to state its own role.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'buyer',
  display_name text not null default '' check (char_length(display_name) <= 80),
  locale text not null default 'en' check (locale ~ '^[a-z]{2}$'),
  is_demo boolean not null default false,
  notify_enquiries boolean not null default true,
  notify_messages boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin')
$$;

create policy "read own profile, admins read all" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or public.is_admin());
create policy "update own profile" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Column privileges: a user may change their name, language and notification settings, never role or is_demo.
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name, locale, notify_enquiries, notify_messages) on public.profiles to authenticated;

-- A profile for every new account. Sign-up may ask for "buyer" or "seller"; anything else becomes "buyer".
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, role, display_name, locale, is_demo)
  values (
    new.id,
    case when new.raw_user_meta_data ->> 'role' = 'seller' then 'seller' else 'buyer' end::public.user_role,
    left(coalesce(new.raw_user_meta_data ->> 'display_name', ''), 80),
    case when new.raw_user_meta_data ->> 'locale' ~ '^[a-z]{2}$' then new.raw_user_meta_data ->> 'locale' else 'en' end,
    coalesce(new.is_anonymous, false)
  );
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Written only by security-definer functions; read by admins.
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
alter table public.audit_log enable row level security;
create policy "admins read the audit log" on public.audit_log for select to authenticated using (public.is_admin());
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

-- Demo sandbox: each demo visitor is an anonymous account of their own.
-- A later migration extends this function to copy a small demo dataset to the caller.
create function public.enter_demo(p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'The demo is only for anonymous sandbox accounts' using errcode = '42501';
  end if;
  update public.profiles
     set role = case when p_role = 'seller' then 'seller' else 'buyer' end::public.user_role,
         display_name = case when p_role = 'seller' then 'Demo seller' else 'Demo buyer' end,
         is_demo = true
   where id = (select auth.uid());
end $$;
revoke execute on function public.enter_demo(text) from public, anon;
grant execute on function public.enter_demo(text) to authenticated;

-- Sandboxes older than 24 hours are purged every hour. Deleting the account cascades to everything it owned.
create function public.purge_demo_sandboxes(p_older_than interval default interval '24 hours') returns integer
language plpgsql security definer set search_path = '' as $$
declare
  ids uuid[];
begin
  select coalesce(array_agg(id), '{}') into ids from auth.users where is_anonymous and created_at < now() - p_older_than;
  begin
    -- shortcut: this removes the storage rows, not the stored bytes; move to a Storage API job if demo uploads grow.
    delete from storage.objects where owner_id = any (select unnest(ids)::text);
  exception when others then null;
  end;
  delete from auth.users where id = any (ids);
  return coalesce(array_length(ids, 1), 0);
end $$;
revoke execute on function public.purge_demo_sandboxes(interval) from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('purge-demo-sandboxes', '17 * * * *', $$select public.purge_demo_sandboxes()$$);
