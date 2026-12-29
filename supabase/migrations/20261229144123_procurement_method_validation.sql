-- Allow explicit purchase-channel choices for unresolved catalogue markers.
create or replace function public.procurement_order_check() returns trigger language plpgsql security invoker set search_path='' as $$
declare catalog_rows jsonb; item record; field record; template jsonb;
begin
  select rows into catalog_rows from public.procurement_catalogs
    where organization_id=new.organization_id and restaurant_id=new.restaurant_id and id=new.catalog_id;
  if catalog_rows is null or jsonb_typeof(new.entries)<>'object' then raise exception 'invalid procurement catalog' using errcode='23514'; end if;
  for item in select * from jsonb_each(new.entries) loop
    select v into template from jsonb_array_elements(catalog_rows) v where v->>'row'=item.key;
    if template is null or jsonb_typeof(item.value)<>'object' then raise exception 'invalid procurement row' using errcode='23514'; end if;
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
