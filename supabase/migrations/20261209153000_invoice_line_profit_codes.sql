-- A correction belongs to the invoice line, not to every invoice using the same product.
alter table public.invoice_items
  add column profit_code text check (profit_code is null or (profit_code = btrim(profit_code) and char_length(profit_code) between 1 and 100)),
  add column profit_code_set boolean not null default false;

-- Only a deliberately chosen code teaches the restaurant/supplier-specific name and packaging.
create table public.invoice_profit_aliases (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete cascade,
  normalized_name text not null,
  unit text not null,
  pack_key text not null,
  profit_code text not null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, restaurant_id, supplier_id, normalized_name, unit, pack_key),
  foreign key (organization_id, profit_code) references public.profit_catalogue(organization_id, code) on delete cascade
);
alter table public.invoice_profit_aliases enable row level security;
revoke all on public.invoice_profit_aliases from public, anon, authenticated;
grant select on public.invoice_profit_aliases to authenticated;
create policy invoice_profit_aliases_read on public.invoice_profit_aliases for select to authenticated
 using (organization_id = (select public.auth_org_id()) and public.can_access_restaurant(restaurant_id));

create function public.invoice_profit_pack_key(p_size numeric, p_unit text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_size is null then ''
    when p_unit = 'мл' then trim_scale(p_size / 1000)::text || ':л'
    when p_unit = 'г' then trim_scale(p_size / 1000)::text || ':кг'
    else trim_scale(p_size)::text || ':' || coalesce(p_unit, '') end
$$;
revoke all on function public.invoice_profit_pack_key(numeric,text) from public, anon, authenticated;

-- Existing full confirmation retains its permissions, invoice math and payment behavior.
do $migration$
declare
  v_oid regprocedure := 'public.confirm_invoice(uuid,jsonb,integer)'::regprocedure;
  v_definition text;
begin
  if (select md5(prosrc) from pg_proc where oid = v_oid) <> '9938cadbe25e3290b49cc00768254cf9' then
    raise exception 'Unexpected confirm_invoice source; review the procedure before applying';
  end if;
  v_definition := pg_get_functiondef(v_oid);
  v_definition := replace(v_definition, '  v_item_id uuid;',
$edit$  v_item_id uuid;
  v_line_profit_code text;
  v_line_profit_code_set boolean;
  v_old_lines jsonb;
$edit$);
  v_definition := replace(v_definition, '  delete from public.invoice_items where invoice_id = v_inv.id;',
$edit$  select jsonb_object_agg(line_no::text, jsonb_build_object('name', name_raw, 'product', product_id, 'code', profit_code, 'is_set', profit_code_set))
  into v_old_lines from public.invoice_items where invoice_id = v_inv.id and profit_code_set;
  delete from public.invoice_items where invoice_id = v_inv.id;$edit$);
  v_definition := replace(v_definition, '    insert into public.invoice_items (organization_id,',
$edit$    v_line_profit_code_set := v_item ? 'line_profit_code';
    v_line_profit_code := nullif(btrim(v_item ->> 'line_profit_code'), '');
    if v_line_profit_code is not null and not exists (
      select 1 from public.profit_catalogue pc where pc.organization_id = v_org and pc.code = v_line_profit_code
    ) then
      raise exception 'profit_code_unknown' using errcode = '22023', detail = v_line::text;
    end if;
    if not (v_item ? 'line_profit_code') then
      -- A page loaded before deployment may preserve the same line during a full edit.
      if v_old_lines #>> array[v_line::text,'name'] = btrim(v_item ->> 'name_raw')
         and v_old_lines #>> array[v_line::text,'product'] = v_product_id::text then
        v_line_profit_code := v_old_lines #>> array[v_line::text,'code'];
        v_line_profit_code_set := true;
      end if;
      if not v_line_profit_code_set and v_profit_code is not null then
        v_line_profit_code := v_profit_code;
        v_line_profit_code_set := true;
      end if;
    end if;
    insert into public.invoice_items (profit_code, profit_code_set, organization_id,$edit$);
  v_definition := replace(v_definition, '    values (v_org, v_inv.id, v_line, btrim(v_item',
                                      '    values (v_line_profit_code, v_line_profit_code_set, v_org, v_inv.id, v_line, btrim(v_item');
  v_definition := replace(v_definition, '  -- оновлення накладної',
$edit$  if v_supplier_id is not null then
    insert into public.invoice_profit_aliases (organization_id,restaurant_id,supplier_id,normalized_name,unit,pack_key,profit_code)
    select v_org,v_inv.restaurant_id,v_supplier_id,public.normalize_text(li.name_raw),li.unit,
      public.invoice_profit_pack_key(li.package_size,li.package_unit),min(li.profit_code)
    from public.invoice_items li
    join jsonb_array_elements(p_data -> 'items') with ordinality as submitted(item, ordinal) on submitted.ordinal=li.line_no
    where li.invoice_id=v_inv.id and public.normalize_text(li.name_raw) is not null
    group by public.normalize_text(li.name_raw),li.unit,public.invoice_profit_pack_key(li.package_size,li.package_unit)
    having count(distinct li.profit_code)=1 and bool_or(li.profit_code is not null and submitted.item -> 'remember_profit_code' = 'true'::jsonb)
    order by public.normalize_text(li.name_raw),li.unit,public.invoice_profit_pack_key(li.package_size,li.package_unit)
    on conflict (organization_id,restaurant_id,supplier_id,normalized_name,unit,pack_key)
    do update set profit_code=excluded.profit_code, updated_at=now();
  end if;

  -- оновлення накладної$edit$);
  if position('insert into public.invoice_items (profit_code,' in v_definition)=0
    or position('values (v_line_profit_code, v_line_profit_code_set, v_org' in v_definition)=0
    or position('v_old_lines from public.invoice_items' in v_definition)=0
    or position('insert into public.invoice_profit_aliases' in v_definition)=0 then
    raise exception 'Could not add Profit line codes to confirm_invoice';
  end if;
  execute v_definition;
end $migration$;

create function public.set_invoice_line_profit_code(
  p_invoice_id uuid, p_item_id uuid, p_code text, p_expected_version integer
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.auth_org_id();
  v_inv public.invoices%rowtype;
  v_item public.invoice_items%rowtype;
  v_code text := nullif(btrim(p_code), '');
begin
  if auth.uid() is null or v_org is null or public.auth_role() is null then
    raise exception 'not_authenticated' using errcode='42501';
  end if;
  select * into v_inv from public.invoices where id=p_invoice_id and organization_id=v_org
    and public.can_access_restaurant(restaurant_id) for update;
  if not found then raise exception 'invoice_not_found' using errcode='P0002'; end if;
  if v_inv.status <> 'confirmed' then raise exception 'invalid_status' using errcode='22023'; end if;
  if v_inv.version is distinct from p_expected_version then
    raise exception 'version_conflict' using errcode='40001';
  end if;
  select * into v_item from public.invoice_items where id=p_item_id and invoice_id=v_inv.id and organization_id=v_org for update;
  if not found then raise exception 'invoice_not_found' using errcode='P0002'; end if;
  if v_code is null or not exists (select 1 from public.profit_catalogue where organization_id=v_org and code=v_code) then
    raise exception 'profit_code_unknown' using errcode='22023';
  end if;

  update public.invoice_items set profit_code=v_code, profit_code_set=true where id=v_item.id;
  if v_inv.supplier_id is not null and public.normalize_text(v_item.name_raw) is not null and not exists (
    select 1 from public.invoice_items sibling
    where sibling.invoice_id=v_inv.id and sibling.id<>v_item.id
      and public.normalize_text(sibling.name_raw)=public.normalize_text(v_item.name_raw)
      and sibling.unit=v_item.unit
      and public.invoice_profit_pack_key(sibling.package_size,sibling.package_unit)=public.invoice_profit_pack_key(v_item.package_size,v_item.package_unit)
      and sibling.profit_code is not null and sibling.profit_code<>v_code
  ) then
    insert into public.invoice_profit_aliases (organization_id,restaurant_id,supplier_id,normalized_name,unit,pack_key,profit_code)
    values (v_org,v_inv.restaurant_id,v_inv.supplier_id,public.normalize_text(v_item.name_raw),v_item.unit,
      public.invoice_profit_pack_key(v_item.package_size,v_item.package_unit),v_code)
    on conflict (organization_id,restaurant_id,supplier_id,normalized_name,unit,pack_key)
    do update set profit_code=excluded.profit_code, updated_at=now();
  end if;

  update public.invoices set version=version+1 where id=v_inv.id;
  perform public.log_action('invoice_profit_code_changed','invoice_items',v_item.id::text,
    jsonb_build_object('invoice_id',v_inv.id,'from',v_item.profit_code,'to',v_code));
  return jsonb_build_object('code',v_code,'version',v_inv.version+1);
end $$;
revoke all on function public.set_invoice_line_profit_code(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.set_invoice_line_profit_code(uuid,uuid,text,integer) to authenticated;
