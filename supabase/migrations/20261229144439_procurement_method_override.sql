-- Only the explicitly authorized ordering accountant may change a fixed catalogue marker within a draft.
create or replace function public.procurement_order_check() returns trigger language plpgsql security invoker set search_path='' as $$
declare catalog_rows jsonb; item record; field record; template jsonb; fixed_method text; old_method text;
begin
  select rows into catalog_rows from public.procurement_catalogs
    where organization_id=new.organization_id and restaurant_id=new.restaurant_id and id=new.catalog_id;
  if catalog_rows is null or jsonb_typeof(new.entries)<>'object' then raise exception 'invalid procurement catalog' using errcode='23514'; end if;
  for item in select * from jsonb_each(new.entries) loop
    select v into template from jsonb_array_elements(catalog_rows) v where v->>'row'=item.key;
    if template is null or jsonb_typeof(item.value)<>'object' then raise exception 'invalid procurement row' using errcode='23514'; end if;
    fixed_method:=case when lower(regexp_replace(coalesce(template->>'kg',''),'\s+','','g')) in ('м','m') then 'online' when lower(regexp_replace(coalesce(template->>'kg',''),'\s+','','g')) in ('л','l') then 'cash' else null end;
    if fixed_method is not null then
      old_method:=case when TG_OP='UPDATE' then old.entries->item.key->>'purchaseMethod' else null end;
      if coalesce(item.value->>'purchaseMethod',fixed_method) is distinct from coalesce(old_method,fixed_method) and not (
        (select public.auth_role())='accountant' and exists(select 1 from public.procurement_access g where g.organization_id=new.organization_id and g.grantee_id=(select auth.uid()) and g.can_mark_ordered)
      ) then raise exception 'forbidden_purchase_method_override' using errcode='42501'; end if;
    end if;
    for field in select * from jsonb_each(item.value) loop
      if field.key not in ('quantity','balance','consumption','note','customName','supplierId','purchaseMethod') or jsonb_typeof(field.value)<>'string' then raise exception 'invalid procurement field' using errcode='23514'; end if;
      if field.key in ('quantity','balance','consumption') and (field.value#>>'{}') !~ '^[0-9]{1,9}([.][0-9]{1,4})?$' then raise exception 'invalid procurement amount' using errcode='23514'; end if;
      if length(field.value#>>'{}')>1000 then raise exception 'procurement field too long' using errcode='23514'; end if;
      if field.key='purchaseMethod' and (field.value#>>'{}') not in ('online','cash') then raise exception 'invalid procurement method' using errcode='23514'; end if;
      if field.key='supplierId' then
        if (field.value#>>'{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
          raise exception 'invalid procurement supplier' using errcode='23514';
        end if;
        if not exists(select 1 from public.suppliers s where s.id=(field.value#>>'{}')::uuid and s.organization_id=new.organization_id
          and (not s.is_archived or (TG_OP='UPDATE' and (old.entries->item.key->>'supplierId')=(field.value#>>'{}')))) then
          raise exception 'invalid procurement supplier' using errcode='23514';
        end if;
      end if;
      if field.key='customName' and coalesce(template->>'name','')<>'' then raise exception 'catalog name cannot be overridden' using errcode='23514'; end if;
    end loop;
    if coalesce((item.value->>'quantity')::numeric,0)>0 and coalesce(nullif(trim(template->>'name'),''),nullif(trim(item.value->>'customName'),'')) is null then raise exception 'procurement name required' using errcode='23514'; end if;
  end loop;
  if TG_OP='UPDATE' then new.version:=old.version+1; new.updated_by:=auth.uid(); new.updated_at:=now(); end if;
  return new;
end;
$$;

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
      when entry.value->>'purchaseMethod' in ('online','cash') then entry.value->>'purchaseMethod'
      when lower(regexp_replace(coalesce(template->>'kg',''),'\s+','','g')) in ('м','m') then 'online'
      when lower(regexp_replace(coalesce(template->>'kg',''),'\s+','','g')) in ('л','l') then 'cash'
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
