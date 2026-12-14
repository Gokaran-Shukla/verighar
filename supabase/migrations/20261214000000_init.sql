-- VeriGhar database: accounts, listings, verification documents, visit requests, fraud reports, audit trail.
-- Security model:
--   * Row-level security on every table. Nobody sees a row unless a policy below allows it.
--   * Members can never set their own role, a listing's status or its badge: only staff, through review functions that are logged.
--   * The public sees live listings through listings_public, which leaves out the private address and owner id.
--   * Property documents live in a private storage bucket, readable only by the uploader and staff.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- types
create type public.user_role      as enum ('member', 'verifier', 'admin');
create type public.kyc_status     as enum ('none', 'pending', 'verified', 'failed');
create type public.listing_mode   as enum ('rent', 'sale');
create type public.property_type  as enum ('flat', 'house', 'plot', 'pg', 'shop');
create type public.listing_status as enum ('pending', 'live', 'rejected', 'closed');
create type public.badge_level    as enum ('basic', 'owner', 'site');
create type public.lister_kind    as enum ('owner', 'agent');
create type public.doc_kind       as enum ('deed', 'tax', 'bill', 'owner_consent');
create type public.visit_status   as enum ('sent', 'accepted', 'declined', 'cancelled');
create type public.report_reason  as enum ('money', 'fake', 'owner', 'taken', 'other');
create type public.report_status  as enum ('open', 'reviewing', 'closed');

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text check (full_name is null or char_length(btrim(full_name)) between 2 and 60),
  phone       text unique,
  role        public.user_role  not null default 'member',
  kyc         public.kyc_status not null default 'none',
  rera_number text check (rera_number is null or rera_number ~ '^UPRERA[A-Z0-9]{4,24}$'),
  created_at  timestamptz not null default now()
);

-- A profile is created automatically for every new login.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, phone) values (new.id, new.phone) on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('verifier', 'admin'));
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- ---------------------------------------------------------------- listings
create table public.listings (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  mode         public.listing_mode  not null,
  type         public.property_type not null,
  bhk          smallint check (bhk between 0 and 10),
  locality     text not null check (char_length(btrim(locality)) between 2 and 60),
  area         text check (area is null or char_length(area) <= 80),
  address      text not null check (char_length(btrim(address)) between 5 and 160),
  pincode      text not null check (pincode ~ '^22[0-9]{4}$'),
  size_sqft    integer not null check (size_sqft between 50 and 100000),
  price        bigint  not null,
  deposit      bigint check (deposit is null or deposit between 0 and 10000000),
  furnishing   text check (furnishing is null or char_length(furnishing) <= 40),
  description  text check (description is null or char_length(description) <= 800),
  lister       public.lister_kind not null default 'owner',
  rera_number  text,
  status       public.listing_status not null default 'pending',
  badge        public.badge_level    not null default 'basic',
  checks       jsonb not null default '{}'::jsonb,
  site_visit   date,
  reject_reason text check (reject_reason is null or char_length(reject_reason) <= 300),
  reviewed_by  uuid references public.profiles (id),
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint price_in_range check (
    (mode = 'rent' and price between 1000 and 1000000) or
    (mode = 'sale' and price between 100000 and 1000000000)),
  constraint agent_has_rera check (lister = 'owner' or coalesce(rera_number ~ '^UPRERA[A-Z0-9]{4,24}$', false)),
  constraint site_badge_has_visit check (badge <> 'site' or site_visit is not null)
);

create index listings_live_idx on public.listings (mode, status, created_at desc);
create index listings_owner_idx on public.listings (owner_id);

create function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

create trigger listings_touch before update on public.listings
  for each row execute function public.touch_updated_at();

-- An owner can have at most 10 listings waiting for review (stops spam).
create function public.limit_pending_listings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.listings where owner_id = new.owner_id and status = 'pending') >= 10 then
    raise exception 'Too many listings waiting for review' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger listings_limit before insert on public.listings
  for each row execute function public.limit_pending_listings();

-- What the public sees: live listings only, no private address, no owner id.
create view public.listings_public with (security_barrier = true) as
  select id, mode, type, bhk, locality, area, size_sqft, price, deposit, furnishing, description,
         lister, badge, checks, site_visit, created_at
  from public.listings
  where status = 'live';

-- ---------------------------------------------------------------- documents
create table public.listing_documents (
  id           uuid primary key default gen_random_uuid(),
  listing_id   uuid not null references public.listings (id) on delete cascade,
  kind         public.doc_kind not null,
  storage_path text not null check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[a-z_]+\.(pdf|jpg|png)$'),
  uploaded_by  uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now(),
  unique (listing_id, kind)
);

