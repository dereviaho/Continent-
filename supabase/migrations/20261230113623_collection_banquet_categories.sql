-- Add independent banquet prepayments and private photos; existing reports are retained.
create or replace function public.valid_collection_banquets(p jsonb)
returns boolean language plpgsql immutable security invoker set search_path = '' as $$
declare b jsonb; d text; a text;
begin
  if jsonb_typeof(p) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p)>50 then return false; end if;
  for b in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(b) is distinct from 'object' then return false; end if;
    if not (b ?& array['amount','banquetDate','note']) or (b - array['amount','banquetDate','note','kind']) <> '{}'::jsonb
       or jsonb_typeof(b->'amount') is distinct from 'string'
       or jsonb_typeof(b->'banquetDate') is distinct from 'string'
       or jsonb_typeof(b->'note') is distinct from 'string'
       or (b ? 'kind' and (jsonb_typeof(b->'kind') is distinct from 'string' or b->>'kind' not in ('future','current','cash','card_mono'))) then return false; end if;
    a:=b->>'amount'; d:=b->>'banquetDate';
    if a !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' then return false; end if;
    if a::numeric<=0 or length(b->>'note')>500 then return false; end if;
    if d<>'' then
      if d !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then return false; end if;
      begin
        if to_char(d::date,'YYYY-MM-DD')<>d then return false; end if;
      exception when datetime_field_overflow or invalid_datetime_format then return false; end;
    end if;
  end loop;
  return true;
end;
$$;

create or replace function collection_private.notify_collection_edit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  changed text;
  banquet_changes text;
  actor_name text;
  restaurant_name text;
  labels constant jsonb := '{"turnover":"виторг (к)","service":"обсл","turnover_subtotal":"Підсумок виторгу та обслуговування","minibar":"Міні бар","staff_menu":"Штат меню","things":"Речі","hotel":"Готель","house_rent":"Оренда будиночків","generator_rent":"Оренда генератора","zoo_extra":"Додатково ЗОО","used_oil":"Відпрацьована олія","projector_rent":"Оренда проектора","sauna":"Сауна","broken_dishes":"Бій посуду","cork_fee":"Корк-фі","cash_tov":"Готівка ТОВ","card_tov":"к/к ТОВ","mono_tov":"МОНО ТОВ","mono_tov_hall2":"МОНО ТОВ 2-й зал","bank_tov":"Безнал ТОВ","cash_fop":"Готівка ФОП","card_fop":"к/к ФОП","vlad_office":"Влад офіс","canteen_cash_1":"Наличные касса 1","canteen_cash_2":"Наличные касса 2","canteen_card_1":"К/К касса 1","canteen_card_2":"К/К касса 2","canteen_counter":"Счётчик (попередній)","canteen_kitchen_morning":"Утро счётчик кухня","canteen_kitchen_evening":"Вечер счётчик кухня","canteen_corridor_morning":"Утро счётчик коридор","canteen_corridor_evening":"Вечер счётчик коридор","canteen_purchase_kitchen":"закупка кухня","canteen_purchase_ve":"закупка В.Є.","canteen_freelance_staff":"фриланс персонал","canteen_stationery":"канцтовары","canteen_cartridge_refill":"заправка картриджа","canteen_household_purchase":"закупка хозтовары","mono_fop":"МОНО ФОП","mono_fop_hall2":"МОНО ФОП 2-й зал","bank_fop":"Безнал ФОП","bolt":"Болт доставка","glovo":"Глово доставка","hookah":"Кальянник","music":"Музична програма","blogger":"Блогер","taxi":"Таксі","nanny":"Няня","dj":"Діджей","gardener":"Садівник","freelance_worker":"Фріланс працівник","freelance_waiter":"Фріланс офіціант","cash_issued_yb":"Видача грошей ЮБ","purchase":"Закупка","household_purchase":"Госптовари","channel_subtotal":"Підсумок перед «Всього»","total":"Всього","expenses":"Витрати","collected":"Здано"}'::jsonb;
