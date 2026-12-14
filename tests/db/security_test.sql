-- Security tests for the VeriGhar database. Run after supabase_stubs.sql and the migration:
--   psql -v ON_ERROR_STOP=1 -f tests/db/supabase_stubs.sql -f supabase/migrations/*.sql -f tests/db/security_test.sql
-- Each block raises an error (and stops the run) if a rule can be broken.

\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = notice;

-- People: A = owner, B = tenant, S = verifier (staff), M = admin
insert into auth.users (id, phone) values
  ('11111111-1111-1111-1111-111111111111', '919800000001'),
  ('22222222-2222-2222-2222-222222222222', '919800000002'),
  ('33333333-3333-3333-3333-333333333333', '919800000003'),
  ('44444444-4444-4444-4444-444444444444', '919800000004');
update public.profiles set role = 'verifier' where id = '33333333-3333-3333-3333-333333333333';
update public.profiles set role = 'admin'    where id = '44444444-4444-4444-4444-444444444444';

do $$ begin
  if (select count(*) from public.profiles) <> 4 then raise exception 'FAIL: profiles not created on sign-up'; end if;
  raise notice 'PASS: a profile is created for every new login';
end $$;

-- ================================================================ owner A
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

do $$ declare lid uuid; begin
  insert into public.listings (mode, type, bhk, locality, address, pincode, size_sqft, price, lister)
  values ('rent', 'flat', 2, 'Gomti Nagar', 'B-12 Vibhuti Khand', '226010', 1050, 18000, 'owner')
  returning id into lid;
  perform set_config('test.listing', lid::text, false);
  if (select status from public.listings where id = lid) <> 'pending' then raise exception 'FAIL: new listing not pending'; end if;
  if (select badge from public.listings where id = lid) <> 'basic' then raise exception 'FAIL: new listing not basic'; end if;
  raise notice 'PASS: owner can post a listing; it starts pending with the Basic badge';
end $$;

do $$ declare ok boolean := false; begin
  begin
    insert into public.listings (mode, type, locality, address, pincode, size_sqft, price, status)
    values ('rent', 'flat', 'Aliganj', 'House 4 Sector K', '226024', 600, 9000, 'live');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: owner could publish their own listing'; end if;
  raise notice 'PASS: owner cannot make their own listing live';
end $$;

do $$ declare ok boolean := false; begin
  begin
    update public.listings set badge = 'site' where id = current_setting('test.listing')::uuid;
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: owner could give themselves a badge'; end if;
  raise notice 'PASS: owner cannot award themselves a badge';
end $$;

do $$ declare ok boolean := false; begin
  begin
    insert into public.listings (mode, type, locality, address, pincode, size_sqft, price)
    values ('rent', 'flat', 'Aliganj', 'House 4 Sector K', '226024', 600, 500);
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL: absurd rent accepted'; end if;
  raise notice 'PASS: prices outside sensible ranges are refused';
end $$;

do $$ declare ok boolean := false; begin
  begin
    insert into public.listings (mode, type, locality, address, pincode, size_sqft, price)
    values ('rent', 'flat', 'Connaught Place', 'Block A', '110001', 600, 9000);
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL: non-Lucknow PIN accepted'; end if;
  raise notice 'PASS: only Lucknow-area PIN codes are accepted';
end $$;

do $$ declare ok boolean := false; begin
  begin
    insert into public.listings (mode, type, locality, address, pincode, size_sqft, price, lister)
    values ('rent', 'flat', 'Aliganj', 'House 4 Sector K', '226024', 600, 9000, 'agent');
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL: agent listing without RERA accepted'; end if;
  raise notice 'PASS: agents must give a UP RERA number';
end $$;

-- documents: own folder, own pending listing
do $$ declare lid text := current_setting('test.listing'); begin
  insert into storage.objects (bucket_id, name) values ('documents', '11111111-1111-1111-1111-111111111111/' || lid || '/deed.pdf');
  insert into public.listing_documents (listing_id, kind, storage_path)
  values (lid::uuid, 'deed', '11111111-1111-1111-1111-111111111111/' || lid || '/deed.pdf');
  raise notice 'PASS: owner can upload documents for their own listing';
end $$;

do $$ declare ok boolean := false; begin
  begin
    insert into storage.objects (bucket_id, name) values ('documents', '22222222-2222-2222-2222-222222222222/x/deed.pdf');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: wrote into another user''s folder'; end if;
  raise notice 'PASS: nobody can write into another person''s document folder';
end $$;

-- ================================================================ public (not logged in)
reset role;
set role anon;
set request.jwt.claim.sub = '';

do $$ declare ok boolean := false; begin
  begin perform 1 from public.listings; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: anon can read the private listings table'; end if;
  if (select count(*) from public.listings_public) <> 0 then raise exception 'FAIL: pending listing visible to public'; end if;
  raise notice 'PASS: the public sees no pending listings and cannot read private details';
end $$;

do $$ begin
  insert into public.reports (reason, details) values ('money', 'Asked for UPI before visit');
  raise notice 'PASS: anyone can file a fraud report without logging in';
end $$;

do $$ declare ok boolean := false; begin
  begin perform 1 from public.reports; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: anon can read reports'; end if;
  raise notice 'PASS: the public cannot read fraud reports';
end $$;

-- ================================================================ tenant B
reset role;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';

do $$ begin
  if exists (select 1 from public.listings where id = current_setting('test.listing')::uuid) then
    raise exception 'FAIL: tenant can see another person''s pending listing';
  end if;
  if exists (select 1 from public.listing_documents) then raise exception 'FAIL: tenant can see documents'; end if;
  if exists (select 1 from storage.objects) then raise exception 'FAIL: tenant can see stored files'; end if;
  raise notice 'PASS: other users cannot see someone''s pending listing or documents';
end $$;

do $$ declare ok boolean := false; begin
  begin
    insert into public.visit_requests (listing_id, visit_date) values (current_setting('test.listing')::uuid, current_date + 2);
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: visit request on an unverified listing'; end if;
  raise notice 'PASS: visits can only be requested on live (verified) listings';
end $$;

do $$ declare ok boolean := false; begin
  begin perform public.review_listing(current_setting('test.listing')::uuid, 'approve', 'owner', '{"kyc":true,"deed":true}');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: non-staff approved a listing'; end if;
  raise notice 'PASS: only staff can approve listings';
end $$;

do $$ declare ok boolean := false; begin
  begin update public.profiles set role = 'admin' where id = auth.uid();
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: user promoted themselves'; end if;
  raise notice 'PASS: users cannot change their own role';
end $$;

-- ================================================================ staff S
reset role;
set role authenticated;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';

do $$ begin
  if (select count(*) from public.listing_documents) <> 1 then raise exception 'FAIL: staff cannot see documents'; end if;
  if (select count(*) from public.reports) <> 1 then raise exception 'FAIL: staff cannot see reports'; end if;
  raise notice 'PASS: staff can see documents and reports';
end $$;

do $$ declare ok boolean := false; begin
  begin perform public.review_listing(current_setting('test.listing')::uuid, 'approve', 'owner', '{"kyc":true}');
  exception when invalid_parameter_value then ok := true; end;
  if not ok then raise exception 'FAIL: Verified badge given without ownership check'; end if;
  raise notice 'PASS: a Verified badge needs both the ID and ownership checks';
end $$;

do $$ declare ok boolean := false; begin
  begin perform public.review_listing(current_setting('test.listing')::uuid, 'approve', 'site', '{"kyc":true,"deed":true}');
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL: Site Verified badge without a visit date'; end if;
  raise notice 'PASS: Site Verified needs a recorded visit date';
end $$;

do $$ begin
  perform public.review_listing(current_setting('test.listing')::uuid, 'approve', 'owner', '{"kyc":true,"deed":true,"tax":true}');
  if (select count(*) from public.audit_events where action = 'listing.approve') <> 1 then raise exception 'FAIL: approval not logged'; end if;
  raise notice 'PASS: staff approval makes the listing live and is written to the audit log';
end $$;

do $$ declare ok boolean := false; begin
  begin perform public.set_user_role('22222222-2222-2222-2222-222222222222', 'admin');
  exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'FAIL: verifier changed roles'; end if;
  raise notice 'PASS: only admins can change roles';
end $$;

-- ================================================================ public again
reset role;
set role anon;
set request.jwt.claim.sub = '';

do $$ declare r record; begin
  if (select count(*) from public.listings_public) <> 1 then raise exception 'FAIL: approved listing not public'; end if;
  select * into r from public.listings_public limit 1;
  if to_jsonb(r) ? 'address' or to_jsonb(r) ? 'owner_id' then raise exception 'FAIL: private fields exposed'; end if;
  raise notice 'PASS: approved listing is public without its address or owner id';
end $$;

-- ================================================================ tenant B again
reset role;
set role authenticated;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';

do $$ begin
  insert into public.visit_requests (listing_id, visit_date, message)
  values (current_setting('test.listing')::uuid, current_date + 3, 'Can I see it on Saturday?');
  raise notice 'PASS: tenant can request a visit on a live listing';
end $$;

do $$ begin
  if exists (select 1 from public.visit_contact((select id from public.visit_requests where message is not null))) then
    raise exception 'FAIL: owner phone visible before the visit was accepted';
  end if;
  raise notice 'PASS: phone numbers stay hidden until the owner accepts the visit';
end $$;

do $$ declare ok boolean := false; begin
  begin
    insert into public.visit_requests (listing_id, visit_date) values (current_setting('test.listing')::uuid, current_date + 90);
  exception when check_violation then ok := true; end;
  if not ok then raise exception 'FAIL: visit date 90 days out accepted'; end if;
  raise notice 'PASS: visit dates must be within 60 days';
end $$;

do $$ declare ok boolean := false; i int; begin
  begin
    for i in 1..25 loop
      insert into public.visit_requests (listing_id, visit_date) values (current_setting('test.listing')::uuid, current_date + 1);
    end loop;
  exception when raise_exception then ok := true; end;
  if not ok then raise exception 'FAIL: no daily limit on visit requests'; end if;
  raise notice 'PASS: visit requests are limited to 20 a day per person';
end $$;

-- ================================================================ owner A sees requests, closes listing
reset role;
set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';

do $$ declare n int; begin
  select count(*) into n from public.visit_requests;
  if n < 1 then raise exception 'FAIL: owner cannot see visit requests'; end if;
  update public.visit_requests set status = 'accepted' where message is not null;
  if (select phone from public.visit_contact((select id from public.visit_requests where message is not null))) <> '919800000002' then
    raise exception 'FAIL: owner cannot see the tenant''s number after accepting';
  end if;
  perform public.close_listing(current_setting('test.listing')::uuid);
  if (select status from public.listings where id = current_setting('test.listing')::uuid) <> 'closed' then raise exception 'FAIL: not closed'; end if;
  raise notice 'PASS: owner sees visit requests, accepts one, and closes the listing';
end $$;

reset role;
do $$ begin raise notice 'ALL DATABASE SECURITY TESTS PASSED'; end $$;
