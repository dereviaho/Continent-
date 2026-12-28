-- An explicitly selected accountant may mark procurement requests as ordered.
-- Existing procurement grants remain unchanged.
alter table public.procurement_access add column can_mark_ordered boolean not null default false;

create table public.procurement_requests (
  organization_id uuid not null references public.organizations(id),
  restaurant_id uuid not null,
  order_date date not null check(order_date between '2000-01-01' and '2099-12-31'),
  ordered_by uuid not null default auth.uid() references public.users(id),
  ordered_at timestamptz not null default now(),
  versions jsonb not null check(jsonb_typeof(versions)='object'),
  lines jsonb not null default '[]'::jsonb check(jsonb_typeof(lines)='array' and jsonb_array_length(lines)>0),
  primary key(organization_id,restaurant_id,order_date),
  foreign key(organization_id,restaurant_id) references public.restaurants(organization_id,id)
);
alter table public.procurement_requests enable row level security;
revoke all on public.procurement_requests from public,anon,authenticated;
grant select on public.procurement_requests to authenticated;
grant insert(organization_id,restaurant_id,order_date,versions) on public.procurement_requests to authenticated;
grant select on public.procurement_requests to service_role;

create policy procurement_request_read on public.procurement_requests for select to authenticated
using(public.has_procurement_access(organization_id,restaurant_id));
create policy procurement_request_mark on public.procurement_requests for insert to authenticated
with check(public.has_procurement_access(organization_id,restaurant_id)
 and (select public.auth_role())='accountant'
 and ordered_by=(select auth.uid())
 and exists(select 1 from public.procurement_access g where g.organization_id=procurement_requests.organization_id
   and g.grantee_id=(select auth.uid()) and g.can_mark_ordered));

-- Use the same per-request lock for snapshots and draft writes.
create function public.procurement_request_guard() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.organization_id::text||':'||new.restaurant_id::text||':'||new.order_date::text,0));
  if exists(select 1 from public.procurement_requests r where r.organization_id=new.organization_id and r.restaurant_id=new.restaurant_id and r.order_date=new.order_date) then
    raise exception 'procurement_already_ordered' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.procurement_request_guard() from public,anon,authenticated;
create trigger procurement_request_guard before insert or update on public.procurement_orders
for each row execute function public.procurement_request_guard();

create function public.procurement_request_snapshot() returns trigger language plpgsql security invoker set search_path='' as $$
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
    'unit',coalesce(template->>'unit',''),'quantity',entry.value->>'quantity'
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
  new.ordered_at=clock_timestamp();
  new.ordered_by=auth.uid();
  return new;
end;
$$;
revoke all on function public.procurement_request_snapshot() from public,anon,authenticated;
create trigger procurement_request_snapshot before insert on public.procurement_requests
for each row execute function public.procurement_request_snapshot();