-- ---------------------------------------------------------------- visit requests
create table public.visit_requests (
  id           uuid primary key default gen_random_uuid(),
  listing_id   uuid not null references public.listings (id) on delete cascade,
  requester_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  visit_date   date not null,
  message      text check (message is null or char_length(message) <= 500),
  status       public.visit_status not null default 'sent',
  created_at   timestamptz not null default now(),
  constraint visit_date_window check (visit_date between (created_at at time zone 'Asia/Kolkata')::date and (created_at at time zone 'Asia/Kolkata')::date + 60)
);

create index visit_requests_listing_idx on public.visit_requests (listing_id);

-- No more than 20 visit requests per person per day.
create function public.limit_visit_requests() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.visit_requests
      where requester_id = new.requester_id and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Daily visit request limit reached' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger visit_requests_limit before insert on public.visit_requests
  for each row execute function public.limit_visit_requests();

-- ---------------------------------------------------------------- fraud reports
create table public.reports (
  id            uuid primary key default gen_random_uuid(),
  listing_id    uuid references public.listings (id) on delete set null,
  reporter_id   uuid default auth.uid() references public.profiles (id) on delete set null,
  reason        public.report_reason not null default 'other',
  details       text check (details is null or char_length(details) <= 1500),
  contact_phone text check (contact_phone is null or contact_phone ~ '^[6-9][0-9]{9}$'),
  status        public.report_status not null default 'open',
  created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------- audit trail
create table public.audit_events (
  id        bigint generated always as identity primary key,
  actor     uuid,
  action    text not null,
  entity    text not null,
  entity_id uuid,
  detail    jsonb not null default '{}'::jsonb,
  at        timestamptz not null default now()
);

-- ---------------------------------------------------------------- row-level security
alter table public.profiles          enable row level security;
alter table public.listings          enable row level security;
alter table public.listing_documents enable row level security;
alter table public.visit_requests    enable row level security;
alter table public.reports           enable row level security;
alter table public.audit_events      enable row level security;

-- Start from nothing, then grant exactly what each role needs.
revoke all on public.profiles, public.listings, public.listing_documents, public.visit_requests,
              public.reports, public.audit_events from anon, authenticated;
revoke all on public.listings_public from anon, authenticated;

grant select on public.listings_public to anon, authenticated;

-- profiles
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_staff());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- listings: owners create and read their own; status, badge and checks are staff-only (not granted).
grant select on public.listings to authenticated;
grant insert (id, mode, type, bhk, locality, area, address, pincode, size_sqft, price, deposit, furnishing,
              description, lister, rera_number) on public.listings to authenticated;
grant update (price, deposit, furnishing, description) on public.listings to authenticated;
create policy listings_read on public.listings for select to authenticated
  using (owner_id = auth.uid() or public.is_staff());
create policy listings_insert on public.listings for insert to authenticated
  with check (owner_id = auth.uid() and status = 'pending' and badge = 'basic');
create policy listings_update_own on public.listings for update to authenticated
  using (owner_id = auth.uid() and status in ('pending', 'live'))
  with check (owner_id = auth.uid());

-- documents: uploader adds them to their own pending listing; uploader and staff can read.
grant select, insert (listing_id, kind, storage_path) on public.listing_documents to authenticated;
create policy docs_insert on public.listing_documents for insert to authenticated
  with check (
    uploaded_by = auth.uid()
    and split_part(storage_path, '/', 1) = auth.uid()::text
    and split_part(storage_path, '/', 2) = listing_id::text
    and exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = auth.uid() and l.status = 'pending'));
create policy docs_read on public.listing_documents for select to authenticated
  using (uploaded_by = auth.uid() or public.is_staff());

-- visit requests: only for live listings you don't own; requester and listing owner can see them.
-- (Tenants can't read other people's rows in listings, so the check runs as a trusted function.)
create function public.can_request_visit(p_listing uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.listings l where l.id = p_listing and l.status = 'live' and l.owner_id <> auth.uid());
$$;

grant select, insert (listing_id, visit_date, message) on public.visit_requests to authenticated;
grant update (status) on public.visit_requests to authenticated;
create policy visits_insert on public.visit_requests for insert to authenticated
  with check (
    requester_id = auth.uid() and public.can_request_visit(listing_id));
create policy visits_read on public.visit_requests for select to authenticated
  using (requester_id = auth.uid()
         or exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = auth.uid())
         or public.is_staff());
create policy visits_update on public.visit_requests for update to authenticated
  using (requester_id = auth.uid()
         or exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = auth.uid()))
  with check (
    (requester_id = auth.uid() and status = 'cancelled')
    or (exists (select 1 from public.listings l where l.id = listing_id and l.owner_id = auth.uid()) and status in ('accepted', 'declined')));

-- Phone numbers stay hidden until the owner accepts a visit; then each side can see the other's name and number.
create function public.visit_contact(p_request uuid) returns table (name text, phone text)
language sql stable security definer set search_path = '' as $$
  select p.full_name, p.phone
  from public.visit_requests v
  join public.listings l on l.id = v.listing_id
  join public.profiles p on p.id = case when l.owner_id = auth.uid() then v.requester_id else l.owner_id end
  where v.id = p_request and v.status = 'accepted' and (l.owner_id = auth.uid() or v.requester_id = auth.uid());
