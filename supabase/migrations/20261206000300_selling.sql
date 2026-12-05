-- Phase 4: what a seller and a reviewer need. Own listings, private ownership documents, reports.

-- A seller's own listings, the latest change first. A draft may still lack a boundary, a title or a price.
create function public.my_listings() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(jsonb_agg(
    public.listing_card(l) || jsonb_build_object('updated_at', l.updated_at, 'rejection_reason', l.rejection_reason, 'sandbox', l.sandbox)
    order by l.updated_at desc), '[]'::jsonb)
  from public.listings l
  where l.owner = (select auth.uid())
$$;

-- Deleting an object through the storage API reads it first, so owners need to see their own files.
create policy "owners read their listing photos" on storage.objects
  for select to authenticated using (bucket_id = 'listing-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── Ownership documents ───────────────────────────────────────────────────────
-- Seen by the seller and by reviewers only. The files sit in a private bucket and are opened
-- through signed links that expire after a minute.
create table public.listing_documents (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  -- Path in the private "listing-documents" bucket: {owner}/{listing}/{file}
  path text not null unique,
  name text not null check (char_length(name) between 1 and 200),
  created_at timestamptz not null default now()
);
create index listing_documents_listing_idx on public.listing_documents (listing_id);
alter table public.listing_documents enable row level security;
create policy "owners and admins read document rows" on public.listing_documents
  for select to authenticated using (public.owns_listing(listing_id) or public.is_admin());
create policy "owners add documents" on public.listing_documents
  for insert to authenticated with check (
    public.owns_listing(listing_id) and path like (select auth.uid())::text || '/' || listing_id::text || '/%'
  );
create policy "owners remove documents" on public.listing_documents
  for delete to authenticated using (public.owns_listing(listing_id));
revoke all on public.listing_documents from anon, authenticated;
grant select, insert, delete on public.listing_documents to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-documents', 'listing-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy "owners upload ownership documents" on storage.objects
  for insert to authenticated with check (bucket_id = 'listing-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owners and admins read ownership documents" on storage.objects
  for select to authenticated using (
    bucket_id = 'listing-documents' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin())
  );
create policy "owners delete ownership documents" on storage.objects
  for delete to authenticated using (bucket_id = 'listing-documents' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── Review ────────────────────────────────────────────────────────────────────
-- What a reviewer works through: listings waiting for review, or published listings that came with
-- an ownership document (for the Verified badge). Always the true boundary; never a sandbox listing.
-- shortcut: the 200 oldest only, add paging when a queue can grow beyond that.
create function public.admin_listings(p_status public.listing_status default 'in_review') returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
begin
  if not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(item order by updated_at), '[]'::jsonb)
    from (
      select l.updated_at,
        public.listing_card(l) || jsonb_build_object(
          'description', l.description,
          'updated_at', l.updated_at,
          'perimeter_m', round(l.perimeter_m::numeric, 1),
          'seller_name', (select p.display_name from public.profiles p where p.id = l.owner),
          'geometry', st_asgeojson(l.boundary, 7)::jsonb,
          'documents', coalesce((
            select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'path', d.path) order by d.created_at)
            from public.listing_documents d where d.listing_id = l.id), '[]'::jsonb)
        ) as item
      from public.listings l
      where l.status = p_status and not l.sandbox
        and (p_status = 'in_review' or exists (select 1 from public.listing_documents d where d.listing_id = l.id))
      order by l.updated_at
      limit 200
    ) queue
  );
end $$;

-- Admins: take a published listing off the site, with a reason the seller can read.
create function public.take_down_listing(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'reason_required';
  end if;
  update public.listings set status = 'rejected', rejection_reason = left(btrim(p_reason), 500), verified_at = null, updated_at = now()
  where id = p_id and status = 'published' and not sandbox;
  if not found then
    raise exception 'not_found';
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, meta)
  values ((select auth.uid()), 'listing.take_down', 'listing', p_id, jsonb_build_object('reason', p_reason));
end $$;

-- ── Reports ───────────────────────────────────────────────────────────────────
create type public.report_reason as enum ('not_owner', 'wrong_details', 'scam', 'duplicate', 'other');

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  reporter uuid not null references auth.users (id) on delete cascade,
  reason public.report_reason not null,
  details text not null default '' check (char_length(details) <= 1000),
  -- A demo visitor's report stays in their sandbox: reviewers never see it.
  sandbox boolean not null default false,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null,
  unique (listing_id, reporter)
);
create index reports_open_idx on public.reports (created_at) where resolved_at is null;
alter table public.reports enable row level security;
create policy "reporters read their own reports, admins read all" on public.reports
  for select to authenticated using (reporter = (select auth.uid()) or (public.is_admin() and not sandbox));
revoke all on public.reports from anon, authenticated;
grant select on public.reports to authenticated;

-- One report per person and listing; reporting again replaces the earlier one.
create function public.report_listing(p_id uuid, p_reason public.report_reason, p_details text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  l public.listings;
begin
  select * into l from public.listings where id = p_id;
  if v_uid is null or l.id is null or not public.listing_visible(l) or l.owner = v_uid then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  insert into public.reports (listing_id, reporter, reason, details, sandbox)
  values (p_id, v_uid, p_reason, left(btrim(coalesce(p_details, '')), 1000),
          coalesce((select p.is_demo from public.profiles p where p.id = v_uid), false))
  on conflict (listing_id, reporter) do update
    set reason = excluded.reason, details = excluded.details, created_at = now(), resolved_at = null, resolved_by = null;
end $$;

create function public.admin_reports() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'reason', r.reason, 'details', r.details, 'created_at', r.created_at,
      'listing_id', l.id, 'listing_title', l.title, 'listing_status', l.status,
      'reporter_name', (select p.display_name from public.profiles p where p.id = r.reporter)
    ) order by r.created_at), '[]'::jsonb)
    from public.reports r join public.listings l on l.id = r.listing_id
    where r.resolved_at is null and not r.sandbox
  );
end $$;

create function public.resolve_report(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.reports set resolved_at = now(), resolved_by = (select auth.uid()) where id = p_id and resolved_at is null and not sandbox;
  if not found then
    raise exception 'not_found';
  end if;
  insert into public.audit_log (actor_id, action, entity, entity_id) values ((select auth.uid()), 'report.resolve', 'report', p_id);
end $$;

revoke execute on function
  public.my_listings(), public.admin_listings(public.listing_status), public.take_down_listing(uuid, text),
  public.report_listing(uuid, public.report_reason, text), public.admin_reports(), public.resolve_report(uuid)
  from public, anon;
grant execute on function
  public.my_listings(), public.admin_listings(public.listing_status), public.take_down_listing(uuid, text),
  public.report_listing(uuid, public.report_reason, text), public.admin_reports(), public.resolve_report(uuid)
  to authenticated;
