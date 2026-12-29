-- Dedicated cash-purchase accounts: no public.users profile or ordinary permissions.
create table public.market_buyer_access (
  grantee_id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  display_name text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.market_buyer_access enable row level security;
revoke all on public.market_buyer_access from public,anon,authenticated;
grant select on public.market_buyer_access to authenticated;
grant select,insert,update,delete on public.market_buyer_access to service_role;
create policy market_buyer_self on public.market_buyer_access for select to authenticated
using (grantee_id=(select auth.uid()) and (select auth.jwt()->'app_metadata'->>'cc_scope')='market_only');

-- Actual market purchases are independent of invoices/Profit. Only the scoped server API accesses them.
create table public.market_purchase_entries (
  organization_id uuid not null,
  restaurant_id uuid not null,
  order_date date not null,
  catalog_id uuid not null,
  row_number integer not null check(row_number>0),
  product_name text not null,
  profit_code text not null,
  unit text not null,
  quantity numeric(14,4) not null check(quantity>0),
  unit_price numeric(14,4) not null check(unit_price>=0),
  amount numeric(22,2) generated always as (round(quantity*unit_price,2)) stored,
  photo_path text,
  updated_by uuid not null references auth.users(id),
  purchased_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  version integer not null default 1 check(version>0),
  primary key(organization_id,restaurant_id,order_date,catalog_id,row_number),
  foreign key(organization_id,restaurant_id,order_date) references public.procurement_requests(organization_id,restaurant_id,order_date)
);
alter table public.market_purchase_entries enable row level security;
revoke all on public.market_purchase_entries from public,anon,authenticated;
grant select,insert,update on public.market_purchase_entries to service_role;
create index market_purchase_history_idx on public.market_purchase_entries(organization_id,order_date desc);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('market-purchase-photos','market-purchase-photos',false,3145728,array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict(id) do nothing;

create or replace function public.procurement_request_snapshot() returns trigger language plpgsql security invoker set search_path='' as $$
declare actual_versions jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text||':'||new.restaurant_id::text||':'||new.order_date::text,0));
  select coalesce(jsonb_object_agg(o.catalog_id::text,o.version),'{}'::jsonb) into actual_versions
    from public.procurement_orders o where o.organization_id=new.organization_id and o.restaurant_id=new.restaurant_id and o.order_date=new.order_date;
  if new.versions<>actual_versions then raise exception 'version_conflict' using errcode='23514'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'catalogId',o.catalog_id,'row',(template->>'row')::integer,'category',c.title,
    'supplierId',matched.id,'supplierName',coalesce(matched.name,nullif(trim(template->>'supplier'),''),'Не вказано'),
    'profitCode',coalesce(template->>'profitCode',''),'name',coalesce(nullif(trim(template->>'name'),''),entry.value->>'customName'),
    'unit',coalesce(template->>'unit',''),'quantity',entry.value->>'quantity',
    'purchaseMethod',case
      when lower(regexp_replace(coalesce(template->>'kg',''),'\s+','','g')) in ('м','m') then 'online'
      when lower(regexp_replace(coalesce(template->>'kg',''),'\s+','','g')) in ('л','l') then 'cash'
      when entry.value->>'purchaseMethod' in ('online','cash') then entry.value->>'purchaseMethod'
      else 'unknown' end
  ) order by c.position,(template->>'row')::integer),'[]'::jsonb) into new.lines
  from public.procurement_orders o
  join public.procurement_catalogs c on c.organization_id=o.organization_id and c.restaurant_id=o.restaurant_id and c.id=o.catalog_id
  cross join lateral jsonb_each(o.entries) entry
  join lateral jsonb_array_elements(c.rows) template on template->>'row'=entry.key
  left join lateral (
    select case when count(*)=1 then min(s.id::text) end id,case when count(*)=1 then min(s.name) end name
    from public.suppliers s where s.organization_id=o.organization_id
    and ((entry.value ? 'supplierId' and s.id::text=entry.value->>'supplierId')
      or (not (entry.value ? 'supplierId') and not s.is_archived and lower(regexp_replace(trim(s.name),'\s+',' ','g'))=lower(regexp_replace(trim(template->>'supplier'),'\s+',' ','g'))))
  ) matched on true
  where o.organization_id=new.organization_id and o.restaurant_id=new.restaurant_id and o.order_date=new.order_date
    and coalesce((entry.value->>'quantity')::numeric,0)>0;
  if jsonb_array_length(new.lines)=0 then raise exception 'procurement_empty' using errcode='23514'; end if;
  if exists(select 1 from jsonb_array_elements(new.lines) line where line->>'purchaseMethod' not in ('online','cash')) then raise exception 'procurement_method_required' using errcode='23514'; end if;
  new.ordered_at=clock_timestamp();
  new.ordered_by=auth.uid();
  return new;
end;
$$;

-- Return one latest previous actual purchase per exact product code (or exact name if absent) and unit.
-- Explicitly service-only, invoker security; the server has already checked organization access.
create function public.market_previous_prices(p_org uuid,p_day date)
returns setof public.market_purchase_entries
language sql stable security invoker set search_path='' as $$
 select distinct on (case when trim(e.profit_code)<>'' then trim(e.profit_code) else 'name:'||lower(regexp_replace(trim(e.product_name),'\s+',' ','g')) end,
    lower(regexp_replace(trim(e.unit),'\s+',' ','g'))) e.*
 from public.market_purchase_entries e
 where e.organization_id=p_org and e.order_date<p_day
 order by case when trim(e.profit_code)<>'' then trim(e.profit_code) else 'name:'||lower(regexp_replace(trim(e.product_name),'\s+',' ','g')) end,
   lower(regexp_replace(trim(e.unit),'\s+',' ','g')),e.purchased_at desc,e.updated_at desc,e.restaurant_id,e.catalog_id,e.row_number
$$;
revoke all on function public.market_previous_prices(uuid,date) from public,anon,authenticated;
grant execute on function public.market_previous_prices(uuid,date) to service_role;
