-- Phase 5: what a buyer keeps (favourites, saved searches), the conversation between buyer and seller,
-- numbers for sellers, and the account (export, deletion).

-- ── Favourites ────────────────────────────────────────────────────────────────
create table public.favourites (
  user_id uuid not null references auth.users (id) on delete cascade,
  listing_id uuid not null references public.listings (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);
create index favourites_listing_idx on public.favourites (listing_id);
alter table public.favourites enable row level security;
create policy "people keep their own favourites" on public.favourites
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.favourites from anon, authenticated;
grant select, insert, delete on public.favourites to authenticated;

-- The caller's favourites as cards, the latest first. A listing that was withdrawn drops out until it is back.
create function public.my_favourites() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(jsonb_agg(public.listing_card(l) order by f.created_at desc), '[]'::jsonb)
  from public.favourites f join public.listings l on l.id = f.listing_id
  where f.user_id = (select auth.uid()) and public.listing_visible(l)
$$;

-- ── Saved searches ────────────────────────────────────────────────────────────
create table public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  -- The search page's own query string (map view, filters, drawn area): opening the search restores it.
  query text not null check (char_length(query) <= 4000),
  -- The same search as the database understands it, for counting what is new.
  area extensions.geometry (Polygon, 4326) not null,
  filters jsonb not null default '{}',
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index saved_searches_user_idx on public.saved_searches (user_id);
alter table public.saved_searches enable row level security;
create policy "people read their saved searches" on public.saved_searches
  for select to authenticated using (user_id = (select auth.uid()));
create policy "people delete their saved searches" on public.saved_searches
  for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.saved_searches from anon, authenticated;
grant select, delete on public.saved_searches to authenticated;

create function public.save_search(p_name text, p_query text, p_area jsonb, p_filters jsonb default '{}') returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  g geometry;
begin
  if v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if coalesce(btrim(p_name), '') = '' then
    raise exception 'name_required';
  end if;
  if (select count(*) from public.saved_searches where user_id = v_uid) >= 20 then
    raise exception 'too_many';
  end if;
  begin
    g := st_setsrid(st_geomfromgeojson(p_area::text), 4326);
  exception when others then
    raise exception 'area_invalid';
  end;
  if g is null or geometrytype(g) <> 'POLYGON' or not st_isvalid(g) then
    raise exception 'area_invalid';
  end if;
  insert into public.saved_searches (user_id, name, query, area, filters)
  values (v_uid, left(btrim(p_name), 80), coalesce(p_query, ''), g, coalesce(p_filters, '{}'))
  returning id into v_id;
  return v_id;
end $$;

-- The caller's saved searches, each with the number of plots published since it was last opened.
-- shortcut: counts by running the search itself, so at most 500 new plots are counted; write a count-only query if lists grow.
create function public.my_saved_searches() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'name', s.name, 'query', s.query, 'created_at', s.created_at, 'last_seen_at', s.last_seen_at,
    'new_count', (
      select count(*) from jsonb_array_elements(public.plots_matching(s.area, 0, s.filters) -> 'features') f
      where (f -> 'properties' ->> 'published_at')::timestamptz > s.last_seen_at)
  ) order by s.created_at desc), '[]'::jsonb)
  from public.saved_searches s
  where s.user_id = (select auth.uid())
$$;

