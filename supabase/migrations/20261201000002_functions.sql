-- CONTINENT CONTROL — функції доступу, бізнес-логіка, тригери

-- ---------------------------------------------------------------------------
-- Хелпери контексту доступу (використовуються в RLS)
-- ---------------------------------------------------------------------------
create or replace function public.auth_org_id()
returns uuid
language sql stable security definer set search_path = public
as $$
  select u.organization_id from public.users u where u.id = auth.uid() and u.is_active
$$;

create or replace function public.auth_role()
returns public.app_role
language sql stable security definer set search_path = public
as $$
  select r.role from public.user_roles r
  join public.users u on u.id = r.user_id and u.organization_id = r.organization_id
  where r.user_id = auth.uid() and u.is_active
$$;

create or replace function public.is_org_wide()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.auth_role() in ('owner', 'accountant'), false)
$$;

create or replace function public.is_owner()
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.auth_role() = 'owner', false)
$$;

create or replace function public.can_access_restaurant(p_restaurant_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.restaurants r
    where r.id = p_restaurant_id
      and r.organization_id = public.auth_org_id()
      and (
        public.is_org_wide()
        or exists (select 1 from public.restaurant_users ru where ru.restaurant_id = r.id and ru.user_id = auth.uid())
      )
  )
$$;

create or replace function public.can_access_invoice(p_invoice_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.invoices i where i.id = p_invoice_id and public.can_access_restaurant(i.restaurant_id)
  )
$$;

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger restaurants_touch before update on public.restaurants for each row execute function public.touch_updated_at();
create trigger users_touch before update on public.users for each row execute function public.touch_updated_at();
create trigger suppliers_touch before update on public.suppliers for each row execute function public.touch_updated_at();
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();
create trigger invoices_touch before update on public.invoices for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Захист статусу «Підтверджена»: встановлюється лише через confirm_invoice()
-- ---------------------------------------------------------------------------
create or replace function public.guard_invoice_update()
returns trigger language plpgsql as $$
begin
  if current_setting('app.confirming', true) = 'on' or auth.uid() is null then
    return new; -- серверна транзакція підтвердження або сервісна роль
  end if;
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' then
    raise exception 'Invoice can be confirmed only via confirm_invoice()' using errcode = '42501';
  end if;
  if old.status = 'confirmed' then
    -- для підтвердженої накладної напряму можна змінювати лише коментарі та строк оплати
    if (new.invoice_number, new.invoice_date, new.supplier_id, new.subtotal, new.vat_amount, new.total_amount,
        new.restaurant_id, new.status, new.paid_amount, new.payment_status, new.organization_id)
       is distinct from
       (old.invoice_number, old.invoice_date, old.supplier_id, old.subtotal, old.vat_amount, old.total_amount,
        old.restaurant_id, old.status, old.paid_amount, old.payment_status, old.organization_id) then
      raise exception 'Confirmed invoice data can be changed only via confirm_invoice()' using errcode = '42501';
    end if;
  end if;
  if new.organization_id <> old.organization_id then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if new.restaurant_id <> old.restaurant_id and not public.is_org_wide() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger invoices_guard before update on public.invoices for each row execute function public.guard_invoice_update();

