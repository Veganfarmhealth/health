-- Local Supabase only. Synthetic fixtures; transaction is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, auth;
select plan(8);
insert into auth.users (id,email) values
('f1000000-0000-4000-8000-000000000001','rls-a@example.invalid'),
('f1000000-0000-4000-8000-000000000002','rls-b@example.invalid');
set local role authenticated;
set local request.jwt.claim.sub = 'f1000000-0000-4000-8000-000000000001';
select results_eq($$insert into public.symptom_history (id,species,symptoms,urgent,duration) values ('f2000000-0000-4000-8000-000000000001','dog','synthetic test',false,'1 day') returning user_id$$, array['f1000000-0000-4000-8000-000000000001'::uuid], 'Owner can insert');
select results_eq($$select count(*) from public.symptom_history where id='f2000000-0000-4000-8000-000000000001'$$,array[1::bigint],'Owner can read');
set local request.jwt.claim.sub = 'f1000000-0000-4000-8000-000000000002';
select is_empty($$select id from public.symptom_history where id='f2000000-0000-4000-8000-000000000001'$$,'Other user cannot read');
select is_empty($$delete from public.symptom_history where id='f2000000-0000-4000-8000-000000000001' returning id$$,'Other user cannot delete');
select throws_ok($$insert into public.symptom_history (user_id,species,symptoms,urgent,duration) values ('f1000000-0000-4000-8000-000000000001','dog','synthetic test',false,'1 day')$$,'42501',null,'Other user cannot forge ownership');
select throws_ok($$update public.symptom_history set symptoms='changed' where id='f2000000-0000-4000-8000-000000000001'$$,'42501',null,'Updates are not granted');
set local role anon;
select throws_ok($$select id from public.symptom_history$$,'42501',null,'Anonymous reads denied');
set local role authenticated;
set local request.jwt.claim.sub = 'f1000000-0000-4000-8000-000000000001';
select results_eq($$delete from public.symptom_history where id='f2000000-0000-4000-8000-000000000001' returning id$$,array['f2000000-0000-4000-8000-000000000001'::uuid],'Owner can delete');
select * from finish();
rollback;