-- Opening a saved search: from now on only later plots count as new. Returns the moment it was last opened.
create function public.open_saved_search(p_id uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_seen timestamptz;
begin
  select last_seen_at into v_seen from public.saved_searches where id = p_id and user_id = (select auth.uid());
  if v_seen is null then
    raise exception 'not_found';
  end if;
  update public.saved_searches set last_seen_at = now() where id = p_id;
  return v_seen;
end $$;

-- ── Enquiries ─────────────────────────────────────────────────────────────────
create type public.enquiry_stage as enum ('new', 'replied', 'viewing', 'offer', 'closed');
create type public.intended_use as enum ('home', 'farming', 'forestry', 'leisure', 'investment', 'other');
create type public.financing as enum ('cash', 'mortgage', 'undecided');
create type public.buy_timing as enum ('now', 'three_months', 'this_year', 'exploring');

-- One per buyer and listing. The structured answers let a seller judge an enquiry at a glance.
create table public.enquiries (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  buyer uuid not null references auth.users (id) on delete cascade,
  intended_use public.intended_use not null,
  -- Euros. Optional.
  budget numeric(12, 2) check (budget > 0 and budget <= 1000000000),
  financing public.financing not null,
  timing public.buy_timing not null,
  stage public.enquiry_stage not null default 'new',
  -- The seller may show this buyer the true boundary of an "approximate" listing.
  boundary_shared boolean not null default false,
  -- A demo visitor's enquiry: the seller of a real listing never sees it.
  sandbox boolean not null default false,
  buyer_seen_at timestamptz not null default now(),
  seller_seen_at timestamptz,
  created_at timestamptz not null default now(),
  -- The moment of the latest message.
  updated_at timestamptz not null default now(),
  unique (listing_id, buyer)
);
create index enquiries_buyer_idx on public.enquiries (buyer);

-- The thread of an enquiry. A viewing request is a message with proposed times.
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  enquiry_id uuid not null references public.enquiries (id) on delete cascade,
  -- Null for a note written by the system; its body is then a translation key.
  sender uuid references auth.users (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 4000),
  viewing_times timestamptz[] check (viewing_times is null or cardinality(viewing_times) between 1 and 3),
  viewing_accepted timestamptz,
  viewing_declined boolean not null default false,
  created_at timestamptz not null default now()
);
create index messages_enquiry_idx on public.messages (enquiry_id, created_at);

-- 'buyer', 'seller', or null for everybody else.
create function public.enquiry_role(p_enquiry uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when e.buyer = (select auth.uid()) then 'buyer'
    when l.owner = (select auth.uid()) and (l.sandbox or not e.sandbox) then 'seller'
  end
  from public.enquiries e join public.listings l on l.id = e.listing_id
  where e.id = p_enquiry
$$;

-- Read by the two people in the conversation; written only through the functions below.
alter table public.enquiries enable row level security;
create policy "buyer and seller read the enquiry" on public.enquiries
  for select to authenticated using (public.enquiry_role(id) is not null);
alter table public.messages enable row level security;
create policy "buyer and seller read the thread" on public.messages
  for select to authenticated using (public.enquiry_role(enquiry_id) is not null);
revoke all on public.enquiries, public.messages from anon, authenticated;
grant select on public.enquiries, public.messages to authenticated;

-- New messages reach the other person's open thread at once. Realtime applies the read policy above.
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when undefined_object then null;
end $$;

-- A buyer asks about a published listing. Returns the id of the new enquiry.
create function public.create_enquiry(p_listing uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles;
  l public.listings;
  v_id uuid;
  v_body text := btrim(coalesce(p ->> 'message', ''));
begin
  select * into v_profile from public.profiles where id = v_uid;
  select * into l from public.listings where id = p_listing;
  if v_profile.role is distinct from 'buyer' or l.id is null or l.status <> 'published' or l.sandbox then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_body = '' or char_length(v_body) > 4000 then
    raise exception 'message_empty';
  end if;
  if exists (select 1 from public.enquiries where listing_id = p_listing and buyer = v_uid) then
    raise exception 'already_enquired';
  end if;
  if (select count(*) from public.enquiries where buyer = v_uid and created_at > now() - interval '1 day') >= 20 then
    raise exception 'too_many';
  end if;
  insert into public.enquiries (listing_id, buyer, intended_use, budget, financing, timing, sandbox)
  values (p_listing, v_uid, (p ->> 'intended_use')::public.intended_use, nullif(p ->> 'budget', '')::numeric,
          (p ->> 'financing')::public.financing, (p ->> 'timing')::public.buy_timing, v_profile.is_demo)
  returning id into v_id;
  insert into public.messages (enquiry_id, sender, body) values (v_id, v_uid, v_body);
  if v_profile.is_demo then
    insert into public.messages (enquiry_id, sender, body, created_at) values (v_id, null, 'demo_not_delivered', now() + interval '1 millisecond');
  end if;
  return v_id;
end $$;

-- Everything the caller is part of: as the buyer who asked, or as the seller who was asked.
create function public.my_enquiries() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'role', r.role, 'stage', e.stage, 'created_at', e.created_at, 'updated_at', e.updated_at,
    'intended_use', e.intended_use, 'budget', e.budget, 'financing', e.financing, 'timing', e.timing,
    'listing_id', l.id, 'listing_title', l.title, 'listing_place', l.place, 'listing_price', l.price,
    'other_name', (select p.display_name from public.profiles p where p.id = case when r.role = 'buyer' then l.owner else e.buyer end),
    'unread', e.updated_at > coalesce(case when r.role = 'buyer' then e.buyer_seen_at else e.seller_seen_at end, '-infinity'),
    'last_body', (select case when m.viewing_times is not null then '' else left(m.body, 160) end
                  from public.messages m where m.enquiry_id = e.id and m.sender is not null order by m.created_at desc limit 1)
  ) order by e.updated_at desc), '[]'::jsonb)
  from public.enquiries e
  join public.listings l on l.id = e.listing_id
  cross join lateral (select public.enquiry_role(e.id) as role) r
  where r.role is not null
