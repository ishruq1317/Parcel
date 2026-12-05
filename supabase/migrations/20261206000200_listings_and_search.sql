-- Phase 3: listings, their geometry, location privacy and the search functions.
-- Clients never read or write `listings` rows of other people directly: every public read goes through the
-- functions below, which decide in SQL which shape a caller may see.

create type public.land_use as enum ('building', 'agricultural', 'forest', 'mixed');
create type public.listing_status as enum ('draft', 'in_review', 'published', 'rejected', 'sold');
create type public.location_visibility as enum ('exact', 'approximate');
create type public.road_access as enum ('paved', 'track', 'none');

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references public.profiles (id) on delete cascade,
  status public.listing_status not null default 'draft',
  title text not null default '' check (char_length(title) <= 120),
  description text not null default '' check (char_length(description) <= 5000),
  place text not null default '' check (char_length(place) <= 80),
  land_use public.land_use,
  -- Euros.
  price numeric(12, 2) check (price > 0 and price <= 1000000000),
  location_visibility public.location_visibility not null default 'exact',
  access public.road_access not null default 'none',
  water boolean not null default false,
  power boolean not null default false,
  -- The true boundary. One polygon, WGS84.
  boundary extensions.geography (Polygon, 4326),
  -- Everything below is computed by the trigger; the server figure is the one shown and searched.
  area_m2 double precision,
  perimeter_m double precision,
  centroid extensions.geography (Point, 4326),
  -- What the public may see: the boundary itself, or a 500 m circle around a grid-snapped centroid.
  public_boundary extensions.geography (Polygon, 4326),
  public_centroid extensions.geography (Point, 4326),
  price_per_m2 double precision generated always as (price::double precision / nullif(area_m2, 0)) stored,
  verified_at timestamptz,
  rejection_reason text check (char_length(rejection_reason) <= 500),
  -- A demo visitor's own listings: invisible to everybody else.
  sandbox boolean not null default false,
  -- Carries the "Demo listing" label.
  is_demo boolean not null default false,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint complete_unless_draft check (
    status = 'draft' or (boundary is not null and char_length(title) >= 5 and land_use is not null and price is not null)
  )
);
create index listings_boundary_gix on public.listings using gist (boundary);
-- Searches run against the public shape, so a drawn search area can never probe a hidden boundary.
create index listings_public_geom_gix on public.listings using gist ((public_boundary::extensions.geometry));
create index listings_owner_idx on public.listings (owner);
create index listings_public_centroid_gix on public.listings using gist (public_centroid);

-- Geometry rules: one closed ring that does not cross itself, between 100 m² and 10,000 ha.
create function public.listings_geometry() returns trigger
language plpgsql set search_path = public, extensions, pg_temp as $$
declare
  g geometry;
begin
  if new.boundary is null then
    new.area_m2 := null;
    new.perimeter_m := null;
    new.centroid := null;
    new.public_boundary := null;
    new.public_centroid := null;
    return new;
  end if;
  g := new.boundary::geometry;
  if not st_isvalid(g) or st_numinteriorrings(g) > 0 then
    raise exception 'boundary_invalid';
  end if;
  new.area_m2 := st_area(new.boundary);
  if new.area_m2 < 100 or new.area_m2 > 100000000 then
    raise exception 'boundary_area';
  end if;
  new.perimeter_m := st_perimeter(new.boundary);
  new.centroid := st_centroid(g)::geography;
  if new.location_visibility = 'exact' then
    new.public_boundary := new.boundary;
    new.public_centroid := new.centroid;
  else
    -- The grid (about 500 m) is finer than the circle, so the plot is always somewhere inside it.
    new.public_centroid := st_snaptogrid(new.centroid::geometry, 0.005)::geography;
    new.public_boundary := st_buffer(new.public_centroid, 500);
  end if;
  return new;
end $$;
create trigger listings_geometry before insert or update of boundary, location_visibility on public.listings
  for each row execute function public.listings_geometry();