$$;
revoke all on function public.visit_contact from public, anon;
grant execute on function public.visit_contact to authenticated;

-- reports: anyone can file one, even without logging in; only staff read them.
grant insert (listing_id, reason, details, contact_phone) on public.reports to anon, authenticated;
grant select on public.reports to authenticated;
create policy reports_insert_anon on public.reports for insert to anon
  with check (reporter_id is null);
create policy reports_insert_auth on public.reports for insert to authenticated
  with check (reporter_id = auth.uid());
create policy reports_read on public.reports for select to authenticated
  using (public.is_staff());

-- audit: staff can read; written only by the functions below.
grant select on public.audit_events to authenticated;
create policy audit_read on public.audit_events for select to authenticated using (public.is_staff());

-- ---------------------------------------------------------------- staff functions (logged)
create function public.review_listing(
  p_listing uuid, p_decision text, p_badge public.badge_level default 'owner',
  p_checks jsonb default '{}'::jsonb, p_site_visit date default null, p_reason text default null)
returns public.listings
language plpgsql security definer set search_path = '' as $$
declare
  result public.listings;
begin
  if not public.is_staff() then
    raise exception 'Only VeriGhar staff can review listings' using errcode = '42501';
  end if;
  if p_decision not in ('approve', 'reject') then
    raise exception 'Decision must be approve or reject' using errcode = '22023';
  end if;
  if p_decision = 'approve' and p_badge in ('owner', 'site')
     and not (coalesce((p_checks->>'kyc')::boolean, false) and coalesce((p_checks->>'deed')::boolean, false)) then
    raise exception 'Verified badges need the ID and ownership checks to pass' using errcode = '22023';
  end if;
  if p_decision = 'reject' and coalesce(btrim(p_reason), '') = '' then
    raise exception 'Give a reason when rejecting' using errcode = '22023';
  end if;

  update public.listings set
    status        = case when p_decision = 'approve' then 'live'::public.listing_status else 'rejected'::public.listing_status end,
    badge         = case when p_decision = 'approve' then p_badge else badge end,
    checks        = case when p_decision = 'approve' then p_checks else checks end,
    site_visit    = case when p_decision = 'approve' then p_site_visit else site_visit end,
    reject_reason = case when p_decision = 'reject' then left(p_reason, 300) else null end,
    reviewed_by   = auth.uid(),
    reviewed_at   = now()
  where id = p_listing and status in ('pending', 'live', 'rejected')
  returning * into result;

  if result.id is null then
    raise exception 'Listing not found or already closed' using errcode = 'P0002';
  end if;

  insert into public.audit_events (actor, action, entity, entity_id, detail)
  values (auth.uid(), 'listing.' || p_decision, 'listing', p_listing,
          jsonb_build_object('badge', p_badge, 'checks', p_checks, 'reason', p_reason));
  return result;
end $$;

-- Owner closes their listing once rented or sold.
create function public.close_listing(p_listing uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.listings set status = 'closed'
  where id = p_listing and owner_id = auth.uid() and status in ('pending', 'live');
  if not found then
    raise exception 'Listing not found' using errcode = 'P0002';
  end if;
  update public.visit_requests set status = 'cancelled' where listing_id = p_listing and status = 'sent';
  insert into public.audit_events (actor, action, entity, entity_id) values (auth.uid(), 'listing.close', 'listing', p_listing);
end $$;

create function public.set_report_status(p_report uuid, p_status public.report_status) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then
    raise exception 'Only VeriGhar staff can update reports' using errcode = '42501';
  end if;
  update public.reports set status = p_status where id = p_report;
  insert into public.audit_events (actor, action, entity, entity_id, detail)
  values (auth.uid(), 'report.status', 'report', p_report, jsonb_build_object('status', p_status));
end $$;

create function public.set_user_role(p_user uuid, p_role public.user_role) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can change roles' using errcode = '42501';
  end if;
  update public.profiles set role = p_role where id = p_user;
  insert into public.audit_events (actor, action, entity, entity_id, detail)
  values (auth.uid(), 'user.role', 'profile', p_user, jsonb_build_object('role', p_role));
end $$;

revoke all on function public.review_listing, public.close_listing, public.set_report_status, public.set_user_role from public, anon;
grant execute on function public.review_listing, public.close_listing, public.set_report_status, public.set_user_role to authenticated;
revoke all on function public.handle_new_user, public.limit_pending_listings, public.limit_visit_requests from public, anon, authenticated;

-- ---------------------------------------------------------------- private document storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- Files go in <user id>/<listing id>/<kind>.<ext>; each person can only write inside their own folder.
create policy documents_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy documents_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_staff()));
create policy documents_replace on storage.objects for update to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy documents_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and public.is_staff());
