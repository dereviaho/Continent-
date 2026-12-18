-- One transfer is the source of truth for the sender, goods in transit, and confirmed receipt.
create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  source_restaurant_id uuid not null references public.restaurants(id),
  destination_restaurant_id uuid not null references public.restaurants(id),
  transfer_number text not null check (length(transfer_number) between 1 and 100),
  transfer_date date not null check (transfer_date between date '2000-01-01' and date '2099-12-31'),
  note text not null default '' check (length(note) <= 500),
  items jsonb not null check (jsonb_typeof(items)='array' and jsonb_array_length(items) between 1 and 100),
  total_amount numeric(24,2),
  request_id uuid not null,
  request_fingerprint text not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  received_at timestamptz,
  received_by uuid,
  unique (organization_id, request_id),
  check (source_restaurant_id <> destination_restaurant_id),
  check ((received_at is null) = (received_by is null))
);
create unique index stock_transfers_number_uq on public.stock_transfers(organization_id, source_restaurant_id, transfer_date, lower(transfer_number));
create index stock_transfers_org_month_idx on public.stock_transfers(organization_id, transfer_date desc, created_at desc);
create index stock_transfers_source_month_idx on public.stock_transfers(source_restaurant_id, transfer_date desc);
create index stock_transfers_destination_month_idx on public.stock_transfers(destination_restaurant_id, transfer_date desc);

alter table public.stock_transfers enable row level security;
revoke all on public.stock_transfers from public, anon, authenticated;
grant select (id, organization_id, source_restaurant_id, destination_restaurant_id, transfer_number, transfer_date,
  note, items, total_amount, created_at, received_at) on public.stock_transfers to authenticated;
create policy stock_transfers_access on public.stock_transfers for select to authenticated
using (organization_id = (select public.auth_org_id())
  and (public.can_access_restaurant(source_restaurant_id) or public.can_access_restaurant(destination_restaurant_id)));

create schema stock_internal;
revoke all on schema stock_internal from public, anon, authenticated;
grant usage on schema stock_internal to authenticated;

-- Staff need the names (not addresses or any operational records) to choose a destination.
create function stock_internal.transfer_restaurants()
returns table(id uuid,name text, "canSend" boolean, "canReceive" boolean)
language sql stable security definer set search_path = '' as $$
  select r.id,r.name,
    (not r.is_archived and public.can_access_restaurant(r.id)) as "canSend",
    public.can_access_restaurant(r.id) as "canReceive"
  from public.restaurants r
  where r.organization_id=(select public.auth_org_id())
    and not r.is_archived
    and (select public.auth_role()) in ('owner','accountant','restaurant_admin')
    and (public.is_org_wide() or exists(
      select 1 from public.restaurant_users ru join public.restaurants own on own.id=ru.restaurant_id
      where ru.user_id=(select auth.uid()) and own.organization_id=r.organization_id
    ))
  order by r.sort_order,r.name;
$$;

create function stock_internal.create_transfer(p_request uuid,p_source uuid,p_destination uuid,p_date date,
  p_number text,p_note text,p_items jsonb)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.auth_org_id();
  v_actor uuid := auth.uid();
  v_id uuid;
  v_fingerprint text;
  v_prior_fingerprint text;
  v_prior_actor uuid;
  v_number text := nullif(btrim(coalesce(p_number,'')), '');
  v_note text := btrim(coalesce(p_note,''));
  v_item jsonb;
  v_name text;
  v_code text;
  v_unit text;
  v_quantity numeric;
  v_price numeric;
  v_discount numeric;
  v_line numeric;
  v_total numeric := 0;
  v_unpriced boolean := false;
  v_clean jsonb := '[]'::jsonb;