alter table public.listings enable row level security;
create policy "owners and admins read listings" on public.listings
  for select to authenticated using (owner = (select auth.uid()) or public.is_admin());
create policy "owners delete their listings" on public.listings
  for delete to authenticated using (owner = (select auth.uid()));
-- No insert or update privilege: writes go through save_listing() and the status functions.
revoke all on public.listings from anon, authenticated;
grant select, delete on public.listings to authenticated;

create table public.listing_photos (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  -- Path in the public "listing-photos" bucket: {owner}/{listing}/{file}
  path text not null unique,
  position integer not null default 0,
  width integer not null check (width between 1 and 10000),
  height integer not null check (height between 1 and 10000),
  created_at timestamptz not null default now()
);
create index listing_photos_listing_idx on public.listing_photos (listing_id, position);
alter table public.listing_photos enable row level security;

create function public.owns_listing(p_listing uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.listings where id = p_listing and owner = (select auth.uid()))
$$;

create policy "owners and admins read photo rows" on public.listing_photos
  for select to authenticated using (public.owns_listing(listing_id) or public.is_admin());
create policy "owners add photos" on public.listing_photos
  for insert to authenticated with check (
    public.owns_listing(listing_id) and path like (select auth.uid())::text || '/' || listing_id::text || '/%'
  );
create policy "owners reorder photos" on public.listing_photos
  for update to authenticated using (public.owns_listing(listing_id)) with check (public.owns_listing(listing_id));
create policy "owners remove photos" on public.listing_photos
  for delete to authenticated using (public.owns_listing(listing_id));
revoke all on public.listing_photos from anon, authenticated;
grant select, insert, delete on public.listing_photos to authenticated;
grant update (position) on public.listing_photos to authenticated;

-- Who may see a listing at all.
create function public.listing_visible(l public.listings) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(l.owner = (select auth.uid()), false)
      or public.is_admin()
      or (l.status in ('published', 'sold') and not l.sandbox)
$$;

-- Who may see the true boundary of an "approximate" listing. Phase 5 adds buyers the seller has approved.
create function public.can_see_boundary(l public.listings) returns boolean
language sql stable security definer set search_path = '' as $$
  -- coalesce: a visitor without an account has no uid, and null must mean no.
  select l.location_visibility = 'exact' or coalesce(l.owner = (select auth.uid()), false) or public.is_admin()
$$;

-- The card of a listing as the public may see it. Never contains the true boundary of an approximate listing.
create function public.listing_card(l public.listings) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'id', l.id,
    'title', l.title,
    'place', l.place,
    'price', l.price,
    'area_m2', round(l.area_m2::numeric, 1),
    'price_per_m2', round(l.price_per_m2::numeric, 2),
    'land_use', l.land_use,
    'access', l.access,
    'water', l.water,
    'power', l.power,
    'approximate', l.location_visibility = 'approximate',
    'verified', l.verified_at is not null,
    'is_demo', l.is_demo,
    'status', l.status,
    'published_at', l.published_at,
    'lng', round(st_x(l.public_centroid::geometry)::numeric, 6),
    'lat', round(st_y(l.public_centroid::geometry)::numeric, 6),
    -- A light outline of the public shape, for the small site plan on every card.
    'shape', st_asgeojson(st_simplifypreservetopology(l.public_boundary::geometry, 0.00002), 5)::jsonb,
    'photo', (select p.path from public.listing_photos p where p.listing_id = l.id order by p.position, p.created_at limit 1)
  )
$$;