$$;

-- One conversation with its thread. Opening it marks it as read.
create function public.get_enquiry(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := public.enquiry_role(p_id);
  v_result jsonb;
begin
  if v_role is null then
    return null;
  end if;
  if v_role = 'buyer' then
    update public.enquiries set buyer_seen_at = now() where id = p_id;
  else
    update public.enquiries set seller_seen_at = now() where id = p_id;
  end if;
  select jsonb_build_object(
    'id', e.id, 'role', v_role, 'stage', e.stage, 'created_at', e.created_at,
    'intended_use', e.intended_use, 'budget', e.budget, 'financing', e.financing, 'timing', e.timing,
    'boundary_shared', e.boundary_shared, 'sandbox', e.sandbox,
    'listing_id', l.id, 'listing_title', l.title, 'listing_place', l.place, 'listing_price', l.price,
    'listing_status', l.status, 'listing_approximate', l.location_visibility = 'approximate',
    'other_name', (select p.display_name from public.profiles p where p.id = case when v_role = 'buyer' then l.owner else e.buyer end),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'from', case when m.sender is null then 'system' when m.sender = v_uid then 'me' else 'other' end,
        'body', m.body, 'viewing_times', m.viewing_times, 'viewing_accepted', m.viewing_accepted,
        'viewing_declined', m.viewing_declined, 'created_at', m.created_at) order by m.created_at, m.id)
      from public.messages m where m.enquiry_id = e.id), '[]'::jsonb))
  into v_result
  from public.enquiries e join public.listings l on l.id = e.listing_id
  where e.id = p_id;
  return v_result;
end $$;

-- Shared by the functions that add to a thread: who is writing, and the bookkeeping after it.
create function public.touch_enquiry(p_id uuid, p_role text, p_stage public.enquiry_stage default null) returns void
language sql security definer set search_path = '' as $$
  update public.enquiries set
    updated_at = now(),
    buyer_seen_at = case when p_role = 'buyer' then now() else buyer_seen_at end,
    seller_seen_at = case when p_role = 'seller' then now() else seller_seen_at end,
    stage = coalesce(p_stage, stage)
  where id = p_id
$$;

