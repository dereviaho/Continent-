-- Hide a catalogue row for exactly one restaurant; no catalogue entry or historical order is removed.
-- Server-only invoker RPC additionally checks the explicit ordering accountant grant.
create function public.procurement_set_row_visibility(p_org uuid,p_restaurant uuid,p_catalog uuid,p_row integer,p_hidden boolean,p_actor uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare changed uuid;
begin
  if p_row<=0 or p_hidden is null then raise exception 'invalid procurement row' using errcode='23514'; end if;
  if not exists(select 1 from public.users u join public.user_roles ur on ur.user_id=u.id and ur.organization_id=u.organization_id
    join public.procurement_access g on g.grantee_id=u.id and g.organization_id=u.organization_id
    where u.id=p_actor and u.organization_id=p_org and u.is_active and ur.role='accountant' and g.can_mark_ordered)
    then raise exception 'forbidden_procurement_visibility' using errcode='42501'; end if;
  update public.procurement_catalogs c
    set rows=(select jsonb_agg(case when a.item->>'row'=p_row::text then
      case when p_hidden then jsonb_set(a.item,'{hidden}','true'::jsonb,true) else a.item-'hidden' end
      else a.item end order by a.ord)
      from jsonb_array_elements(c.rows) with ordinality a(item,ord))
    where c.id=p_catalog and c.organization_id=p_org and c.restaurant_id=p_restaurant
      and exists(select 1 from public.restaurants r where r.id=p_restaurant and r.organization_id=p_org and not r.is_archived)
      and exists(select 1 from jsonb_array_elements(c.rows) a where a->>'row'=p_row::text)
    returning c.id into changed;
  return changed is not null;
end;
$$;
revoke all on function public.procurement_set_row_visibility(uuid,uuid,uuid,integer,boolean,uuid) from public,anon,authenticated;
grant execute on function public.procurement_set_row_visibility(uuid,uuid,uuid,integer,boolean,uuid) to service_role;

create or replace function public.procurement_order_check() returns trigger language plpgsql security invoker set search_path='' as $$
declare catalog_rows jsonb; item record; field record; template jsonb; fixed_method text; old_method text; old_quantity numeric;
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
    if coalesce(template->>'hidden','false')='true' then
      old_quantity:=case when TG_OP='UPDATE' then coalesce((old.entries->item.key->>'quantity')::numeric,0) else 0 end;
      if coalesce((item.value->>'quantity')::numeric,0)>old_quantity then raise exception 'procurement_hidden_row' using errcode='23514'; end if;
    end if;
    if coalesce((item.value->>'quantity')::numeric,0)>0 and coalesce(nullif(trim(template->>'name'),''),nullif(trim(item.value->>'customName'),'')) is null then raise exception 'procurement name required' using errcode='23514'; end if;
  end loop;
  if TG_OP='UPDATE' then new.version:=old.version+1; new.updated_by:=auth.uid(); new.updated_at:=now(); end if;
  return new;
end;
$$;