-- Shared by the two search functions. `p_shape` is a WGS84 geometry.
create function public.plots_matching(p_shape extensions.geometry, p_zoom double precision, p_filters jsonb) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with f as (
    select
      (p_filters ->> 'price_min')::numeric as price_min,
      (p_filters ->> 'price_max')::numeric as price_max,
      (p_filters ->> 'area_min')::double precision as area_min,
      (p_filters ->> 'area_max')::double precision as area_max,
      (p_filters ->> 'ppm_min')::double precision as ppm_min,
      (p_filters ->> 'ppm_max')::double precision as ppm_max,
      case when jsonb_typeof(p_filters -> 'land_use') = 'array' and jsonb_array_length(p_filters -> 'land_use') > 0
           then array(select jsonb_array_elements_text(p_filters -> 'land_use')) end as land_use,
      coalesce((p_filters ->> 'road')::boolean, false) as road,
      coalesce((p_filters ->> 'water')::boolean, false) as water,
      coalesce((p_filters ->> 'power')::boolean, false) as power,
      -- About one screen pixel at this zoom, in degrees.
      360.0 / (512 * power(2, least(greatest(coalesce(p_zoom, 12), 0), 22))) as tolerance
  ),
  hits as (
    select l, f.tolerance, count(*) over () as total
    from public.listings l, f
    where l.status = 'published'
      and (not l.sandbox or l.owner = (select auth.uid()))
      and l.public_boundary::geometry && p_shape
      and st_intersects(l.public_boundary::geometry, p_shape)
      and (f.price_min is null or l.price >= f.price_min)
      and (f.price_max is null or l.price <= f.price_max)
      and (f.area_min is null or l.area_m2 >= f.area_min)
      and (f.area_max is null or l.area_m2 <= f.area_max)
      and (f.ppm_min is null or l.price_per_m2 >= f.ppm_min)
      and (f.ppm_max is null or l.price_per_m2 <= f.ppm_max)
      and (f.land_use is null or l.land_use::text = any (f.land_use))
      and (not f.road or l.access <> 'none')
      and (not f.water or l.water)
      and (not f.power or l.power)
    order by l.published_at desc nulls last, l.id
    limit 500
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'total', coalesce(max(total), 0),
    'features', coalesce(jsonb_agg(jsonb_build_object(
      'type', 'Feature',
      'id', (l).id,
      -- Simplified when zoomed out. Always the public shape.
      'geometry', st_asgeojson(st_simplifypreservetopology((l).public_boundary::geometry, tolerance), 6)::jsonb,
      'properties', public.listing_card(l) - 'shape'
    ) order by (l).published_at desc nulls last, (l).id), '[]'::jsonb)
  )
  from hits
$$;

-- Plots in a bounding box, with filters. GeoJSON out, capped at 500 features.
create function public.plots_in_bbox(
  p_west double precision, p_south double precision, p_east double precision, p_north double precision,
  p_zoom double precision default 12, p_filters jsonb default '{}'
) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select public.plots_matching(
    st_makeenvelope(greatest(p_west, -180), greatest(p_south, -90), least(p_east, 180), least(p_north, 90), 4326),
    p_zoom, coalesce(p_filters, '{}'))
$$;

-- Plots intersecting an area the visitor drew (a GeoJSON polygon).
create function public.plots_in_area(p_area jsonb, p_zoom double precision default 12, p_filters jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare
  g geometry;
begin
  begin
    g := st_setsrid(st_geomfromgeojson(p_area::text), 4326);
  exception when others then
    raise exception 'area_invalid';
  end;
  if g is null or geometrytype(g) <> 'POLYGON' or not st_isvalid(g) then
    raise exception 'area_invalid';
  end if;
  return public.plots_matching(g, p_zoom, coalesce(p_filters, '{}'));
end $$;

-- One plot for its page. The true boundary only for the owner, an admin, or (from phase 5) an approved buyer.
create function public.get_plot(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select public.listing_card(l) || jsonb_build_object(
    'description', l.description,
    'perimeter_m', round(l.perimeter_m::numeric, 1),
    'exact_shown', public.can_see_boundary(l),
    'geometry', st_asgeojson(case when public.can_see_boundary(l) then l.boundary else l.public_boundary end, 7)::jsonb,
    'is_owner', coalesce(l.owner = (select auth.uid()), false),
    'seller_name', (select p.display_name from public.profiles p where p.id = l.owner),
    'rejection_reason', case when l.owner = (select auth.uid()) or public.is_admin() then l.rejection_reason end,
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'width', p.width, 'height', p.height) order by p.position, p.created_at)
      from public.listing_photos p where p.listing_id = l.id), '[]'::jsonb)
  )
  from public.listings l
  where l.id = p_id and public.listing_visible(l)