create function public.send_message(p_enquiry uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text := public.enquiry_role(p_enquiry);
  v_body text := btrim(coalesce(p_body, ''));
begin
  if v_role is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_body = '' or char_length(v_body) > 4000 then
    raise exception 'message_empty';
  end if;
  insert into public.messages (enquiry_id, sender, body) values (p_enquiry, (select auth.uid()), v_body);
  -- A seller's first answer moves a new enquiry on.
  perform public.touch_enquiry(p_enquiry, v_role,
    (select 'replied'::public.enquiry_stage from public.enquiries where id = p_enquiry and stage = 'new' and v_role = 'seller'));
end $$;

-- Either side proposes one to three times for a viewing.
create function public.propose_viewing(p_enquiry uuid, p_times timestamptz[], p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_role text := public.enquiry_role(p_enquiry);
begin
  if v_role is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_times is null or cardinality(p_times) not between 1 and 3
     or exists (select 1 from unnest(p_times) t where t is null or t < now() or t > now() + interval '1 year') then
    raise exception 'viewing_times';
  end if;
  insert into public.messages (enquiry_id, sender, body, viewing_times)
  values (p_enquiry, (select auth.uid()), left(btrim(coalesce(p_note, '')), 4000), (select array_agg(t order by t) from unnest(p_times) t));
  perform public.touch_enquiry(p_enquiry, v_role,
    (select 'viewing'::public.enquiry_stage from public.enquiries where id = p_enquiry and stage in ('new', 'replied')));
end $$;

-- The other side accepts one of the proposed times, or declines them all (p_time null).
create function public.answer_viewing(p_message uuid, p_time timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.messages;
  v_role text;
begin
  select * into m from public.messages where id = p_message;
  v_role := public.enquiry_role(m.enquiry_id);
  if v_role is null or m.sender = (select auth.uid()) or m.viewing_times is null or m.viewing_accepted is not null or m.viewing_declined then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_time is not null and not p_time = any (m.viewing_times) then
    raise exception 'viewing_times';
  end if;
  update public.messages set viewing_accepted = p_time, viewing_declined = p_time is null where id = p_message;
  perform public.touch_enquiry(m.enquiry_id, v_role);
end $$;

-- Sellers move an enquiry along their pipeline.
create function public.set_enquiry_stage(p_id uuid, p_stage public.enquiry_stage) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.enquiry_role(p_id) is distinct from 'seller' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.enquiries set stage = p_stage where id = p_id;
end $$;

-- Sellers show one buyer the true boundary of an "approximate" listing, or take that back.
create function public.share_boundary(p_id uuid, p_shared boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.enquiry_role(p_id) is distinct from 'seller' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.enquiries set boundary_shared = p_shared where id = p_id and boundary_shared is distinct from p_shared;
  if found then
    insert into public.messages (enquiry_id, sender, body) values (p_id, null, case when p_shared then 'boundary_shared' else 'boundary_hidden' end);
    perform public.touch_enquiry(p_id, 'seller');
  end if;
end $$;

-- The true boundary of an "approximate" listing: now also for a buyer the seller has approved.
create or replace function public.can_see_boundary(l public.listings) returns boolean
language sql stable security definer set search_path = '' as $$
  -- coalesce: a visitor without an account has no uid, and null must mean no.
  select l.location_visibility = 'exact' or coalesce(l.owner = (select auth.uid()), false) or public.is_admin()
      or exists (select 1 from public.enquiries e where e.listing_id = l.id and e.buyer = (select auth.uid()) and e.boundary_shared)
$$;

-- ── Numbers for sellers ───────────────────────────────────────────────────────
create table public.listing_views (
  listing_id uuid not null references public.listings (id) on delete cascade,
  day date not null default current_date,
  views integer not null default 0,
  primary key (listing_id, day)
);
-- No policy: read and written only through the functions below.
alter table public.listing_views enable row level security;
revoke all on public.listing_views from anon, authenticated;

-- Called when a plot page is opened. The owner's own visits and a demo visitor's clicks do not count.
-- shortcut: counts page openings, not people (the page calls it once per browser session); add a per-visitor table if numbers get gamed.
create function public.record_view(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  insert into public.listing_views (listing_id, day, views)
  select l.id, current_date, 1 from public.listings l
  where l.id = p_id and l.status = 'published' and not l.sandbox
    and l.owner is distinct from (select auth.uid())
    and not coalesce((select p.is_demo from public.profiles p where p.id = (select auth.uid())), false)
  on conflict (listing_id, day) do update set views = public.listing_views.views + 1
$$;

-- Views, saves and enquiries for each of the caller's listings that is or was on the site: totals and one row per day.
create function public.listing_stats(p_days integer default 30) returns jsonb
language sql stable security definer set search_path = '' as $$
  with days as (
    select d::date as day from generate_series(current_date - (least(greatest(p_days, 1), 90) - 1), current_date, interval '1 day') d
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id, 'title', l.title, 'status', l.status,
    'views', (select coalesce(sum((x ->> 'views')::integer), 0) from jsonb_array_elements(s.series) x),
    'saves', (select coalesce(sum((x ->> 'saves')::integer), 0) from jsonb_array_elements(s.series) x),
    'enquiries', (select coalesce(sum((x ->> 'enquiries')::integer), 0) from jsonb_array_elements(s.series) x),
    'days', s.series
  ) order by l.published_at desc nulls last, l.id), '[]'::jsonb)
  from public.listings l
  cross join lateral (
    select jsonb_agg(jsonb_build_object(
      'day', days.day,
      'views', coalesce((select v.views from public.listing_views v where v.listing_id = l.id and v.day = days.day), 0),
      -- A demo visitor's saves and enquiries stay in their sandbox.
      'saves', (select count(*) from public.favourites f join public.profiles p on p.id = f.user_id
                where f.listing_id = l.id and f.created_at::date = days.day and (l.sandbox or not p.is_demo)),
      'enquiries', (select count(*) from public.enquiries e
                    where e.listing_id = l.id and e.created_at::date = days.day and (l.sandbox or not e.sandbox))
    ) order by days.day) as series
    from days
  ) s
  where l.owner = (select auth.uid()) and l.status in ('published', 'sold')
$$;

-- ── Demo data ─────────────────────────────────────────────────────────────────
-- Entering the demo now also copies a small fictional dataset into the visitor's own sandbox, so every
-- screen has something to show. It uses the seeded demo plots and people; without the seed nothing is copied.
create or replace function public.enter_demo(p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_ines constant uuid := '00000000-0000-4000-8000-000000000004';
  v_tom constant uuid := '00000000-0000-4000-8000-000000000005';
  v_first uuid;
  v_last uuid;
  v_enquiry uuid;
  src public.listings;
  n integer := 0;
begin
  if not coalesce(((select auth.jwt()) ->> 'is_anonymous')::boolean, false) then
    raise exception 'The demo is only for anonymous sandbox accounts' using errcode = '42501';
  end if;
  update public.profiles
     set role = case when p_role = 'seller' then 'seller' else 'buyer' end::public.user_role,
         display_name = case when p_role = 'seller' then 'Demo seller' else 'Demo buyer' end,
         is_demo = true
   where id = v_uid;

  if p_role = 'seller' and not exists (select 1 from public.listings where owner = v_uid)
     and exists (select 1 from public.profiles where id = v_tom) then
    -- Three seeded plots become the visitor's own published listings; the first and the last get sample enquiries.
    for src in select * from public.listings where is_demo and not sandbox and status = 'published' order by id limit 3 loop
      n := n + 1;
      insert into public.listings (owner, status, title, description, place, land_use, price, location_visibility, access, water, power,
                                   boundary, sandbox, is_demo, published_at)
      values (v_uid, 'published', src.title, src.description, src.place, src.land_use, src.price, src.location_visibility, src.access, src.water, src.power,
              src.boundary, true, true, now() - interval '21 days')
      returning id into v_last;
      if n = 1 then
        v_first := v_last;
      end if;
      insert into public.listing_views (listing_id, day, views)
      select v_last, d::date, 2 + ((extract(doy from d)::integer * 7 + n * 3) % 9)
      from generate_series(current_date - 20, current_date, interval '1 day') d;
      insert into public.favourites (user_id, listing_id, created_at) values (v_ines, v_last, now() - make_interval(days => 3 * n));
    end loop;
    if v_first is not null then
      insert into public.favourites (user_id, listing_id, created_at) values (v_tom, v_first, now() - interval '9 days');
      insert into public.enquiries (listing_id, buyer, intended_use, budget, financing, timing, stage, sandbox, created_at, updated_at)
      values (v_first, v_ines, 'home', 60000, 'mortgage', 'three_months', 'new', true, now() - interval '5 hours', now() - interval '5 hours')
      returning id into v_enquiry;
      insert into public.messages (enquiry_id, sender, body, created_at) values
        (v_enquiry, v_ines, 'Hello, is the plot still available? We would like to build a small house and wonder how far the nearest water connection is.', now() - interval '5 hours');
      insert into public.enquiries (listing_id, buyer, intended_use, budget, financing, timing, stage, sandbox, seller_seen_at, created_at, updated_at)
      values (v_first, v_tom, 'investment', null, 'cash', 'exploring', 'viewing', true, now(), now() - interval '6 days', now() - interval '2 days')
      returning id into v_enquiry;
      insert into public.messages (enquiry_id, sender, body, viewing_times, created_at) values
        (v_enquiry, v_tom, 'Good morning. Could you tell me whether the track is passable in winter?', null, now() - interval '6 days'),
        (v_enquiry, v_uid, 'Good morning Tom. Yes, it is gravelled and used all year.', null, now() - interval '5 days'),
        (v_enquiry, v_tom, 'Thank you. I could come by on one of these days.',
         array[date_trunc('day', now()) + interval '4 days 10 hours', date_trunc('day', now()) + interval '6 days 15 hours'], now() - interval '2 days');
      insert into public.enquiries (listing_id, buyer, intended_use, budget, financing, timing, stage, sandbox, seller_seen_at, created_at, updated_at)
      values (v_last, v_ines, 'farming', 45000, 'cash', 'now', 'offer', true, now(), now() - interval '12 days', now() - interval '3 days')
      returning id into v_enquiry;
      insert into public.messages (enquiry_id, sender, body, created_at) values
        (v_enquiry, v_ines, 'We walked the boundary last week and would like to make an offer.', now() - interval '4 days'),
        (v_enquiry, v_uid, 'Thank you. Please send it in writing and I will answer by Friday.', now() - interval '3 days');
    end if;
  end if;

  if p_role <> 'seller' and not exists (select 1 from public.enquiries where buyer = v_uid) then
    insert into public.favourites (user_id, listing_id, created_at)
    select v_uid, id, now() - interval '2 days' from public.listings where is_demo and not sandbox and status = 'published' order by id limit 2;
    select * into src from public.listings where is_demo and not sandbox and status = 'published' order by id limit 1;
    if src.id is not null then
      -- The whole demo region, opened a month ago, so newer plots count as new.
      insert into public.saved_searches (user_id, name, query, area, filters, last_seen_at)
      values (v_uid, 'Estremoz – Arraiolos', 'bbox=-8.2,38.5,-7.3,39', extensions.st_makeenvelope(-8.2, 38.5, -7.3, 39.0, 4326), '{}', now() - interval '3 days');
      insert into public.enquiries (listing_id, buyer, intended_use, budget, financing, timing, stage, sandbox, created_at, updated_at)
      values (src.id, v_uid, 'home', src.price, 'mortgage', 'three_months', 'viewing', true, now() - interval '3 days', now() - interval '1 day')
      returning id into v_enquiry;
      insert into public.messages (enquiry_id, sender, body, viewing_times, created_at) values
        (v_enquiry, v_uid, 'Hello, is this plot still available? I would like to see it before deciding.', null, now() - interval '3 days'),
        (v_enquiry, src.owner, 'Hello, yes it is. You are welcome to visit; these times would suit me.',
         array[date_trunc('day', now()) + interval '3 days 10 hours', date_trunc('day', now()) + interval '5 days 16 hours'], now() - interval '1 day'),
        (v_enquiry, null, 'demo_thread', null, now() - interval '1 day' + interval '1 second');
    end if;
  end if;
end $$;

-- ── Account ───────────────────────────────────────────────────────────────────
-- Everything stored about the caller, as one document.
create function public.export_my_data() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at) from auth.users u where u.id = me.id),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = me.id),
    'listings', coalesce((
      select jsonb_agg(to_jsonb(l) - '{boundary,centroid,public_boundary,public_centroid}'::text[] || jsonb_build_object(
        'boundary', st_asgeojson(l.boundary, 7)::jsonb,
        'photos', coalesce((select jsonb_agg(p.path order by p.position) from public.listing_photos p where p.listing_id = l.id), '[]'::jsonb),
        'documents', coalesce((select jsonb_agg(d.name order by d.created_at) from public.listing_documents d where d.listing_id = l.id), '[]'::jsonb)
      ) order by l.created_at)
      from public.listings l where l.owner = me.id), '[]'::jsonb),
    'favourites', coalesce((
      select jsonb_agg(jsonb_build_object('listing_id', f.listing_id, 'created_at', f.created_at) order by f.created_at)
      from public.favourites f where f.user_id = me.id), '[]'::jsonb),
    'saved_searches', coalesce((
      select jsonb_agg(jsonb_build_object('name', s.name, 'query', s.query, 'filters', s.filters, 'created_at', s.created_at) order by s.created_at)
      from public.saved_searches s where s.user_id = me.id), '[]'::jsonb),
    'enquiries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'listing_id', e.listing_id, 'my_role', public.enquiry_role(e.id), 'stage', e.stage,
        'intended_use', e.intended_use, 'budget', e.budget, 'financing', e.financing, 'timing', e.timing, 'created_at', e.created_at,
        'messages', coalesce((
          select jsonb_agg(jsonb_build_object(
            'from', case when m.sender is null then 'system' when m.sender = me.id then 'me' else 'other' end,
            'body', m.body, 'viewing_times', m.viewing_times, 'viewing_accepted', m.viewing_accepted, 'created_at', m.created_at) order by m.created_at)
          from public.messages m where m.enquiry_id = e.id), '[]'::jsonb)
      ) order by e.created_at)
      from public.enquiries e where public.enquiry_role(e.id) is not null), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object('listing_id', r.listing_id, 'reason', r.reason, 'details', r.details, 'created_at', r.created_at) order by r.created_at)
      from public.reports r where r.reporter = me.id), '[]'::jsonb)
  )
  from (select (select auth.uid()) as id) me
  where me.id is not null
