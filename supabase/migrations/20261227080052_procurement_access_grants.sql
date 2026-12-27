-- Explicit named procurement access, separate from collection and accounting.
create table public.procurement_access (
 organization_id uuid not null references public.organizations(id),
 grantee_id uuid not null references public.users(id),
 primary key(organization_id,grantee_id)
);
alter table public.procurement_access enable row level security;
revoke all on public.procurement_access from public,anon,authenticated;
grant select on public.procurement_access to authenticated;
grant select,insert,delete on public.procurement_access to service_role;
create policy procurement_access_self on public.procurement_access for select to authenticated using (
 grantee_id=(select auth.uid()) and organization_id=(select public.auth_org_id())
);
create function public.has_procurement_access(p_org uuid,p_restaurant uuid)
returns boolean language sql stable security invoker set search_path='' as $$
 select p_org=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','accountant','restaurant_admin')
   and public.can_access_restaurant(p_restaurant)
   and exists(select 1 from public.procurement_access g where g.organization_id=p_org and g.grantee_id=(select auth.uid()))
$$;
revoke all on function public.has_procurement_access(uuid,uuid) from public,anon;
grant execute on function public.has_procurement_access(uuid,uuid) to authenticated,service_role;
alter policy procurement_catalog_read on public.procurement_catalogs using(public.has_procurement_access(organization_id,restaurant_id));
alter policy procurement_order_read on public.procurement_orders using(public.has_procurement_access(organization_id,restaurant_id));
alter policy procurement_order_insert on public.procurement_orders with check(public.has_procurement_access(organization_id,restaurant_id) and updated_by=(select auth.uid()));
alter policy procurement_order_update on public.procurement_orders using(public.has_procurement_access(organization_id,restaurant_id)) with check(public.has_procurement_access(organization_id,restaurant_id) and updated_by=(select auth.uid()));
