-- B-46 forward-only security gate: registered account discovery is a sensitive
-- administrator operation and requires the actual GoTrue AAL2 JWT claim.
-- Retain all existing role, senior reviewer, search, pagination and privacy rules.
-- This migration intentionally does not retrofit other admin RPCs; they need
-- separate audited transition and regression evidence.
-- Directive B-05: private registered-account discovery. Never publish auth.users.
-- No raw email, phone, credentials, patient records or licensing IDs leave this RPC.
create or replace function public.admin_search_registered_accounts(
 p_query text default '',p_role text default '',p_status text default '',
 p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $body$
declare items jsonb; count_total integer; term text:=lower(btrim(coalesce(p_query,'')));
begin
 if (select auth.uid()) is null or not health_private.is_health_admin()
 then raise exception 'Active platform administrator required' using errcode='42501'; end if;
 -- AAL2 is validated by PostgREST from the GoTrue-issued JWT, not client state.
 -- AAL1 and absent assurance must both fail closed before any account metadata query.
 if coalesce(auth.jwt()->>'aal','') <> 'aal2' then
  raise exception 'Verified administrator authenticator required' using errcode='42501';
 end if;
 if length(term)>120 or p_offset is null or p_offset<0 or p_offset>10000
 or coalesce(p_role,'') not in ('','administrator','clinic_staff','professional_applicant','animal_owner','other')
 or coalesce(p_status,'') not in ('','active','suspended','permanently_banned')
 then raise exception 'Unsupported account search'; end if;
 -- Identifier search is UUID-based for ordinary administrators. Searching by a
 -- confirmed exact email is senior-only, and raw email is never returned.
 if term<>'' and term !~ '^[0-9a-f-]{3,36}$'
  and (not health_private.is_senior_account_enforcer() or
       term !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
 then raise exception 'Search by account UUID; senior review required for verified email';end if;
 with candidates as (
 select u.id,u.created_at,u.email_confirmed_at,u.phone_confirmed_at,
        coalesce(e.enforcement_status,'active') as state,
        exists(select 1 from public.admin_users a where a.user_id=u.id) as is_admin,
        exists(select 1 from public.vetnow_staff s where s.user_id=u.id) as is_staff,
        exists(select 1 from public.professional_onboarding_applications a where a.applicant_id=u.id) as is_applicant,
        exists(select 1 from public.customer_animals a where a.user_id=u.id)
          or exists(select 1 from public.customer_profiles p where p.user_id=u.id) as is_owner
 from auth.users u left join public.health_account_enforcements e on e.user_id=u.id
 where (term='' or u.id::text like term||'%' or
   (health_private.is_senior_account_enforcer() and u.email_confirmed_at is not null
     and lower(btrim(u.email))=term))
 and (coalesce(p_status,'')='' or e.enforcement_status=p_status
      or (p_status='active' and e.enforcement_status is null))
 ), filtered as (
 select *,
 case when is_admin then 'administrator' when is_staff then 'clinic_staff'
      when is_applicant then 'professional_applicant' when is_owner then 'animal_owner'
      else 'other' end as primary_role
 from candidates
 ), chosen as (
 select * from filtered
 where coalesce(p_role,'')='' or primary_role=p_role
 )
 select (select count(*) from chosen),
  (select coalesce(jsonb_agg(jsonb_build_object(
   'user_id',v.id,'created_at',v.created_at,'email_confirmed',v.email_confirmed_at is not null,
   'phone_confirmed',v.phone_confirmed_at is not null,
   'enforcement_status',v.state,'primary_role',v.primary_role,
   'staff',coalesce((select jsonb_agg(jsonb_build_object(
      'clinic_id',s.clinic_id,'role',s.professional_role,'clinic_name',c.name))
      from public.vetnow_staff s join public.clinics c on c.id=s.clinic_id
      where s.user_id=v.id),'[]'::jsonb),
   'pending_invitations',(select count(*) from public.professional_staff_invitations i
      where i.user_id=v.id and i.accepted_at is null and i.revoked_at is null and i.expires_at>now()),
   'professional_applications',(select count(*) from public.professional_onboarding_applications a where a.applicant_id=v.id)
   ) order by v.created_at desc,v.id),'[]'::jsonb)
   from (select * from chosen order by created_at desc,id limit 20 offset p_offset) v)
 into count_total,items;
 return jsonb_build_object('total',count_total,'offset',p_offset,'page_size',20,'accounts',items);
end $body$;
revoke all on function public.admin_search_registered_accounts(text,text,text,integer) from public,anon;
grant execute on function public.admin_search_registered_accounts(text,text,text,integer) to authenticated;
comment on function public.admin_search_registered_accounts(text,text,text,integer) is
 'Administrator-only AAL2 paginated registered account directory. Senior-only exact verified email lookup. No raw identity fields returned.';