$$;

-- Removes the account and, through the foreign keys, everything that belongs to it: profile, listings,
-- favourites, saved searches, enquiries and their messages, reports. The app removes the stored files first.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Nothing that identifies the person stays behind.
  insert into public.audit_log (action, entity) values ('account.delete', 'account');
  delete from auth.users where id = v_uid;
end $$;

-- Internal helpers.
revoke execute on function public.enquiry_role(uuid), public.touch_enquiry(uuid, text, public.enquiry_stage) from public, anon, authenticated;
grant execute on function public.enquiry_role(uuid) to authenticated;
revoke execute on function
  public.my_favourites(), public.save_search(text, text, jsonb, jsonb), public.my_saved_searches(), public.open_saved_search(uuid),
  public.create_enquiry(uuid, jsonb), public.my_enquiries(), public.get_enquiry(uuid), public.send_message(uuid, text),
  public.propose_viewing(uuid, timestamptz[], text), public.answer_viewing(uuid, timestamptz),
  public.set_enquiry_stage(uuid, public.enquiry_stage), public.share_boundary(uuid, boolean),
  public.listing_stats(integer), public.export_my_data(), public.delete_my_account()
  from public, anon;
grant execute on function
  public.my_favourites(), public.save_search(text, text, jsonb, jsonb), public.my_saved_searches(), public.open_saved_search(uuid),
  public.create_enquiry(uuid, jsonb), public.my_enquiries(), public.get_enquiry(uuid), public.send_message(uuid, text),
  public.propose_viewing(uuid, timestamptz[], text), public.answer_viewing(uuid, timestamptz),
  public.set_enquiry_stage(uuid, public.enquiry_stage), public.share_boundary(uuid, boolean),
  public.listing_stats(integer), public.export_my_data(), public.delete_my_account()
  to authenticated;
revoke execute on function public.record_view(uuid) from public;
grant execute on function public.record_view(uuid) to anon, authenticated;
