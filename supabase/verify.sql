-- CONTINENT CONTROL — перевірка встановлення бази даних (лише читання, нічого не змінює).
-- Supabase → SQL Editor → вставте цей файл → Run. У кожному з 17 рядків має бути статус «OK».

with
expected_tables(name) as (values
  ('audit_logs'),('invoice_files'),('invoice_items'),('invoice_revisions'),('invoices'),('notifications'),
  ('organizations'),('payments'),('price_alerts'),('price_history'),('product_aliases'),('product_categories'),
  ('products'),('rate_limits'),('restaurant_users'),('restaurants'),('settings'),('suppliers'),('user_roles'),('users')),
expected_functions(name) as (values
  ('audit_trigger'),('auth_org_id'),('auth_role'),('can_access_invoice'),('can_access_restaurant'),('check_rate_limit'),
  ('confirm_invoice'),('guard_invoice_update'),('init_organization_defaults'),('is_org_wide'),('is_owner'),('log_action'),
  ('merge_products'),('normalize_text'),('payments_after_change'),('payments_validate'),('product_merge_candidates'),
  ('recalc_invoice_payment'),('refresh_product_price'),('touch_updated_at'),('update_my_profile')),
expected_types(name) as (values ('app_role'),('invoice_status'),('notification_type'),('payment_status'),('price_direction')),
checks(n, check_name, expected, actual, ok) as (
  select 1, 'Таблиці', '20',
    (select count(*)::text from expected_tables e where exists (select 1 from pg_tables t where t.schemaname = 'public' and t.tablename = e.name))
      || coalesce(' — немає: ' || (select string_agg(e.name, ', ') from expected_tables e where not exists (select 1 from pg_tables t where t.schemaname = 'public' and t.tablename = e.name)), ''),
    not exists (select 1 from expected_tables e where not exists (select 1 from pg_tables t where t.schemaname = 'public' and t.tablename = e.name))
  union all
  select 2, 'Типи (enum)', '5',
    (select count(*)::text from expected_types e where exists (select 1 from pg_type t join pg_namespace s on s.oid = t.typnamespace where s.nspname = 'public' and t.typname = e.name)),
    not exists (select 1 from expected_types e where not exists (select 1 from pg_type t join pg_namespace s on s.oid = t.typnamespace where s.nspname = 'public' and t.typname = e.name))
  union all
  select 3, 'Функції', '21',
    (select count(*)::text from expected_functions e where exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = e.name))
      || coalesce(' — немає: ' || (select string_agg(e.name, ', ') from expected_functions e where not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = e.name)), ''),
    not exists (select 1 from expected_functions e where not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname = e.name))
  union all
  select 4, 'Тригери (аудит, оплати, захист статусу)', '19',
    (select count(*)::text from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and not t.tgisinternal),
    (select count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and not t.tgisinternal) >= 19
  union all
  select 5, 'Row Level Security увімкнено на таблицях', '20',
    (select count(*)::text from pg_tables t join expected_tables e on e.name = t.tablename where t.schemaname = 'public' and t.rowsecurity),
    (select count(*) from pg_tables t join expected_tables e on e.name = t.tablename where t.schemaname = 'public' and t.rowsecurity) = 20
  union all
  select 6, 'Політики доступу (RLS)', '36',
    (select count(*)::text from pg_policies where schemaname = 'public'),
    (select count(*) from pg_policies where schemaname = 'public') >= 36
  union all
  select 7, 'Індекси', '≥ 64',
    (select count(*)::text from pg_indexes where schemaname = 'public'),
    (select count(*) from pg_indexes where schemaname = 'public') >= 64
  union all
  select 8, 'Аналітичне представлення purchase_lines', 'є',
    case when exists (select 1 from pg_views where schemaname = 'public' and viewname = 'purchase_lines') then 'є' else 'немає' end,
    exists (select 1 from pg_views where schemaname = 'public' and viewname = 'purchase_lines')
  union all
  select 9, 'Розширення pg_trgm (пошук дублікатів товарів)', 'є',
    case when exists (select 1 from pg_extension where extname = 'pg_trgm') then 'є' else 'немає' end,
    exists (select 1 from pg_extension where extname = 'pg_trgm')
  union all
  select 10, 'Сховище документів: бакет invoices приватний', 'приватний',
    coalesce((select case when public then 'ПУБЛІЧНИЙ!' else 'приватний' end from storage.buckets where id = 'invoices'), 'немає'),
    exists (select 1 from storage.buckets where id = 'invoices' and not public)
  union all
  select 11, 'Політики сховища', '2',
    (select count(*)::text from pg_policies where schemaname = 'storage' and policyname like 'invoices_storage%'),
    (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'invoices_storage%') = 2
  union all
  select 12, 'Анонім не має доступу до таблиць', 'немає доступу',
    case when has_table_privilege('anon', 'public.invoices', 'select') or has_table_privilege('anon', 'public.payments', 'select') then 'Є ДОСТУП!' else 'немає доступу' end,
    not (has_table_privilege('anon', 'public.invoices', 'select') or has_table_privilege('anon', 'public.payments', 'select'))
  union all
  select 13, 'Підтвердження накладних доступне користувачам', 'так',
    case when has_function_privilege('authenticated', 'public.confirm_invoice(uuid, jsonb, integer)', 'execute') then 'так' else 'ні' end,
    has_function_privilege('authenticated', 'public.confirm_invoice(uuid, jsonb, integer)', 'execute')
  union all
  select 14, 'Службові функції закриті від користувачів', 'закриті',
    case when has_function_privilege('authenticated', 'public.check_rate_limit(text, integer, integer)', 'execute') then 'ВІДКРИТІ!' else 'закриті' end,
    not has_function_privilege('authenticated', 'public.check_rate_limit(text, integer, integer)', 'execute')
  union all
  select 15, 'Права authenticated на таблиці (інакше 42501 і цикл входу)', '21',
    (select count(*)::text from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'v') and has_table_privilege('authenticated', c.oid, 'select'))
      || coalesce(' — немає: ' || (select string_agg(c.relname, ', ' order by c.relname) from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'v') and not has_table_privilege('authenticated', c.oid, 'select')), ''),
    not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'v') and not has_table_privilege('authenticated', c.oid, 'select'))
  union all
  select 16, 'Права service_role на таблиці (сервер застосунку)', '21',
    (select count(*)::text from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'v') and has_table_privilege('service_role', c.oid, 'select, insert, update, delete')),
    not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' and not has_table_privilege('service_role', c.oid, 'select, insert, update, delete'))
  union all
  select 17, 'Обмеження: позиції й історію цін не можна писати напряму', 'заборонено',
    case when has_table_privilege('authenticated', 'public.invoice_items', 'insert') or has_table_privilege('authenticated', 'public.price_history', 'insert')
           or has_table_privilege('authenticated', 'public.audit_logs', 'insert') then 'ДОЗВОЛЕНО!' else 'заборонено' end,
    not (has_table_privilege('authenticated', 'public.invoice_items', 'insert') or has_table_privilege('authenticated', 'public.price_history', 'insert')
         or has_table_privilege('authenticated', 'public.audit_logs', 'insert'))
)
select n as "№", check_name as "Перевірка", expected as "Очікується", actual as "Фактично", case when ok then 'OK' else 'ПОМИЛКА' end as "Статус"
from checks
union all
select 99, 'ПІДСУМОК', '17 / 17',
  (select count(*) filter (where ok) || ' / ' || count(*) from checks),
  case when (select bool_and(ok) from checks) then 'OK — базу встановлено повністю' else 'ПОМИЛКА — див. рядки вище' end
order by 1;