begin
  if v_actor is null or v_org is null or not coalesce(public.auth_role() in ('owner','accountant','restaurant_admin'),false)
      or not public.can_access_restaurant(p_source) then
    raise exception 'transfer_forbidden' using errcode='42501';
  end if;
  if p_request is null or p_destination is null or p_source = p_destination
      or p_date is null or p_date not between date '2000-01-01' and date '2099-12-31'
      or length(coalesce(v_number,''))>100 or length(v_note)>500
      or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'transfer_invalid' using errcode='22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 100 then
    raise exception 'transfer_invalid' using errcode='22023';
  end if;
  v_fingerprint := encode(sha256(convert_to(jsonb_build_array(p_source,p_destination,p_date,v_number,v_note,p_items)::text,'UTF8')),'hex');
  select t.id,t.request_fingerprint,t.created_by into v_id,v_prior_fingerprint,v_prior_actor
  from public.stock_transfers t where t.organization_id=v_org and t.request_id=p_request;
  if found then
    if v_prior_fingerprint = v_fingerprint and v_prior_actor = v_actor then return v_id; end if;
    raise exception 'transfer_request_conflict' using errcode='23505';
  end if;
  if (select count(*) from public.restaurants r where r.id in (p_source,p_destination)
      and r.organization_id=v_org and not r.is_archived) <> 2 then
    raise exception 'transfer_invalid_restaurant' using errcode='22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_name := btrim(coalesce(v_item->>'name',''));
    v_unit := coalesce(v_item->>'unit','');
    v_code := nullif(btrim(coalesce(v_item->>'profit_code','')),'');
    if jsonb_typeof(v_item) is distinct from 'object' or length(v_name) not between 1 and 250
        or v_unit not in ('кг','л','шт')
        or coalesce(v_item->>'quantity','') !~ '^[0-9]{1,9}(\.[0-9]{1,4})?$'
        or (v_item->>'unit_price' is not null and (v_item->>'unit_price') !~ '^[0-9]{1,9}(\.[0-9]{1,4})?$')
        or (v_item->>'discount_amount' is not null and (v_item->>'discount_amount') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$') then
      raise exception 'transfer_invalid' using errcode='22023';
    end if;
    if v_code is not null and (length(v_code)>40 or not exists(
      select 1 from public.profit_catalogue c where c.organization_id=v_org and c.code=v_code)) then
      raise exception 'transfer_unknown_code' using errcode='22023';
    end if;
    v_quantity := (v_item->>'quantity')::numeric;
    v_price := (v_item->>'unit_price')::numeric;
    v_discount := (v_item->>'discount_amount')::numeric;
    if v_quantity <= 0 or (v_unit='шт' and trunc(v_quantity) <> v_quantity)
        or (coalesce(v_discount,0)>0 and (v_price is null or v_discount>round(v_quantity*v_price,2))) then
      raise exception 'transfer_invalid' using errcode='22023';
    end if;
    v_line := round(v_quantity*v_price,2)-coalesce(v_discount,0);
    if v_price is null then v_unpriced := true;
    else v_total := v_total + v_line;
    end if;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object('name',v_name,'unit',v_unit,'quantity',v_quantity,
      'profit_code',v_code,'unit_price',v_price,'discount_amount',v_discount,'line_total',v_line));
  end loop;

  v_id := gen_random_uuid();
  insert into public.stock_transfers(id,organization_id,source_restaurant_id,destination_restaurant_id,
    transfer_number,transfer_date,note,items,total_amount,request_id,request_fingerprint,created_by)
  values(v_id,v_org,p_source,p_destination,coalesce(v_number,'TR-'||upper(v_id::text)),p_date,v_note,v_clean,
    case when not v_unpriced then v_total end,p_request,v_fingerprint,v_actor)
  on conflict (organization_id,request_id) do nothing
  returning id into v_id;
  if v_id is null then
    select t.id,t.request_fingerprint,t.created_by into v_id,v_prior_fingerprint,v_prior_actor
    from public.stock_transfers t where t.organization_id=v_org and t.request_id=p_request;
    if v_id is not null and v_prior_fingerprint = v_fingerprint and v_prior_actor = v_actor then return v_id; end if;
    raise exception 'transfer_request_conflict' using errcode='23505';
  end if;
  perform public.log_action('stock_transfer_created','stock_transfers',v_id::text,
    jsonb_build_object('source_restaurant_id',p_source,'destination_restaurant_id',p_destination,'item_count',jsonb_array_length(v_clean)));
  insert into public.notifications(organization_id,user_id,type,title,body,data,event_key,telegram_status)
  select v_org,u.id,'system',
    case u.locale when 'ru' then 'Новый переброс' when 'en' then 'Incoming transfer' else 'Нове переміщення' end,
    case u.locale when 'ru' then 'Переброс из «'||src.name||'». Сверь вес или количество и подтверди получение.'
      when 'en' then 'Transfer from “'||src.name||'”. Check the quantities and confirm receipt.'
      else 'Переміщення з «'||src.name||'». Звір вагу або кількість і підтвердь отримання.' end,
    jsonb_build_object('kind','stock_transfer','transfer_id',v_id,
      'url','/invoices/upload?transfer='||v_id::text||'&month='||to_char(p_date,'YYYY-MM')),
    'stock_transfer:'||v_id::text,'skipped'
  from public.restaurant_users ru
  join public.users u on u.id=ru.user_id and u.organization_id=v_org and u.is_active
  join public.user_roles ur on ur.user_id=u.id and ur.organization_id=v_org and ur.role='restaurant_admin'
  join public.restaurants src on src.id=p_source and src.organization_id=v_org
  where ru.restaurant_id=p_destination
  on conflict (user_id,event_key) do nothing;
  return v_id;
end;
$$;

create function stock_internal.receive_transfer(p_id uuid,p_actual jsonb)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := public.auth_org_id();
  v_actor uuid := auth.uid();
  v_dest uuid;
  v_received timestamptz;
  v_items jsonb;
  v_qty text;
  v_i integer;
