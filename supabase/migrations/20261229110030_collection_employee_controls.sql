-- Keep collection-only identities visible to owners even while disabled.
alter table public.cash_collection_access add column enabled boolean not null default true;
create or replace function public.collection_access_level(p_org uuid,p_restaurant uuid)
returns integer language sql stable security invoker set search_path='' as $$
 select case
   when p_org=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','restaurant_admin')
     and public.can_access_restaurant(p_restaurant) then 2
   when p_org=(select public.auth_org_id()) and (select public.auth_role())='accountant'
     and public.can_access_restaurant(p_restaurant) then coalesce(
       (select case when g.can_edit then 2 else 1 end from public.cash_collection_access g where g.organization_id=p_org and g.grantee_id=(select auth.uid())),0)
   when (select auth.jwt()->'app_metadata'->>'cc_scope')='collection_only' then coalesce(
     (select case when g.can_edit then 2 else 1 end from public.cash_collection_access g where g.organization_id=p_org and g.grantee_id=(select auth.uid()) and g.enabled),0)
   else coalesce(
     (select case when g.can_edit then 2 else 1 end
      from public.hr_document_access h join public.cash_collection_access g
        on g.organization_id=h.organization_id and g.grantee_id=h.grantee_id
      where h.grantee_id=(select auth.uid()) and h.enabled and h.organization_id=p_org),0)
   end;
$$;

