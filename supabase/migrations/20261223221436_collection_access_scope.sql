-- Named permissions for finance/report access, separate from invoice and HR privileges.
create table public.cash_collection_access (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  grantee_id uuid not null references auth.users(id) on delete cascade,
  can_edit boolean not null default false,
  primary key(organization_id,grantee_id)
);
alter table public.cash_collection_access enable row level security;
revoke all on public.cash_collection_access from public,anon,authenticated;
grant select on public.cash_collection_access to authenticated;
grant select,insert,update,delete on public.cash_collection_access to service_role;
create policy collection_grant_self on public.cash_collection_access for select to authenticated using (grantee_id=(select auth.uid()));

create function public.collection_access_level(p_org uuid,p_restaurant uuid)
returns integer language sql stable security invoker set search_path='' as $$
 select case
   when p_org=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','restaurant_admin')
     and public.can_access_restaurant(p_restaurant) then 2
   when p_org=(select public.auth_org_id()) and (select public.auth_role())='accountant'
     and public.can_access_restaurant(p_restaurant) then coalesce(
       (select case when g.can_edit then 2 else 1 end from public.cash_collection_access g where g.organization_id=p_org and g.grantee_id=(select auth.uid())),0)
   when exists(select 1 from public.hr_document_access h join public.cash_collection_access g
       on g.organization_id=h.organization_id and g.grantee_id=h.grantee_id
       where h.grantee_id=(select auth.uid()) and h.enabled and h.organization_id=p_org) then 1
   else 0 end;
$$;
revoke all on function public.collection_access_level(uuid,uuid) from public,anon;
grant execute on function public.collection_access_level(uuid,uuid) to authenticated,service_role;
alter policy collection_read on public.cash_collection_reports using (public.collection_access_level(organization_id,restaurant_id)>=1);
alter policy collection_insert on public.cash_collection_reports with check (public.collection_access_level(organization_id,restaurant_id)=2 and updated_by=(select auth.uid()));
alter policy collection_update on public.cash_collection_reports using (public.collection_access_level(organization_id,restaurant_id)=2)
  with check (public.collection_access_level(organization_id,restaurant_id)=2 and updated_by=(select auth.uid()));

alter policy collection_photos_read on storage.objects using (
  bucket_id='collection-photos' and cardinality(storage.foldername(name))=3 and exists (
    select 1 from public.cash_collection_reports r where r.organization_id::text=(storage.foldername(name))[1]
      and r.restaurant_id::text=(storage.foldername(name))[2] and r.report_date::text=(storage.foldername(name))[3]
      and public.collection_access_level(r.organization_id,r.restaurant_id)>=1
  )
);
alter policy collection_photos_insert on storage.objects with check (
  bucket_id='collection-photos' and cardinality(storage.foldername(name))=3
  and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|heic|heif|webp)$'
  and exists (select 1 from public.cash_collection_reports r where r.organization_id::text=(storage.foldername(name))[1]
    and r.restaurant_id::text=(storage.foldername(name))[2] and r.report_date::text=(storage.foldername(name))[3]
    and public.collection_access_level(r.organization_id,r.restaurant_id)=2)
);