begin
  if v_actor is null or v_org is null or not coalesce(public.auth_role() in ('owner','accountant','restaurant_admin'),false) then
    raise exception 'transfer_forbidden' using errcode='42501';
  end if;
  select t.destination_restaurant_id,t.received_at,t.items into v_dest,v_received,v_items
    from public.stock_transfers t where t.id=p_id and t.organization_id=v_org
    and public.can_access_restaurant(t.destination_restaurant_id) for update;
  if not found then raise exception 'transfer_not_found' using errcode='P0002'; end if;
  if jsonb_typeof(p_actual) is distinct from 'array' then
    raise exception 'transfer_quantity_mismatch' using errcode='22023';
  end if;
  if jsonb_array_length(p_actual) <> jsonb_array_length(v_items) then
    raise exception 'transfer_quantity_mismatch' using errcode='22023';
  end if;
  for v_i in 0..(jsonb_array_length(v_items)-1) loop
    v_qty := p_actual->>v_i;
    if coalesce(v_qty,'') !~ '^[0-9]{1,9}(\.[0-9]{1,4})?$' then
      raise exception 'transfer_quantity_mismatch' using errcode='22023';
    end if;
    if v_qty::numeric <> (v_items->v_i->>'quantity')::numeric then
      raise exception 'transfer_quantity_mismatch' using errcode='22023';
    end if;
  end loop;
  if v_received is not null then return v_received; end if;
  update public.stock_transfers set received_at=now(), received_by=v_actor where id=p_id and organization_id=v_org
    returning received_at into v_received;
  perform public.log_action('stock_transfer_received','stock_transfers',p_id::text,jsonb_build_object('destination_restaurant_id',v_dest,'verified_item_count',jsonb_array_length(v_items)));
  return v_received;
end;
$$;

revoke all on function stock_internal.transfer_restaurants(), stock_internal.create_transfer(uuid,uuid,uuid,date,text,text,jsonb),
  stock_internal.receive_transfer(uuid,jsonb) from public, anon, authenticated;
grant execute on function stock_internal.transfer_restaurants(), stock_internal.create_transfer(uuid,uuid,uuid,date,text,text,jsonb),
  stock_internal.receive_transfer(uuid,jsonb) to authenticated;

create function public.transfer_restaurants()
returns table(id uuid,name text, "canSend" boolean, "canReceive" boolean)
language sql stable security invoker set search_path = '' as $$ select * from stock_internal.transfer_restaurants() $$;
create function public.create_stock_transfer(p_request uuid,p_source uuid,p_destination uuid,p_date date,p_number text,p_note text,p_items jsonb)
returns uuid language sql security invoker set search_path = '' as $$
  select stock_internal.create_transfer(p_request,p_source,p_destination,p_date,p_number,p_note,p_items)
$$;
create function public.receive_stock_transfer(p_id uuid,p_actual jsonb)
returns timestamptz language sql security invoker set search_path = '' as $$ select stock_internal.receive_transfer(p_id,p_actual) $$;

create function public.stock_transfer_balances(p_month date)
returns table(restaurant_id uuid,name text,profit_code text,unit text,incoming text,outgoing text,net text)
language sql stable security invoker set search_path = '' as $$
  with month_transfers as (
    select t.source_restaurant_id,t.destination_restaurant_id,t.items,t.received_at from public.stock_transfers t
    where t.organization_id=(select public.auth_org_id())
      and p_month between date '2000-01-01' and date '2099-12-01'
      and extract(day from p_month)=1
      and t.transfer_date >= p_month and t.transfer_date < (p_month+interval '1 month')::date
  ), legs as (
    select a.restaurant_id,a.receipt,x.unit,x.name,x.profit_code,x.quantity
    from month_transfers t
    cross join lateral (values (t.source_restaurant_id,false),(t.destination_restaurant_id,true)) a(restaurant_id,receipt)
    cross join lateral jsonb_to_recordset(t.items) as x(name text,unit text,profit_code text,quantity numeric)
    where public.can_access_restaurant(a.restaurant_id) and (not a.receipt or t.received_at is not null)
  )
  select l.restaurant_id,min(l.name),l.profit_code,l.unit,
    trim_scale(coalesce(sum(l.quantity) filter(where l.receipt),0))::text,
    trim_scale(coalesce(sum(l.quantity) filter(where not l.receipt),0))::text,
    trim_scale(sum(case when l.receipt then l.quantity else -l.quantity end))::text
  from legs l
  group by l.restaurant_id,l.profit_code,l.unit,case when l.profit_code is null then lower(regexp_replace(btrim(l.name),'\s+',' ','g')) end
  order by l.restaurant_id,min(l.name),l.unit,l.profit_code;
$$;
revoke all on function public.transfer_restaurants(), public.create_stock_transfer(uuid,uuid,uuid,date,text,text,jsonb),
  public.receive_stock_transfer(uuid,jsonb), public.stock_transfer_balances(date) from public, anon, authenticated;
grant execute on function public.transfer_restaurants(), public.create_stock_transfer(uuid,uuid,uuid,date,text,text,jsonb),
  public.receive_stock_transfer(uuid,jsonb), public.stock_transfer_balances(date) to authenticated;
notify pgrst, 'reload schema';