-- ---------------------------------------------------------------------------
-- Оплати: автоматичний розрахунок статусу
-- ---------------------------------------------------------------------------
create or replace function public.recalc_invoice_payment(p_invoice_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_paid numeric(14,2);
  v_total numeric(14,2);
begin
  select coalesce(sum(amount), 0) into v_paid from public.payments where invoice_id = p_invoice_id;
  select coalesce(total_amount, 0) into v_total from public.invoices where id = p_invoice_id;
  perform set_config('app.confirming', 'on', true);
  update public.invoices
     set paid_amount = v_paid,
         payment_status = case
           when v_paid <= 0 then 'unpaid'::public.payment_status
           when v_paid >= v_total then 'paid'::public.payment_status
           else 'partial'::public.payment_status end
   where id = p_invoice_id;
  perform set_config('app.confirming', 'off', true);
end $$;

create or replace function public.payments_validate()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_inv public.invoices;
  v_other numeric(14,2);
begin
  select * into v_inv from public.invoices where id = new.invoice_id for update;
  if v_inv.id is null then
    raise exception 'Invoice not found' using errcode = 'P0002';
  end if;
  if v_inv.status <> 'confirmed' then
    raise exception 'payment_requires_confirmed_invoice' using errcode = 'P0001';
  end if;
  if new.organization_id <> v_inv.organization_id then
    raise exception 'Organization mismatch' using errcode = '42501';
  end if;
  select coalesce(sum(amount), 0) into v_other from public.payments
   where invoice_id = new.invoice_id and id <> new.id;
  if v_other + new.amount > v_inv.total_amount then
    raise exception 'payment_exceeds_debt' using errcode = 'P0001',
      detail = format('remaining=%s', v_inv.total_amount - v_other);
  end if;
  return new;
end $$;

create trigger payments_validate before insert or update on public.payments
  for each row execute function public.payments_validate();

create or replace function public.payments_after_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    perform public.recalc_invoice_payment(old.invoice_id);
    return old;
  end if;
  perform public.recalc_invoice_payment(new.invoice_id);
  if tg_op = 'UPDATE' and old.invoice_id <> new.invoice_id then
    perform public.recalc_invoice_payment(old.invoice_id);
  end if;
  return new;
end $$;

create trigger payments_after_change after insert or update or delete on public.payments
  for each row execute function public.payments_after_change();

-- ---------------------------------------------------------------------------
-- Журнал дій користувачів (аудит)
-- ---------------------------------------------------------------------------
create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_id text;
  v_old jsonb;
  v_new jsonb;
begin
  if tg_op = 'DELETE' then
    v_old := to_jsonb(old);
  elsif tg_op = 'INSERT' then
    v_new := to_jsonb(new);
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    -- не логувати оновлення без змін (крім службових полів)
    if (v_old - 'updated_at' - 'version') = (v_new - 'updated_at' - 'version') then
      return new;
    end if;
  end if;
  v_org := coalesce((coalesce(v_new, v_old) ->> 'organization_id')::uuid,
                    case when tg_table_name = 'organizations' then (coalesce(v_new, v_old) ->> 'id')::uuid end,
                    (select r.organization_id from public.restaurants r
                       where r.id = (coalesce(v_new, v_old) ->> 'restaurant_id')::uuid));
  v_id := coalesce(v_new, v_old) ->> 'id';
  if v_id is null then
    v_id := coalesce(coalesce(v_new, v_old) ->> 'user_id', '') || ':' ||
            coalesce(coalesce(v_new, v_old) ->> 'restaurant_id', coalesce(v_new, v_old) ->> 'key', '');
  end if;
  -- не зберігати сирі відповіді AI у журналі (розмір)
  v_old := v_old - 'recognition';
  v_new := v_new - 'recognition';
  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (v_org, auth.uid(), lower(tg_op), tg_table_name, v_id, v_old, v_new);
  return coalesce(new, old);
end $$;

create trigger audit_restaurants after insert or update or delete on public.restaurants for each row execute function public.audit_trigger();
create trigger audit_users after insert or update or delete on public.users for each row execute function public.audit_trigger();
create trigger audit_user_roles after insert or update or delete on public.user_roles for each row execute function public.audit_trigger();
create trigger audit_restaurant_users after insert or update or delete on public.restaurant_users for each row execute function public.audit_trigger();
create trigger audit_suppliers after insert or update or delete on public.suppliers for each row execute function public.audit_trigger();
create trigger audit_products after insert or update or delete on public.products for each row execute function public.audit_trigger();
create trigger audit_categories after insert or update or delete on public.product_categories for each row execute function public.audit_trigger();
create trigger audit_invoices after insert or update or delete on public.invoices for each row execute function public.audit_trigger();
create trigger audit_payments after insert or update or delete on public.payments for each row execute function public.audit_trigger();
create trigger audit_settings after insert or update or delete on public.settings for each row execute function public.audit_trigger();

-- Ручний запис дії (вхід, експорт тощо) від імені поточного користувача
create or replace function public.log_action(p_action text, p_entity text, p_entity_id text default null, p_data jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, new_data)
  select public.auth_org_id(), auth.uid(), left(p_action, 64), left(p_entity, 64), left(p_entity_id, 128), p_data
  where auth.uid() is not null and public.auth_org_id() is not null
$$;

-- ---------------------------------------------------------------------------
-- Rate limiting (фіксоване вікно). Викликається лише сервером (service_role).
-- ---------------------------------------------------------------------------
create or replace function public.check_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  insert into public.rate_limits as rl (key, window_start, count)
  values (p_key, now(), 1)
  on conflict (key) do update set
    count = case when rl.window_start < now() - make_interval(secs => p_window_seconds) then 1 else rl.count + 1 end,
    window_start = case when rl.window_start < now() - make_interval(secs => p_window_seconds) then now() else rl.window_start end
  returning count into v_count;
  return v_count <= p_limit;
end $$;

-- ---------------------------------------------------------------------------
-- Поточна ціна товару = остання підтверджена закупка
-- ---------------------------------------------------------------------------
create or replace function public.refresh_product_price(p_product_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_row record;
begin
  select ph.unit_price, ph.supplier_id, ph.invoice_date into v_row
    from public.price_history ph
   where ph.product_id = p_product_id
   order by ph.invoice_date desc, ph.created_at desc
   limit 1;
  update public.products
     set current_price = v_row.unit_price,
         current_price_supplier_id = v_row.supplier_id,
         current_price_date = v_row.invoice_date
   where id = p_product_id;
end $$;

-- ---------------------------------------------------------------------------
-- Підтвердження накладної — одна транзакція:
-- постачальник → позиції → товари/аліаси → історія цен → порівняння → статус
-- ---------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------
-- Об'єднання ідентичних товарів (лише після підтвердження співробітником)
-- ---------------------------------------------------------------------------
create or replace function public.merge_products(p_source uuid, p_target uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_org uuid := public.auth_org_id();
  s public.products;
  t public.products;
begin
  if not public.is_org_wide() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_source = p_target then raise exception 'same_product' using errcode = '22023'; end if;
  select * into s from public.products where id = p_source and organization_id = v_org for update;
  select * into t from public.products where id = p_target and organization_id = v_org for update;
  if s.id is null or t.id is null then raise exception 'product_not_found' using errcode = 'P0002'; end if;
  if s.base_unit <> t.base_unit or coalesce(s.package_size, 0) <> coalesce(t.package_size, 0) then
    raise exception 'merge_incompatible_units' using errcode = '22023';
  end if;
  update public.invoice_items set product_id = t.id where product_id = s.id;
  update public.price_history set product_id = t.id where product_id = s.id;
  update public.price_alerts set product_id = t.id where product_id = s.id;
  update public.product_aliases a set product_id = t.id where a.product_id = s.id
    and not exists (select 1 from public.product_aliases b where b.organization_id = a.organization_id
      and b.normalized_alias = a.normalized_alias and b.product_id = t.id
      and coalesce(b.supplier_id, '00000000-0000-0000-0000-000000000000') = coalesce(a.supplier_id, '00000000-0000-0000-0000-000000000000'));
  delete from public.product_aliases where product_id = s.id;
  insert into public.product_aliases (organization_id, product_id, alias, confirmed_by)
  values (v_org, t.id, s.name, auth.uid()) on conflict do nothing;
  update public.products set is_archived = true, merged_into = t.id where id = s.id;
  perform public.refresh_product_price(t.id);
end $$;

-- ---------------------------------------------------------------------------
-- Кандидати на об'єднання (подібні назви, однакові одиниця й фасування)
-- ---------------------------------------------------------------------------
create or replace function public.product_merge_candidates(p_min_similarity real default 0.45, p_limit int default 50)
returns table (a_id uuid, a_name text, b_id uuid, b_name text, unit text, similarity real)
language sql stable security invoker set search_path = public, extensions
as $$
  select a.id, a.name, b.id, b.name, a.base_unit, extensions.similarity(a.normalized_name, b.normalized_name)
    from public.products a
    join public.products b on b.organization_id = a.organization_id and a.id < b.id
     and a.base_unit = b.base_unit and coalesce(a.package_size, 0) = coalesce(b.package_size, 0)
     and not b.is_archived
   where a.organization_id = public.auth_org_id() and not a.is_archived
     and extensions.similarity(a.normalized_name, b.normalized_name) >= p_min_similarity
   order by 6 desc
   limit p_limit
$$;

-- ---------------------------------------------------------------------------
-- Профіль: зміна власних налаштувань
-- ---------------------------------------------------------------------------
create or replace function public.update_my_profile(p_full_name text, p_locale text, p_notify_prefs jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  update public.users set
    full_name = coalesce(nullif(btrim(p_full_name), ''), full_name),
    locale = coalesce(p_locale, locale),
    notify_prefs = case when p_notify_prefs is null then notify_prefs else notify_prefs || p_notify_prefs end
  where id = auth.uid();
end $$;

-- ---------------------------------------------------------------------------
-- Нова організація: стандартні категорії та налаштування
-- ---------------------------------------------------------------------------
create or replace function public.init_organization_defaults()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.product_categories (organization_id, code, name, sort_order) values
    (new.id, 'meat', 'Мʼясо', 10),
    (new.id, 'fish', 'Риба та морепродукти', 20),
    (new.id, 'vegetables', 'Овочі', 30),
    (new.id, 'fruits', 'Фрукти', 40),
    (new.id, 'dairy', 'Молочна продукція', 50),
    (new.id, 'grocery', 'Бакалія', 60),
    (new.id, 'drinks', 'Напої', 70),
    (new.id, 'alcohol', 'Алкоголь', 80),
    (new.id, 'frozen', 'Заморожена продукція', 90),
    (new.id, 'household', 'Господарські товари', 100),
    (new.id, 'packaging', 'Упаковка', 110),
    (new.id, 'other', 'Інше', 120);
  insert into public.settings (organization_id, key, value) values
    (new.id, 'price_alert_min_pct', '0'::jsonb),
    (new.id, 'math_tolerance', '0.05'::jsonb),
    (new.id, 'default_vat_rate', '20'::jsonb);
  return new;
end $$;

create trigger organizations_defaults after insert on public.organizations
  for each row execute function public.init_organization_defaults();

-- ---------------------------------------------------------------------------
-- Аналітичне представлення: підтверджені позиції накладних
-- security_invoker = RLS застосовується від імені користувача
-- ---------------------------------------------------------------------------
create view public.purchase_lines with (security_invoker = true) as
select
  ii.id as item_id,
  i.id as invoice_id,
  i.organization_id,
  i.restaurant_id,
  r.name as restaurant_name,
  i.supplier_id,
  s.name as supplier_name,
  ii.product_id,
  p.name as product_name,
  p.category_id,
  c.code as category_code,
  c.name as category_name,
  i.invoice_date,
  i.invoice_number,
  ii.name_raw,
  ii.quantity,
  ii.unit,
  ii.unit_price,
  ii.line_total,
  i.prices_include_vat
from public.invoice_items ii
join public.invoices i on i.id = ii.invoice_id and i.status = 'confirmed'
join public.restaurants r on r.id = i.restaurant_id
left join public.suppliers s on s.id = i.supplier_id
left join public.products p on p.id = ii.product_id
left join public.product_categories c on c.id = p.category_id;
