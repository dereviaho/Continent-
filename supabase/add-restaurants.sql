-- CONTINENT CONTROL — добавити 5 ресторанів мережі (і стандартні категорії/налаштування, якщо їх немає).
-- Безпечно: нічого не видаляє і не змінює; існуючі записи пропускаються. Можна запускати повторно.
-- Supabase → SQL Editor → вставте → Run.

do $$
declare
  v_org uuid;
  v_count int;
begin
  select count(*) into v_count from public.organizations where not is_demo;
  if v_count <> 1 then
    raise exception 'Очікувалась одна робоча організація, знайдено: %. Нічого не змінено.', v_count;
  end if;
  select id into v_org from public.organizations where not is_demo;

  -- 5 ресторанів (без дублікатів: назва порівнюється без урахування регістру)
  insert into public.restaurants (organization_id, name, sort_order)
  select v_org, r.name, r.ord
    from (values ('La Liguria', 0), ('Happy Grill Bar', 1), ('Kinkao', 2), ('Kaliba House', 3), ('Їдальня №1', 4)) as r(name, ord)
   where not exists (select 1 from public.restaurants x where x.organization_id = v_org and lower(x.name) = lower(r.name));

  -- Стандартні категорії товарів (якщо організацію створювали вручну без них)
  insert into public.product_categories (organization_id, code, name, sort_order)
  select v_org, c.code, c.name, c.ord
    from (values ('meat', 'Мʼясо', 10), ('fish', 'Риба та морепродукти', 20), ('vegetables', 'Овочі', 30), ('fruits', 'Фрукти', 40),
                 ('dairy', 'Молочна продукція', 50), ('grocery', 'Бакалія', 60), ('drinks', 'Напої', 70), ('alcohol', 'Алкоголь', 80),
                 ('frozen', 'Заморожена продукція', 90), ('household', 'Господарські товари', 100), ('packaging', 'Упаковка', 110),
                 ('other', 'Інше', 120)) as c(code, name, ord)
   where not exists (select 1 from public.product_categories x where x.organization_id = v_org
                       and (x.code = c.code or lower(x.name) = lower(c.name)));

  -- Налаштування за замовчуванням
  insert into public.settings (organization_id, key, value) values
    (v_org, 'price_alert_min_pct', '0'::jsonb), (v_org, 'math_tolerance', '0.05'::jsonb), (v_org, 'default_vat_rate', '20'::jsonb)
  on conflict (organization_id, key) do nothing;
end $$;

-- Результат
select r.sort_order + 1 as "№", r.name as "Ресторан", case when r.is_archived then 'в архіві' else 'активний' end as "Статус"
  from public.restaurants r join public.organizations o on o.id = r.organization_id
 where not o.is_demo
 order by r.sort_order, r.name;
