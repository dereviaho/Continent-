-- Saved cash-report edits notify explicitly subscribed owners within the app.
create schema if not exists collection_private;
revoke all on schema collection_private from public, anon, authenticated;
create table collection_private.edit_alert_recipients (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  primary key (organization_id, user_id)
);
alter table collection_private.edit_alert_recipients enable row level security;
revoke all on table collection_private.edit_alert_recipients from public, anon, authenticated;
create function collection_private.notify_collection_edit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  changed text;
  banquet_changes text;
  actor_name text;
  restaurant_name text;
  labels constant jsonb := '{"turnover":"виторг (к)","service":"обсл","turnover_subtotal":"Підсумок виторгу та обслуговування","minibar":"Міні бар","staff_menu":"Штат меню","things":"Речі","hotel":"Готель","house_rent":"Оренда будиночків","generator_rent":"Оренда генератора","zoo_extra":"Додатково ЗОО","used_oil":"Відпрацьована олія","projector_rent":"Оренда проектора","sauna":"Сауна","broken_dishes":"Бій посуду","cork_fee":"Корк-фі","cash_tov":"Готівка ТОВ","card_tov":"к/к ТОВ","mono_tov":"МОНО ТОВ","mono_tov_hall2":"МОНО ТОВ 2-й зал","bank_tov":"Безнал ТОВ","cash_fop":"Готівка ФОП","card_fop":"к/к ФОП","mono_fop":"МОНО ФОП","mono_fop_hall2":"МОНО ФОП 2-й зал","bank_fop":"Безнал ФОП","bolt":"Болт доставка","glovo":"Глово доставка","hookah":"Кальянник","music":"Музична програма","blogger":"Блогер","taxi":"Таксі","nanny":"Няня","dj":"Діджей","channel_subtotal":"Підсумок перед «Всього»","total":"Всього","expenses":"Витрати","collected":"Здано"}'::jsonb;
begin
  if new.updated_by is distinct from (select auth.uid()) or (select auth.uid()) is null then return new; end if;
  if new.organization_id is distinct from old.organization_id or new.restaurant_id is distinct from old.restaurant_id or new.report_date is distinct from old.report_date then return new; end if;
  if new.amounts is not distinct from old.amounts and new.banquet_prepayments is not distinct from old.banquet_prepayments and new.note is not distinct from old.note then return new; end if;
  select coalesce(nullif(btrim(u.full_name),''),u.email,'Користувач') into actor_name
    from public.users u where u.id=new.updated_by and u.organization_id=new.organization_id and u.is_active;
  if not found then return new; end if;
  select r.name into restaurant_name from public.restaurants r where r.id=new.restaurant_id and r.organization_id=new.organization_id;
  if not found then return new; end if;
  select string_agg(coalesce(labels->>coalesce(a.key,b.key),coalesce(a.key,b.key)) || ': ' ||
    coalesce(a.value,'—') || ' → ' || coalesce(b.value,'—'), '; ' order by coalesce(a.key,b.key))
    into changed from jsonb_each_text(old.amounts) a full join jsonb_each_text(new.amounts) b on a.key=b.key
    where a.value::numeric is distinct from b.value::numeric;
  select string_agg('Передоплата за банкет №' || coalesce(a.idx,b.idx)::text || ': ' ||
    concat_ws(', ',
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
      restaurant_name||' · '||to_char(new.report_date,'DD.MM.YYYY')||' · '||actor_name||'. Зміни: '||changed,
      jsonb_build_object('restaurant_id',new.restaurant_id,'report_date',new.report_date,'version',new.version,'kind','collection_edit'),
      'collection-edit:'||new.restaurant_id||':'||new.report_date||':'||new.version,'skipped'
    from collection_private.edit_alert_recipients recipient
    join public.users u on u.id=recipient.user_id and u.organization_id=recipient.organization_id and u.is_active
    where recipient.organization_id=new.organization_id
      and exists(select 1 from public.user_roles ur where ur.user_id=u.id and ur.role='owner')
    on conflict(user_id,event_key) do nothing;
  return new;
end;
$$;
revoke all on function collection_private.notify_collection_edit() from public, anon, authenticated;
create trigger cash_collection_edit_alert after update on public.cash_collection_reports
for each row execute function collection_private.notify_collection_edit();