$$;

-- Similar plots within a radius, and how this plot's price per m² compares with the same land use nearby.
-- Distances use the public centroids, so they reveal nothing about a hidden location.
create function public.similar_plots(p_id uuid, p_radius_m integer default 10000) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with me as (
    select l.* from public.listings l where l.id = p_id and public.listing_visible(l)
  ),
  near as (
    select l, st_distance(l.public_centroid, me.public_centroid) as distance_m, l.land_use = me.land_use as same_use
    from public.listings l, me
    where l.id <> me.id
      and l.status = 'published'
      and (not l.sandbox or l.owner = (select auth.uid()))
      and st_dwithin(l.public_centroid, me.public_centroid, least(greatest(p_radius_m, 100), 50000))
  )
  select jsonb_build_object(
    'plots', coalesce((
      select jsonb_agg(card order by same_use desc, distance_m)
      from (
        select public.listing_card(l) || jsonb_build_object('distance_m', round(distance_m::numeric, -2)) as card, same_use, distance_m
        from near order by same_use desc, distance_m limit 6
      ) nearest), '[]'::jsonb),
    'context', (
      select jsonb_build_object(
        'count', count(*),
        'median_ppm', round((percentile_cont(0.5) within group (order by (l).price_per_m2))::numeric, 2),
        'min_ppm', round(min((l).price_per_m2)::numeric, 2),
        'max_ppm', round(max((l).price_per_m2)::numeric, 2))
      from near where same_use)
  )
  from me
$$;