begin
  if new.updated_by is distinct from (select auth.uid()) or (select auth.uid()) is null then return new; end if;
  if new.organization_id is distinct from old.organization_id or new.restaurant_id is distinct from old.restaurant_id or new.report_date is distinct from old.report_date then return new; end if;
  if new.amounts is not distinct from old.amounts and new.banquet_prepayments is not distinct from old.banquet_prepayments and new.note is not distinct from old.note then return new; end if;
  select coalesce(nullif(btrim(u.full_name),''),u.email,'Користувач') into actor_name
    from public.users u where u.id=new.updated_by and u.organization_id=new.organization_id and u.is_active;
  if not found then
    select coalesce(nullif(btrim(h.display_name),''),'Користувач') into actor_name
      from public.hr_document_access h join public.cash_collection_access g
        on g.organization_id=h.organization_id and g.grantee_id=h.grantee_id
      where h.grantee_id=new.updated_by and h.organization_id=new.organization_id and h.enabled and g.can_edit;
    if not found then
      select coalesce(nullif(btrim(a.raw_app_meta_data->>'cc_display_name'),''),a.email,'Користувач') into actor_name
        from auth.users a join public.cash_collection_access g on g.grantee_id=a.id
        where a.id=new.updated_by and a.raw_app_meta_data->>'cc_scope'='collection_only'
          and g.organization_id=new.organization_id and g.can_edit;
      if not found then return new; end if;
    end if;
  end if;
  select r.name into restaurant_name from public.restaurants r where r.id=new.restaurant_id and r.organization_id=new.organization_id;
  if not found then return new; end if;
  select string_agg(coalesce(labels->>coalesce(a.key,b.key),coalesce(a.key,b.key)) || ': ' ||
    coalesce(a.value,'—') || ' → ' || coalesce(b.value,'—'), '; ' order by coalesce(a.key,b.key))
    into changed from jsonb_each_text(old.amounts) a full join jsonb_each_text(new.amounts) b on a.key=b.key
    where a.value::numeric is distinct from b.value::numeric;
  select string_agg('Банкет №' || coalesce(a.idx,b.idx)::text || ': ' ||
    concat_ws(', ',
      case when a.entry->>'kind' is distinct from b.entry->>'kind' then 'категорія '||coalesce(a.entry->>'kind','попередня')||' → '||coalesce(b.entry->>'kind','попередня') end,
      case when a.entry->>'amount' is distinct from b.entry->>'amount' then 'сума '||coalesce(a.entry->>'amount','—')||' → '||coalesce(b.entry->>'amount','—') end,
      case when a.entry->>'banquetDate' is distinct from b.entry->>'banquetDate' then 'дата '||coalesce(nullif(a.entry->>'banquetDate',''),'—')||' → '||coalesce(nullif(b.entry->>'banquetDate',''),'—') end,
      case when a.entry->>'note' is distinct from b.entry->>'note' then 'примітку змінено' end
    ), '; ' order by coalesce(a.idx,b.idx))
    into banquet_changes from jsonb_array_elements(old.banquet_prepayments) with ordinality a(entry,idx)
    full join jsonb_array_elements(new.banquet_prepayments) with ordinality b(entry,idx) on a.idx=b.idx
    where a.entry is distinct from b.entry;
  changed := concat_ws('; ',changed,banquet_changes,case when new.note is distinct from old.note then 'Загальну примітку змінено' end);
  if changed = '' then return new; end if;
  insert into public.notifications(organization_id,user_id,type,title,body,data,event_key,telegram_status)
    select new.organization_id,recipient.user_id,'system','Інкасацію відредаговано',
      'Редагування інкасації: '||restaurant_name||' · '||to_char(new.report_date,'DD.MM.YYYY')||' · '||actor_name||E'\nЗміни: '||changed,
      jsonb_build_object('restaurant_id',new.restaurant_id,'report_date',new.report_date,'version',new.version,'kind','collection_edit','url','/collection?day='||new.report_date||'&restaurant='||new.restaurant_id),
      'collection-edit:'||new.restaurant_id||':'||new.report_date||':'||new.version,'skipped'
    from collection_private.edit_alert_recipients recipient
    join public.users u on u.id=recipient.user_id and u.organization_id=recipient.organization_id and u.is_active
    where recipient.organization_id=new.organization_id
      and exists(select 1 from public.user_roles ur where ur.user_id=u.id and ur.role='owner')
    on conflict(user_id,event_key) do nothing;
  return new;
end;
$$;


