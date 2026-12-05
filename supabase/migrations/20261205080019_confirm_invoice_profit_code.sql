-- Persist the employee-approved Profit catalogue code atomically with the invoice.
-- Keep an independently modified transaction from being overwritten.
do $guard$
begin
  if (select md5(prosrc) from pg_proc where oid='public.confirm_invoice(uuid,jsonb,integer)'::regprocedure)
      not in ('6bb72a0c6fcb57f246a3248301b741e1','8f4498a9c55a7350203e8aad1abe406a') then
    raise exception 'Unexpected confirm_invoice source; review the procedure before applying';
  end if;
end $guard$;

create or replace function public.confirm_invoice(
  p_invoice_id uuid,
  p_data jsonb,
  p_expected_version int default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.auth_org_id();
  v_role public.app_role := public.auth_role();
  v_inv public.invoices;
  v_supplier_id uuid;
  v_supplier_name text := nullif(btrim(p_data #>> '{supplier,name}'), '');
  v_edrpou text := nullif(regexp_replace(coalesce(p_data #>> '{supplier,edrpou}', ''), '\D', '', 'g'), '');
  v_number text := nullif(btrim(p_data ->> 'invoice_number'), '');
  v_date date := nullif(p_data ->> 'invoice_date', '')::date;
  v_incl_vat boolean := coalesce((p_data ->> 'prices_include_vat')::boolean, true);
  v_item jsonb;
  v_line int := 0;
  v_product_id uuid;
  v_profit_code text;
  v_current_profit_code text;
  v_item_id uuid;
  v_unit text;
  v_pkg numeric;
  v_price numeric;
  v_qty numeric;
  v_prev record;
  v_alerts jsonb := '[]'::jsonb;
  v_dup uuid;
  v_touched uuid[] := '{}';
  v_cat uuid;
  v_rev int;
  v_pid uuid;
begin
  if v_uid is null or v_org is null or v_role is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into v_inv from public.invoices where id = p_invoice_id for update;
  if v_inv.id is null or v_inv.organization_id <> v_org or not public.can_access_restaurant(v_inv.restaurant_id) then
    raise exception 'invoice_not_found' using errcode = 'P0002';
  end if;
  if p_expected_version is not null and v_inv.version <> p_expected_version then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  if v_inv.status = 'confirmed' and v_role not in ('owner', 'accountant') then
    raise exception 'forbidden_edit_confirmed' using errcode = '42501';
  end if;
  if v_inv.status in ('recognizing') then
    raise exception 'invoice_is_processing' using errcode = 'P0001';
  end if;

  -- валідація
  if v_number is null then raise exception 'invoice_number_required' using errcode = '22023'; end if;
  if v_date is null then raise exception 'invoice_date_required' using errcode = '22023'; end if;
  if v_date > current_date + 7 or v_date < date '2000-01-01' then
    raise exception 'invoice_date_invalid' using errcode = '22023';
  end if;
  if v_supplier_name is null and v_edrpou is null and (p_data #>> '{supplier,id}') is null then
    raise exception 'supplier_required' using errcode = '22023';
  end if;
  if v_edrpou is not null and v_edrpou !~ '^[0-9]{8,10}$' then
    raise exception 'edrpou_invalid' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data -> 'items') <> 'array' or jsonb_array_length(p_data -> 'items') = 0 then
    raise exception 'items_required' using errcode = '22023';
  end if;
  if jsonb_array_length(p_data -> 'items') > 500 then
    raise exception 'too_many_items' using errcode = '22023';
  end if;

  -- постачальник: спочатку за ЄДРПОУ, потім за id, потім за назвою (без дублікатів)
  if v_edrpou is not null then
    select id into v_supplier_id from public.suppliers where organization_id = v_org and edrpou = v_edrpou;
  end if;
  if v_supplier_id is null and (p_data #>> '{supplier,id}') is not null then
    select id into v_supplier_id from public.suppliers
     where organization_id = v_org and id = (p_data #>> '{supplier,id}')::uuid;
    if v_supplier_id is not null and v_edrpou is not null then
      update public.suppliers set edrpou = v_edrpou where id = v_supplier_id and edrpou is null;
    end if;
  end if;
  if v_supplier_id is null and v_supplier_name is not null then
    select id into v_supplier_id from public.suppliers
     where organization_id = v_org and normalized_name = public.normalize_text(v_supplier_name)
       and (edrpou is null or v_edrpou is null)
     order by created_at limit 1;
    if v_supplier_id is not null and v_edrpou is not null then
      update public.suppliers set edrpou = v_edrpou where id = v_supplier_id and edrpou is null;
    end if;
  end if;
  if v_supplier_id is null then
    if v_supplier_name is null then raise exception 'supplier_required' using errcode = '22023'; end if;
    insert into public.suppliers (organization_id, name, edrpou)
    values (v_org, v_supplier_name, v_edrpou) returning id into v_supplier_id;
  end if;

  -- дублікат: та сама накладна (постачальник + номер + дата) вже підтверджена
  select id into v_dup from public.invoices
   where organization_id = v_org and status = 'confirmed' and id <> v_inv.id
     and supplier_id = v_supplier_id and duplicate_of is null
     and public.normalize_text(invoice_number) = public.normalize_text(v_number)
     and invoice_date = v_date
   limit 1;
  if v_dup is not null then
    raise exception 'duplicate_invoice' using errcode = '23505', detail = v_dup::text;
  end if;

  -- знімок попередньої версії (історія редагування)
  if v_inv.status = 'confirmed' then
    select coalesce(max(revision), 0) + 1 into v_rev from public.invoice_revisions where invoice_id = v_inv.id;
    insert into public.invoice_revisions (organization_id, invoice_id, revision, snapshot, changed_by, reason)
    values (v_org, v_inv.id, v_rev,
      jsonb_build_object(
        'invoice', to_jsonb(v_inv) - 'recognition',
        'items', coalesce((select jsonb_agg(to_jsonb(ii) order by ii.line_no) from public.invoice_items ii where ii.invoice_id = v_inv.id), '[]'::jsonb)
      ),
      v_uid, nullif(p_data ->> 'edit_reason', ''));
    select coalesce(array_agg(distinct product_id), '{}') into v_touched
      from public.invoice_items where invoice_id = v_inv.id and product_id is not null;
  end if;

  delete from public.invoice_items where invoice_id = v_inv.id; -- каскадно видаляє price_history/price_alerts

  select id into v_cat from public.product_categories where organization_id = v_org and code = 'other' limit 1;

  for v_item in select * from jsonb_array_elements(p_data -> 'items') loop
    v_line := v_line + 1;
    v_qty := (v_item ->> 'quantity')::numeric;
    v_price := (v_item ->> 'unit_price')::numeric;
    v_unit := coalesce(nullif(btrim(v_item ->> 'unit'), ''), 'шт');
    v_pkg := nullif(v_item ->> 'package_size', '')::numeric;
    if nullif(btrim(v_item ->> 'name_raw'), '') is null then
      raise exception 'item_name_required' using errcode = '22023', detail = v_line::text;
    end if;
    if v_qty is null or v_qty <= 0 then
      raise exception 'item_quantity_invalid' using errcode = '22023', detail = v_line::text;
    end if;
    if v_price is null or v_price < 0 then
      raise exception 'item_price_invalid' using errcode = '22023', detail = v_line::text;
    end if;

    -- товар
    v_product_id := null;
    if nullif(v_item ->> 'product_id', '') is not null then
      select id into v_product_id from public.products
       where id = (v_item ->> 'product_id')::uuid and organization_id = v_org and not is_archived;
      if v_product_id is null then
        raise exception 'product_not_found' using errcode = '22023', detail = v_line::text;
      end if;
    else
      -- новий товар (або вже існуючий з такою ж назвою/одиницею/фасуванням)
      select id into v_product_id from public.products
       where organization_id = v_org and not is_archived
         and normalized_name = public.normalize_text(coalesce(v_item #>> '{new_product,name}', v_item ->> 'name_raw'))
         and base_unit = coalesce(nullif(v_item #>> '{new_product,unit}', ''), v_unit)
         and coalesce(package_size, 0) = coalesce(v_pkg, 0)
       limit 1;
      if v_product_id is null then
        insert into public.products (organization_id, category_id, name, base_unit, package_size, package_unit, created_by)
        values (
          v_org,
          coalesce(
            (select id from public.product_categories where organization_id = v_org
               and id = nullif(v_item #>> '{new_product,category_id}', '')::uuid),
            v_cat),
          btrim(coalesce(nullif(v_item #>> '{new_product,name}', ''), v_item ->> 'name_raw')),
          coalesce(nullif(v_item #>> '{new_product,unit}', ''), v_unit),
          v_pkg,
          nullif(v_item ->> 'package_unit', ''),
          v_uid)
        returning id into v_product_id;
      end if;
    end if;

    -- Link only a selected code from this organization's reference catalogue.
    -- The invoice and its product link are committed together; never overwrite a mapping.
    v_profit_code := nullif(btrim(v_item ->> 'profit_code'), '');
    if v_profit_code is not null then
      if not exists (
        select 1 from public.profit_catalogue pc
        where pc.organization_id = v_org and pc.code = v_profit_code
      ) then
        raise exception 'profit_code_unknown' using errcode = '22023', detail = v_line::text;
      end if;
      select profit_code into v_current_profit_code from public.products
        where id = v_product_id and organization_id = v_org and not is_archived for update;
      if not found then
        raise exception 'product_not_found' using errcode = '22023', detail = v_line::text;
      end if;
      if v_current_profit_code is not null and v_current_profit_code <> v_profit_code then
        raise exception 'profit_code_mismatch' using errcode = '22023', detail = v_line::text;
      end if;
      if v_current_profit_code is null then
        update public.products set profit_code = v_profit_code
        where id = v_product_id and organization_id = v_org;
      end if;
    end if;

    insert into public.invoice_items (organization_id, invoice_id, line_no, name_raw, product_id, quantity, unit,
                                      unit_price, line_total, vat_rate, package_size, package_unit, confidence)
    values (v_org, v_inv.id, v_line, btrim(v_item ->> 'name_raw'), v_product_id, v_qty, v_unit, v_price,
            coalesce((v_item ->> 'line_total')::numeric, round(v_qty * v_price, 2)),
            nullif(v_item ->> 'vat_rate', '')::numeric, v_pkg, nullif(v_item ->> 'package_unit', ''),
            v_item -> 'confidence')
    returning id into v_item_id;

    -- аліас (підтверджене співставлення назви постачальника з товаром)
    if public.normalize_text(v_item ->> 'name_raw') is not null then
      insert into public.product_aliases (organization_id, product_id, supplier_id, alias, confirmed_by)
      values (v_org, v_product_id, v_supplier_id, btrim(v_item ->> 'name_raw'), v_uid)
      on conflict do nothing;
    end if;

    -- історія цін
    insert into public.price_history (organization_id, product_id, supplier_id, restaurant_id, invoice_id, invoice_item_id,
                                      invoice_date, unit, package_size, prices_include_vat, unit_price, quantity)
    values (v_org, v_product_id, v_supplier_id, v_inv.restaurant_id, v_inv.id, v_item_id,
            v_date, v_unit, v_pkg, v_incl_vat, v_price, v_qty);

    -- порівняння з попередньою підтвердженою закупкою в того ж постачальника
    -- (лише співставні: той самий товар, одиниця, фасування, умови ПДВ)
    select ph.unit_price, ph.invoice_id, ph.invoice_date into v_prev
      from public.price_history ph
     where ph.product_id = v_product_id
       and ph.supplier_id = v_supplier_id
       and ph.unit = v_unit
       and coalesce(ph.package_size, 0) = coalesce(v_pkg, 0)
       and ph.prices_include_vat = v_incl_vat
       and ph.invoice_id <> v_inv.id
       and ph.invoice_date <= v_date
     order by ph.invoice_date desc, ph.created_at desc
     limit 1;

    if v_prev.unit_price is not null and v_prev.unit_price > 0 and v_prev.unit_price <> v_price then
      insert into public.price_alerts (organization_id, product_id, supplier_id, restaurant_id, invoice_id, invoice_item_id,
                                       previous_invoice_id, previous_date, invoice_date, unit, previous_price, new_price,
                                       diff, diff_pct, direction)
      values (v_org, v_product_id, v_supplier_id, v_inv.restaurant_id, v_inv.id, v_item_id,
              v_prev.invoice_id, v_prev.invoice_date, v_date, v_unit, v_prev.unit_price, v_price,
              v_price - v_prev.unit_price,
              round((v_price - v_prev.unit_price) / v_prev.unit_price * 100, 2),
              case when v_price > v_prev.unit_price then 'increase'::public.price_direction else 'decrease'::public.price_direction end);
      v_alerts := v_alerts || jsonb_build_object(
        'product_id', v_product_id, 'previous_price', v_prev.unit_price, 'new_price', v_price,
        'direction', case when v_price > v_prev.unit_price then 'increase' else 'decrease' end);
    end if;

    v_touched := array_append(v_touched, v_product_id);
  end loop;

  -- оновлення накладної
  perform set_config('app.confirming', 'on', true);
  update public.invoices set
    supplier_id = v_supplier_id,
    supplier_name_raw = coalesce(v_supplier_name, supplier_name_raw),
    supplier_edrpou_raw = coalesce(v_edrpou, supplier_edrpou_raw),
    invoice_number = v_number,
    invoice_date = v_date,
    subtotal = nullif(p_data ->> 'subtotal', '')::numeric,
    vat_amount = nullif(p_data ->> 'vat_amount', '')::numeric,
    total_amount = coalesce(nullif(p_data ->> 'total_amount', '')::numeric,
                            (select sum(line_total) from public.invoice_items where invoice_id = v_inv.id)),
    prices_include_vat = v_incl_vat,
    vat_rate = nullif(p_data ->> 'vat_rate', '')::numeric,
    due_date = nullif(p_data ->> 'due_date', '')::date,
    math_issues = coalesce(p_data -> 'math_issues', '[]'::jsonb),
    review_comment = nullif(p_data ->> 'review_comment', ''),
    status = 'confirmed',
    confirmed_by = v_uid,
    confirmed_at = now(),
    is_duplicate_suspect = false,
    duplicate_of = null,
    version = version + 1
  where id = v_inv.id;
  perform set_config('app.confirming', 'off', true);

  if (select total_amount from public.invoices where id = v_inv.id) < (select paid_amount from public.invoices where id = v_inv.id) then
    raise exception 'total_less_than_paid' using errcode = '22023';
  end if;
  perform public.recalc_invoice_payment(v_inv.id);

  foreach v_pid in array (select array_agg(distinct x) from unnest(v_touched) x) loop
    perform public.refresh_product_price(v_pid);
  end loop;

  return jsonb_build_object(
    'invoice_id', v_inv.id,
    'supplier_id', v_supplier_id,
    'alerts', v_alerts,
    'version', v_inv.version + 1
  );
end $$;