-- Create or change a draft. The boundary arrives as GeoJSON; area, perimeter and centroid are recomputed here.
create function public.save_listing(p_id uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles;
  v_id uuid := p_id;
  g geometry;
begin
  select * into v_profile from public.profiles where id = v_uid;
  if v_profile.role is null or v_profile.role = 'buyer' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.listings (owner, sandbox, is_demo) values (v_uid, v_profile.is_demo, v_profile.is_demo) returning id into v_id;
  elsif not exists (select 1 from public.listings where id = v_id and owner = v_uid and status in ('draft', 'rejected')) then
    raise exception 'not_editable' using errcode = '42501';
  end if;

  if p ? 'boundary' and jsonb_typeof(p -> 'boundary') <> 'null' then
    begin
      g := st_setsrid(st_geomfromgeojson((p -> 'boundary')::text), 4326);
    exception when others then
      raise exception 'boundary_invalid';
    end;
    if g is null or geometrytype(g) <> 'POLYGON' or not st_isvalid(g)
       or st_xmin(g) < -180 or st_xmax(g) > 180 or st_ymin(g) < -90 or st_ymax(g) > 90 then
      raise exception 'boundary_invalid';
    end if;
  end if;

  update public.listings l set
    title = case when p ? 'title' then btrim(p ->> 'title') else l.title end,
    description = case when p ? 'description' then btrim(p ->> 'description') else l.description end,
    place = case when p ? 'place' then btrim(p ->> 'place') else l.place end,
    land_use = case when p ? 'land_use' then (p ->> 'land_use')::public.land_use else l.land_use end,
    price = case when p ? 'price' then (p ->> 'price')::numeric else l.price end,
    location_visibility = case when p ? 'location_visibility' then (p ->> 'location_visibility')::public.location_visibility else l.location_visibility end,
    access = case when p ? 'access' then (p ->> 'access')::public.road_access else l.access end,
    water = case when p ? 'water' then (p ->> 'water')::boolean else l.water end,
    power = case when p ? 'power' then (p ->> 'power')::boolean else l.power end,
    boundary = case when p ? 'boundary' then g::geography else l.boundary end,
    status = 'draft',
    updated_at = now()
  where l.id = v_id;
  return v_id;
end $$;

-- Draft → in review. Says what is missing instead of failing on a constraint.
create function public.submit_listing(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  l public.listings;
begin
  select * into l from public.listings where id = p_id and owner = (select auth.uid()) and status in ('draft', 'rejected');
  if l.id is null then
    raise exception 'not_editable' using errcode = '42501';
  end if;
  if l.boundary is null or char_length(l.title) < 5 or l.land_use is null or l.price is null then
    raise exception 'incomplete';
  end if;
  update public.listings set status = 'in_review', rejection_reason = null, updated_at = now() where id = p_id;
end $$;

-- Sellers: mark as sold, put back on sale, or withdraw to edit.
create function public.set_listing_status(p_id uuid, p_status public.listing_status) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_from public.listing_status;
begin
  select status into v_from from public.listings where id = p_id and owner = (select auth.uid());
  if not coalesce((v_from, p_status) in (('published', 'sold'), ('sold', 'published'), ('published', 'draft'), ('in_review', 'draft'), ('rejected', 'draft')), false) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.listings set status = p_status, updated_at = now() where id = p_id;
end $$;

-- Admins: approve or reject a listing that is in review.
create function public.review_listing(p_id uuid, p_approve boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not p_approve and coalesce(btrim(p_reason), '') = '' then
    raise exception 'reason_required';
  end if;
  update public.listings set
    status = case when p_approve then 'published' else 'rejected' end::public.listing_status,
    published_at = case when p_approve then now() else published_at end,
    rejection_reason = case when p_approve then null else left(btrim(p_reason), 500) end,
    updated_at = now()
  where id = p_id and status = 'in_review' and not sandbox;
  if not found then
    raise exception 'not_in_review';
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, meta)
  values ((select auth.uid()), case when p_approve then 'listing.approve' else 'listing.reject' end, 'listing', p_id,
          jsonb_strip_nulls(jsonb_build_object('reason', p_reason)));
end $$;

-- Admins: grant or remove the Verified badge after checking the ownership document.
create function public.set_verified(p_id uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.listings set verified_at = case when p_verified then now() end where id = p_id and not sandbox;
  if not found then
    raise exception 'not_found';
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id)
  values ((select auth.uid()), case when p_verified then 'listing.verify' else 'listing.unverify' end, 'listing', p_id);
end $$;

-- Demo sellers approve their own sandbox listing, so the whole flow can be tried. Nobody else ever sees it.
create function public.demo_approve(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.listings set status = 'published', published_at = now(), updated_at = now()
  where id = p_id and owner = (select auth.uid()) and sandbox and status = 'in_review';
  if not found then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end $$;

-- Helpers are internal. Search and plot functions are public; the rest need an account.
revoke execute on function
  public.listings_geometry(), public.owns_listing(uuid), public.listing_visible(public.listings), public.can_see_boundary(public.listings),
  public.listing_card(public.listings), public.plots_matching(extensions.geometry, double precision, jsonb)
  from public, anon, authenticated;
grant execute on function public.owns_listing(uuid) to authenticated;
revoke execute on function
  public.save_listing(uuid, jsonb), public.submit_listing(uuid), public.set_listing_status(uuid, public.listing_status),
  public.review_listing(uuid, boolean, text), public.set_verified(uuid, boolean), public.demo_approve(uuid)
  from public, anon;
grant execute on function
  public.save_listing(uuid, jsonb), public.submit_listing(uuid), public.set_listing_status(uuid, public.listing_status),
  public.review_listing(uuid, boolean, text), public.set_verified(uuid, boolean), public.demo_approve(uuid)
  to authenticated;
grant execute on function
  public.plots_in_bbox(double precision, double precision, double precision, double precision, double precision, jsonb),
  public.plots_in_area(jsonb, double precision, jsonb), public.get_plot(uuid), public.similar_plots(uuid, integer)
  to anon, authenticated;

-- Photos are public files; a listing's own folder is writable only by its owner.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', true, 2097152, array['image/jpeg', 'image/webp'])
on conflict (id) do nothing;
create policy "owners upload listing photos" on storage.objects
  for insert to authenticated with check (bucket_id = 'listing-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owners delete listing photos" on storage.objects
  for delete to authenticated using (bucket_id = 'listing-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
