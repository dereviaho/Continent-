-- Raw procurement catalog/order/request JSON includes procurement-only sensitive fields.
-- Restrict direct access to the two management roles. Restaurant admins use a
-- server-checked redacted form/export and an atomic visible-field-only save.
alter policy procurement_catalog_read on public.procurement_catalogs
 using ((select public.auth_role()) in ('owner','accountant') and public.has_procurement_access(organization_id,restaurant_id));
alter policy procurement_order_read on public.procurement_orders
 using ((select public.auth_role()) in ('owner','accountant') and public.has_procurement_access(organization_id,restaurant_id));
alter policy procurement_order_insert on public.procurement_orders
 with check ((select public.auth_role()) in ('owner','accountant') and public.has_procurement_access(organization_id,restaurant_id) and updated_by=(select auth.uid()));
alter policy procurement_order_update on public.procurement_orders
 using ((select public.auth_role()) in ('owner','accountant') and public.has_procurement_access(organization_id,restaurant_id))
 with check ((select public.auth_role()) in ('owner','accountant') and public.has_procurement_access(organization_id,restaurant_id) and updated_by=(select auth.uid()));
alter policy procurement_request_read on public.procurement_requests
 using ((select public.auth_role()) in ('owner','accountant') and public.has_procurement_access(organization_id,restaurant_id));

create schema if not exists procurement_private;
revoke all on schema procurement_private from public,anon,authenticated;
grant usage on schema procurement_private to authenticated;

-- The definer is deliberately not exposed via PostgREST. The public wrapper
-- is security invoker and the helper rechecks the complete authenticated scope.
-- Even a direct RPC invocation cannot set or erase a hidden field.
create function procurement_private.admin_save(p_org uuid,p_restaurant uuid,p_catalog uuid,p_day date,p_version integer,p_entries jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare old_entries jsonb; saved_version integer; merged jsonb; item record;
begin
 if auth.uid() is null or (select public.auth_role()) is distinct from 'restaurant_admin'::public.app_role
    or not coalesce(public.has_procurement_access(p_org,p_restaurant),false)
    or not exists(select 1 from public.restaurants r where r.organization_id=p_org and r.id=p_restaurant and not r.is_archived)
    or not exists(select 1 from public.procurement_catalogs c where c.organization_id=p_org and c.restaurant_id=p_restaurant and c.id=p_catalog)
 then raise exception 'forbidden_procurement_admin' using errcode='42501'; end if;
 if p_entries is null or jsonb_typeof(p_entries)<>'object' or length(p_entries::text)>1000000 or p_day is null
    or p_day not between '2000-01-01' and '2099-12-31' or p_version<=0
 then raise exception 'invalid procurement draft' using errcode='23514'; end if;
 for item in select * from jsonb_each(p_entries) loop
  if item.key !~ '^[0-9]{1,5}$' or jsonb_typeof(item.value)<>'object' then raise exception 'invalid procurement entry' using errcode='23514'; end if;
  if exists(select 1 from jsonb_each(item.value) field where field.key not in ('quantity','balance','note','customName'))
  then raise exception 'forbidden_procurement_admin_field' using errcode='42501'; end if;
 end loop;
 -- Same lock as the existing order and snapshot triggers. Keep optimistic
 -- versions and preserve existing accountant-only fields, including hidden-only rows.
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_restaurant::text||':'||p_day::text,0));
 if exists(select 1 from public.procurement_requests r where r.organization_id=p_org and r.restaurant_id=p_restaurant and r.order_date=p_day)
 then raise exception 'procurement_already_ordered' using errcode='23514'; end if;
 if p_version is null then
  insert into public.procurement_orders(organization_id,restaurant_id,catalog_id,order_date,entries)
   values(p_org,p_restaurant,p_catalog,p_day,p_entries) returning version into saved_version;
  return saved_version;
 end if;
 select o.entries into old_entries from public.procurement_orders o
  where o.organization_id=p_org and o.restaurant_id=p_restaurant and o.catalog_id=p_catalog and o.order_date=p_day and o.version=p_version
  for update;
 if not found then return null; end if;
 select coalesce(jsonb_object_agg(key,value) filter (where value<>'{}'::jsonb),'{}'::jsonb) into merged
 from (
  select coalesce(a.key,b.key) as key,
    coalesce(b.value,'{}'::jsonb) ||
    jsonb_strip_nulls(jsonb_build_object('supplierId',a.value->'supplierId','purchaseMethod',a.value->'purchaseMethod','consumption',a.value->'consumption')) as value
  from jsonb_each(old_entries) a full join jsonb_each(p_entries) b using(key)
 ) q;
 update public.procurement_orders
  set entries=merged where organization_id=p_org and restaurant_id=p_restaurant and catalog_id=p_catalog and order_date=p_day and version=p_version
  returning version into saved_version;
 return saved_version;
end;
$$;
revoke all on function procurement_private.admin_save(uuid,uuid,uuid,date,integer,jsonb) from public,anon,authenticated;
grant execute on function procurement_private.admin_save(uuid,uuid,uuid,date,integer,jsonb) to authenticated;

create function public.procurement_admin_save(p_org uuid,p_restaurant uuid,p_catalog uuid,p_day date,p_version integer,p_entries jsonb)
returns integer language sql security invoker set search_path='' as $$
 select procurement_private.admin_save(p_org,p_restaurant,p_catalog,p_day,p_version,p_entries)
$$;
revoke all on function public.procurement_admin_save(uuid,uuid,uuid,date,integer,jsonb) from public,anon,authenticated;
grant execute on function public.procurement_admin_save(uuid,uuid,uuid,date,integer,jsonb) to authenticated;
