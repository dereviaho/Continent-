-- Procurement is isolated from posted invoices, Profit, and cash collection.
create table public.procurement_catalogs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  restaurant_id uuid not null references public.restaurants(id),
  position integer not null check(position > 0),
  title text not null check(length(title) between 1 and 200),
  rows jsonb not null check(jsonb_typeof(rows)='array' and jsonb_array_length(rows)<=1000),
  unique(organization_id,restaurant_id,position),
  unique(organization_id,restaurant_id,id)
);
create table public.procurement_orders (
  organization_id uuid not null,
  restaurant_id uuid not null,
  catalog_id uuid not null,
  order_date date not null check(order_date between '2000-01-01' and '2099-12-31'),
  entries jsonb not null default '{}'::jsonb check(jsonb_typeof(entries)='object' and length(entries::text)<=1000000),
  version integer not null default 1 check(version>0),
  updated_by uuid not null default auth.uid() references public.users(id),
  updated_at timestamptz not null default now(),
  primary key(organization_id,restaurant_id,catalog_id,order_date),
  foreign key(organization_id,restaurant_id,catalog_id) references public.procurement_catalogs(organization_id,restaurant_id,id)
);
alter table public.procurement_catalogs enable row level security;
alter table public.procurement_orders enable row level security;
revoke all on public.procurement_catalogs,public.procurement_orders from public,anon,authenticated;
grant select on public.procurement_catalogs,public.procurement_orders to authenticated;
grant insert(organization_id,restaurant_id,catalog_id,order_date,entries),update(entries) on public.procurement_orders to authenticated;
grant select,insert,update on public.procurement_catalogs,public.procurement_orders to service_role;
create policy procurement_catalog_read on public.procurement_catalogs for select to authenticated using (
  organization_id=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','restaurant_admin')
  and public.can_access_restaurant(restaurant_id)
);
create policy procurement_order_read on public.procurement_orders for select to authenticated using (
  organization_id=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','restaurant_admin')
  and public.can_access_restaurant(restaurant_id)
);
create policy procurement_order_insert on public.procurement_orders for insert to authenticated with check (
  organization_id=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','restaurant_admin')
  and public.can_access_restaurant(restaurant_id) and updated_by=(select auth.uid())
);
create policy procurement_order_update on public.procurement_orders for update to authenticated using (
  organization_id=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','restaurant_admin')
  and public.can_access_restaurant(restaurant_id)
) with check (
  organization_id=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','restaurant_admin')
  and public.can_access_restaurant(restaurant_id) and updated_by=(select auth.uid())
);
create function public.procurement_order_check() returns trigger language plpgsql security invoker set search_path='' as $$
declare catalog_rows jsonb; item record; field record; template jsonb;
begin
  select rows into catalog_rows from public.procurement_catalogs
    where organization_id=new.organization_id and restaurant_id=new.restaurant_id and id=new.catalog_id;
  if catalog_rows is null or jsonb_typeof(new.entries)<>'object' then raise exception 'invalid procurement catalog' using errcode='23514'; end if;
  for item in select * from jsonb_each(new.entries) loop
    select v into template from jsonb_array_elements(catalog_rows) v where v->>'row'=item.key;
    if template is null or jsonb_typeof(item.value)<>'object' then raise exception 'invalid procurement row' using errcode='23514'; end if;
    for field in select * from jsonb_each(item.value) loop
      if field.key not in ('quantity','balance','consumption','note','customName') or jsonb_typeof(field.value)<>'string' then raise exception 'invalid procurement field' using errcode='23514'; end if;
      if field.key in ('quantity','balance','consumption') and (field.value#>>'{}') !~ '^[0-9]{1,9}([.][0-9]{1,4})?$' then raise exception 'invalid procurement amount' using errcode='23514'; end if;
      if length(field.value#>>'{}')>1000 then raise exception 'procurement field too long' using errcode='23514'; end if;
      if field.key='customName' and coalesce(template->>'name','')<>'' then raise exception 'catalog name cannot be overridden' using errcode='23514'; end if;
    end loop;
    if coalesce((item.value->>'quantity')::numeric,0)>0 and coalesce(nullif(trim(template->>'name'),''),nullif(trim(item.value->>'customName'),'')) is null then raise exception 'procurement name required' using errcode='23514'; end if;
  end loop;
  if TG_OP='UPDATE' then new.version:=old.version+1; new.updated_by:=auth.uid(); new.updated_at:=now(); end if;
  return new;
end;
$$;
revoke all on function public.procurement_order_check() from public,anon,authenticated;
create trigger procurement_order_check before insert or update on public.procurement_orders for each row execute function public.procurement_order_check();
