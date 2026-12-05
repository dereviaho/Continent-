-- CONTINENT CONTROL: повна схема бази. Виконайте один раз у Supabase → SQL Editor.

-- ===== supabase/migrations/20261201000001_schema.sql =====
-- CONTINENT CONTROL — основна схема бази даних
-- Усі фінансові значення зберігаються як NUMERIC (без float).

create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- Типи
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('owner', 'accountant', 'restaurant_admin');

create type public.invoice_status as enum (
  'uploaded',          -- Завантажена
  'recognizing',       -- Розпізнається
  'pending_review',    -- Очікує перевірки
  'confirmed',         -- Підтверджена
  'needs_fix',         -- Потребує виправлення
  'recognition_error'  -- Помилка розпізнавання
);

create type public.payment_status as enum ('unpaid', 'partial', 'paid');
create type public.price_direction as enum ('increase', 'decrease');
create type public.notification_type as enum (
  'price_increase', 'duplicate_invoice', 'recognition_error', 'amount_mismatch', 'system'
);

-- ---------------------------------------------------------------------------
-- Нормалізація назв (однакова логіка з src/lib/normalize.ts)
-- ---------------------------------------------------------------------------
create or replace function public.normalize_text(t text)
returns text
language sql
immutable
parallel safe
as $$
  select nullif(
    btrim(
      regexp_replace(
        regexp_replace(
          translate(
            lower(coalesce(t, '')),
            'ёʼ’''`"«»„“”',
            'е'
          ),
          '[^a-z0-9а-яіїєґ]+', ' ', 'g'
        ),
        '\s+', ' ', 'g'
      )
    ),
    ''
  )
$$;

-- ---------------------------------------------------------------------------
-- Організації (ізоляція даних для масштабування)
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  is_demo boolean not null default false,
  currency char(3) not null default 'UAH',
  created_at timestamptz not null default now()
);

create table public.restaurants (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 200),
  address text,
  is_archived boolean not null default false,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index restaurants_org_name_uq on public.restaurants (organization_id, lower(name));
create index restaurants_org_idx on public.restaurants (organization_id, is_archived);

-- Профілі користувачів (id = auth.users.id). Паролі зберігає лише Supabase Auth (bcrypt).
create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  position text,
  locale text not null default 'uk' check (locale in ('uk', 'ru', 'en')),
  is_active boolean not null default true,
  telegram_chat_id text,
  telegram_link_code text unique,
  notify_prefs jsonb not null default
    '{"price_increase": true, "duplicate_invoice": true, "recognition_error": true, "amount_mismatch": true, "telegram": true}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index users_email_uq on public.users (lower(email));
create index users_org_idx on public.users (organization_id);

create table public.user_roles (
  user_id uuid not null references public.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  primary key (user_id, organization_id)
);

create table public.restaurant_users (
  user_id uuid not null references public.users(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, restaurant_id)
);
create index restaurant_users_restaurant_idx on public.restaurant_users (restaurant_id);

-- ---------------------------------------------------------------------------
-- Довідники
-- ---------------------------------------------------------------------------
create table public.product_categories (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  code text,            -- системний код вбудованої категорії (перекладається в інтерфейсі)
  name text not null check (length(btrim(name)) between 1 and 100),
  sort_order int not null default 100,
  is_archived boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index product_categories_org_name_uq on public.product_categories (organization_id, lower(name));
create unique index product_categories_org_code_uq on public.product_categories (organization_id, code) where code is not null;

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 300),
  normalized_name text generated always as (public.normalize_text(name)) stored,
  edrpou text check (edrpou is null or edrpou ~ '^[0-9]{8,10}$'),
  contact_person text,
  phone text,
  email text,
  address text,
  iban text check (iban is null or iban ~ '^[A-Z]{2}[0-9A-Z]{13,32}$'),
  bank_name text,
  notes text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Ідентифікація за ЄДРПОУ — без дублікатів
create unique index suppliers_org_edrpou_uq on public.suppliers (organization_id, edrpou) where edrpou is not null;
create index suppliers_org_name_idx on public.suppliers (organization_id, normalized_name);
create index suppliers_name_trgm on public.suppliers using gin (normalized_name extensions.gin_trgm_ops);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category_id uuid references public.product_categories(id) on delete set null,
  name text not null check (length(btrim(name)) between 1 and 300),
  normalized_name text generated always as (public.normalize_text(name)) stored,
  base_unit text not null default 'кг' check (length(base_unit) between 1 and 20),
  package_size numeric(14,3) check (package_size is null or package_size > 0),
  package_unit text,
  attributes text,                -- сорт, виробник, ступінь обробки тощо
  current_price numeric(14,4),
  current_price_supplier_id uuid references public.suppliers(id) on delete set null,
  current_price_date date,
  is_archived boolean not null default false,
  merged_into uuid references public.products(id) on delete set null,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index products_org_name_unit_uq
  on public.products (organization_id, normalized_name, base_unit, coalesce(package_size, 0))
  where not is_archived;
create index products_org_category_idx on public.products (organization_id, category_id);
create index products_name_trgm on public.products using gin (normalized_name extensions.gin_trgm_ops);

create table public.product_aliases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete cascade,
  alias text not null,
  normalized_alias text generated always as (public.normalize_text(alias)) stored,
  confirmed_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index product_aliases_uq
  on public.product_aliases (organization_id, normalized_alias, coalesce(supplier_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index product_aliases_product_idx on public.product_aliases (product_id);

-- ---------------------------------------------------------------------------
-- Накладні
-- ---------------------------------------------------------------------------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete restrict,
  supplier_id uuid references public.suppliers(id) on delete set null,
  invoice_number text,
  invoice_date date,
  supplier_name_raw text,
  supplier_edrpou_raw text,
  subtotal numeric(14,2),
  vat_amount numeric(14,2),
  total_amount numeric(14,2) check (total_amount is null or total_amount >= 0),
  prices_include_vat boolean not null default true,
  vat_rate numeric(5,2),
  currency char(3) not null default 'UAH',
  status public.invoice_status not null default 'uploaded',
  payment_status public.payment_status not null default 'unpaid',
  paid_amount numeric(14,2) not null default 0,
  due_date date,
  recognition jsonb,
  recognition_confidence numeric(4,3),
  recognition_error text,
  ai_provider text,
  ai_model text,
  is_demo_recognition boolean not null default false,
  math_issues jsonb not null default '[]'::jsonb,
  duplicate_of uuid references public.invoices(id) on delete set null,
  is_duplicate_suspect boolean not null default false,
  accounting_comment text,
  review_comment text,
  uploaded_by uuid references public.users(id) on delete set null,
  confirmed_by uuid references public.users(id) on delete set null,
  confirmed_at timestamptz,
  idempotency_key text,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index invoices_idempotency_uq on public.invoices (organization_id, idempotency_key) where idempotency_key is not null;
create index invoices_org_date_idx on public.invoices (organization_id, invoice_date desc);
create index invoices_restaurant_idx on public.invoices (restaurant_id, invoice_date desc);
create index invoices_supplier_idx on public.invoices (supplier_id, invoice_date desc);
create index invoices_status_idx on public.invoices (organization_id, status);
create index invoices_payment_status_idx on public.invoices (organization_id, payment_status) where status = 'confirmed';
create index invoices_number_idx on public.invoices (organization_id, public.normalize_text(invoice_number));
-- Захист від повторного підтвердження однієї накладної
create unique index invoices_confirmed_unique
  on public.invoices (organization_id, supplier_id, public.normalize_text(invoice_number), invoice_date)
  where status = 'confirmed' and duplicate_of is null;

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  line_no int not null,
  name_raw text not null,
  product_id uuid references public.products(id) on delete set null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit text not null,
  unit_price numeric(14,4) not null check (unit_price >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  vat_rate numeric(5,2),
  package_size numeric(14,3),
  package_unit text,
  confidence jsonb,
  created_at timestamptz not null default now()
);
create index invoice_items_invoice_idx on public.invoice_items (invoice_id, line_no);
create index invoice_items_product_idx on public.invoice_items (product_id);

create table public.invoice_files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  storage_path text not null unique,
  original_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  sha256 text,
  page_no int not null default 1,
  is_verified boolean not null default false,
  uploaded_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index invoice_files_invoice_idx on public.invoice_files (invoice_id, page_no);
create index invoice_files_sha_idx on public.invoice_files (organization_id, sha256);

-- Історія редагування накладних
create table public.invoice_revisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  revision int not null,
  snapshot jsonb not null,
  changed_by uuid references public.users(id) on delete set null,
  reason text,
  created_at timestamptz not null default now(),
  unique (invoice_id, revision)
);

-- ---------------------------------------------------------------------------
-- Ціни
-- ---------------------------------------------------------------------------
create table public.price_history (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  invoice_item_id uuid not null references public.invoice_items(id) on delete cascade,
  invoice_date date not null,
  unit text not null,
  package_size numeric(14,3),
  prices_include_vat boolean not null,
  unit_price numeric(14,4) not null,
  quantity numeric(14,3) not null,
  created_at timestamptz not null default now()
);
create index price_history_cmp_idx
  on public.price_history (product_id, supplier_id, unit, prices_include_vat, invoice_date desc, created_at desc);
create index price_history_org_date_idx on public.price_history (organization_id, invoice_date desc);
create index price_history_invoice_idx on public.price_history (invoice_id);

create table public.price_alerts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  supplier_id uuid references public.suppliers(id) on delete set null,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  invoice_item_id uuid not null unique references public.invoice_items(id) on delete cascade,
  previous_invoice_id uuid references public.invoices(id) on delete set null,
  previous_date date,
  invoice_date date not null,
  unit text not null,
  previous_price numeric(14,4) not null,
  new_price numeric(14,4) not null,
  diff numeric(14,4) not null,
  diff_pct numeric(9,2) not null,
  direction public.price_direction not null,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index price_alerts_org_idx on public.price_alerts (organization_id, invoice_date desc);
create index price_alerts_invoice_idx on public.price_alerts (invoice_id);

-- ---------------------------------------------------------------------------
-- Оплати
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  paid_at date not null default current_date,
  method text check (method is null or method in ('bank', 'cash', 'card', 'other')),
  comment text,
  idempotency_key text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index payments_invoice_idx on public.payments (invoice_id);
create index payments_org_date_idx on public.payments (organization_id, paid_at desc);
create unique index payments_idempotency_uq on public.payments (organization_id, idempotency_key) where idempotency_key is not null;

-- ---------------------------------------------------------------------------
-- Сповіщення, журнал, налаштування
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  type public.notification_type not null,
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb,
  event_key text not null,
  read_at timestamptz,
  telegram_status text not null default 'pending' check (telegram_status in ('pending', 'sent', 'failed', 'skipped')),
  telegram_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, event_key) -- не дублювати сповіщення про одну подію
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create table public.audit_logs (
  id bigint generated always as identity primary key,
  organization_id uuid references public.organizations(id) on delete cascade,
  user_id uuid,
  action text not null,
  entity text not null,
  entity_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_org_idx on public.audit_logs (organization_id, created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity, entity_id);

create table public.settings (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  key text not null check (key ~ '^[a-z_]{2,64}$'),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.users(id) on delete set null,
  primary key (organization_id, key)
);

-- Rate limiting, що працює між serverless-інстансами
create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count int not null
);

-- ===== supabase/migrations/20261201000002_functions.sql =====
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

-- ===== supabase/migrations/20261201000003_rls.sql =====
-- CONTINENT CONTROL — Row Level Security
-- Принцип: усі таблиці закриті за замовчуванням; доступ відкривається політиками.
-- Права перевіряються в БД, а не лише в інтерфейсі.

alter table public.organizations enable row level security;
alter table public.restaurants enable row level security;
alter table public.users enable row level security;
alter table public.user_roles enable row level security;
alter table public.restaurant_users enable row level security;
alter table public.product_categories enable row level security;
alter table public.suppliers enable row level security;
alter table public.products enable row level security;
alter table public.product_aliases enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.invoice_files enable row level security;
alter table public.invoice_revisions enable row level security;
alter table public.price_history enable row level security;
alter table public.price_alerts enable row level security;
alter table public.payments enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.settings enable row level security;
alter table public.rate_limits enable row level security; -- без політик: лише service_role

-- Анонімні користувачі не мають доступу ні до чого
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.normalize_text(text) to authenticated, service_role;
grant execute on function public.auth_org_id(), public.auth_role(), public.is_org_wide(), public.is_owner(),
  public.can_access_restaurant(uuid), public.can_access_invoice(uuid) to authenticated, service_role;
grant execute on function public.confirm_invoice(uuid, jsonb, int) to authenticated;
grant execute on function public.merge_products(uuid, uuid) to authenticated;
grant execute on function public.product_merge_candidates(real, int) to authenticated;
grant execute on function public.update_my_profile(text, text, jsonb) to authenticated;
grant execute on function public.log_action(text, text, text, jsonb) to authenticated;
grant execute on function public.check_rate_limit(text, int, int) to service_role;
grant execute on function public.refresh_product_price(uuid), public.recalc_invoice_payment(uuid) to service_role;
revoke execute on function public.check_rate_limit(text, int, int) from authenticated;
revoke execute on function public.refresh_product_price(uuid) from authenticated;
revoke execute on function public.recalc_invoice_payment(uuid) from authenticated;

-- organizations
create policy org_select on public.organizations for select to authenticated
  using (id = public.auth_org_id());
create policy org_update on public.organizations for update to authenticated
  using (id = public.auth_org_id() and public.is_owner())
  with check (id = public.auth_org_id() and public.is_owner());

-- restaurants
create policy restaurants_select on public.restaurants for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_restaurant(id));
create policy restaurants_insert on public.restaurants for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.is_owner());
create policy restaurants_update on public.restaurants for update to authenticated
  using (organization_id = public.auth_org_id() and public.is_owner())
  with check (organization_id = public.auth_org_id() and public.is_owner());

-- users (профілі): власний профіль або вся організація для керівника/бухгалтера
create policy users_select on public.users for select to authenticated
  using (id = auth.uid() or (organization_id = public.auth_org_id() and public.is_org_wide()));
-- зміни користувачів — лише через серверні API (service_role) або update_my_profile()

create policy user_roles_select on public.user_roles for select to authenticated
  using (user_id = auth.uid() or (organization_id = public.auth_org_id() and public.is_org_wide()));

create policy restaurant_users_select on public.restaurant_users for select to authenticated
  using (user_id = auth.uid() or (public.is_org_wide() and exists (
    select 1 from public.restaurants r where r.id = restaurant_id and r.organization_id = public.auth_org_id())));

-- категорії
create policy categories_select on public.product_categories for select to authenticated
  using (organization_id = public.auth_org_id());
create policy categories_write on public.product_categories for all to authenticated
  using (organization_id = public.auth_org_id() and public.is_org_wide())
  with check (organization_id = public.auth_org_id() and public.is_org_wide());

-- постачальники: читання — усі співробітники організації; зміни — керівник/бухгалтер
create policy suppliers_select on public.suppliers for select to authenticated
  using (organization_id = public.auth_org_id());
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.is_org_wide());
create policy suppliers_update on public.suppliers for update to authenticated
  using (organization_id = public.auth_org_id() and public.is_org_wide())
  with check (organization_id = public.auth_org_id() and public.is_org_wide());

-- товари
create policy products_select on public.products for select to authenticated
  using (organization_id = public.auth_org_id());
create policy products_insert on public.products for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.is_org_wide());
create policy products_update on public.products for update to authenticated
  using (organization_id = public.auth_org_id() and public.is_org_wide())
  with check (organization_id = public.auth_org_id() and public.is_org_wide());

create policy aliases_select on public.product_aliases for select to authenticated
  using (organization_id = public.auth_org_id());
create policy aliases_delete on public.product_aliases for delete to authenticated
  using (organization_id = public.auth_org_id() and public.is_org_wide());

-- накладні: ізоляція ресторанів
create policy invoices_select on public.invoices for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_restaurant(restaurant_id));
create policy invoices_insert on public.invoices for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.can_access_restaurant(restaurant_id)
              and uploaded_by = auth.uid() and status = 'uploaded');
create policy invoices_update on public.invoices for update to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_restaurant(restaurant_id)
         and (public.is_org_wide() or status <> 'confirmed'))
  with check (organization_id = public.auth_org_id() and public.can_access_restaurant(restaurant_id));
create policy invoices_delete on public.invoices for delete to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_restaurant(restaurant_id)
         and status <> 'confirmed'
         and (public.is_org_wide() or uploaded_by = auth.uid()));

create policy invoice_items_select on public.invoice_items for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_invoice(invoice_id));
-- запис позицій — лише через confirm_invoice()

create policy invoice_files_select on public.invoice_files for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_invoice(invoice_id));

create policy invoice_revisions_select on public.invoice_revisions for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_invoice(invoice_id));

-- ціни
create policy price_history_select on public.price_history for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_restaurant(restaurant_id));
create policy price_alerts_select on public.price_alerts for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_restaurant(restaurant_id));

-- оплати: лише керівник і бухгалтер
create policy payments_select on public.payments for select to authenticated
  using (organization_id = public.auth_org_id() and public.is_org_wide());
create policy payments_insert on public.payments for insert to authenticated
  with check (organization_id = public.auth_org_id() and public.is_org_wide() and created_by = auth.uid());
create policy payments_update on public.payments for update to authenticated
  using (organization_id = public.auth_org_id() and public.is_org_wide())
  with check (organization_id = public.auth_org_id() and public.is_org_wide());
create policy payments_delete on public.payments for delete to authenticated
  using (organization_id = public.auth_org_id() and public.is_org_wide());

-- сповіщення: лише власні
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- журнал дій: лише керівник
create policy audit_select on public.audit_logs for select to authenticated
  using (organization_id = public.auth_org_id() and public.is_owner());

-- налаштування
create policy settings_select on public.settings for select to authenticated
  using (organization_id = public.auth_org_id());
create policy settings_write on public.settings for all to authenticated
  using (organization_id = public.auth_org_id() and public.is_owner())
  with check (organization_id = public.auth_org_id() and public.is_owner());

-- Колонки, які користувач може змінювати напряму в накладній (решта — через RPC)
revoke update on public.invoices from authenticated;
grant update (accounting_comment, review_comment, due_date, status, restaurant_id) on public.invoices to authenticated;
revoke insert, update, delete on public.invoice_items, public.price_history, public.price_alerts,
  public.invoice_revisions, public.audit_logs, public.users, public.user_roles, public.restaurant_users
  from authenticated;
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ===== supabase/migrations/20261201000004_storage.sql =====
-- CONTINENT CONTROL — захищене сховище оригіналів накладних
-- Бакет приватний: доступ лише через короткоживучі підписані посилання.
-- Шлях файлу: {organization_id}/{restaurant_id}/{invoice_id}/{file}

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'invoices', 'invoices', false, 26214400,
  array[
    'image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel'
  ]
)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy invoices_storage_select on storage.objects for select to authenticated
  using (
    bucket_id = 'invoices'
    and (storage.foldername(name))[1] = public.auth_org_id()::text
    and public.can_access_restaurant(((storage.foldername(name))[2])::uuid)
  );

create policy invoices_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'invoices'
    and (storage.foldername(name))[1] = public.auth_org_id()::text
    and public.can_access_restaurant(((storage.foldername(name))[2])::uuid)
  );
-- оновлення/видалення файлів — лише сервером (service_role) після перевірок

-- ===== supabase/migrations/20261202000005_grants.sql =====
-- CONTINENT CONTROL — явні права ролей Data API на таблиці.
-- Потрібно для проєктів Supabase, де нові таблиці не відкриваються автоматично для authenticated/service_role
-- (інакше будь-який запит отримує 42501 permission denied, навіть за правильних політик RLS).
-- Ідемпотентно: можна виконувати повторно. Дані та політики RLS не змінюються.

grant usage on schema public to authenticated, service_role;

-- Базові права (як у стандартному проєкті Supabase). Доступ до рядків обмежують політики RLS.
grant all on all tables in schema public to authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- Обмеження застосунку (ті самі, що в 20261201000003_rls.sql)
revoke all on all tables in schema public from anon;
revoke update on public.invoices from authenticated;
grant update (accounting_comment, review_comment, due_date, status, restaurant_id) on public.invoices to authenticated;
revoke insert, update, delete on public.invoice_items, public.price_history, public.price_alerts,
  public.invoice_revisions, public.audit_logs, public.users, public.user_roles, public.restaurant_users
  from authenticated;
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- ===== supabase/migrations/20261202000006_audit_cascade_fix.sql =====
-- CONTINENT CONTROL — виправлення: каскадне видалення організації падало на тригері журналу
-- (запис audit_logs посилався на організацію, яку саме видаляють). Дані не змінюються.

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
  -- організацію видаляють (каскадне видалення) — журналювати нікуди, пропускаємо
  if v_org is not null and not exists (select 1 from public.organizations where id = v_org) then
    return coalesce(new, old);
  end if;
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

-- ===== supabase/migrations/20261203000007_profit_product_codes.sql =====
-- Preserve identifiers as text, including leading zeroes.
alter table public.products
  add column profit_code text,
  add constraint products_profit_code_format check (
    profit_code is null or (profit_code = btrim(profit_code) and char_length(profit_code) between 1 and 100)
  );
create unique index products_org_profit_code_uq
  on public.products (organization_id, profit_code)
  where profit_code is not null;

-- A merge may not leave a coded product pointing at another product.
create function public.protect_profit_code_on_merge()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.merged_into is not null and new.profit_code is not null then
    raise exception 'merge_profit_code_source' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger products_protect_profit_code_on_merge
  before insert or update of merged_into, profit_code on public.products
  for each row execute function public.protect_profit_code_on_merge();

-- ===== supabase/migrations/20261204110224_create_profit_catalogue.sql =====
create table public.profit_catalogue (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 code text not null check (code=btrim(code) and char_length(code) between 1 and 100),
 name text not null check (name=btrim(name) and char_length(name) between 1 and 300),
 primary key (organization_id,code)
);
alter table public.profit_catalogue enable row level security;
revoke all on public.profit_catalogue from public, anon, authenticated;
grant select on public.profit_catalogue to authenticated;
create policy profit_catalogue_read on public.profit_catalogue for select to authenticated
 using (organization_id = (select public.auth_org_id()));

-- ===== supabase/migrations/20261205080019_confirm_invoice_profit_code.sql =====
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

-- Optional document-level snapshots. Do not alter supplier defaults or initiate payments.
create or replace function public.is_valid_ua_iban(p_value text)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select case when p_value ~ '^UA[0-9]{27}$' then
    substring(p_value from 3 for 2)::integer between 2 and 98
    and mod((substring(p_value from 5) || '3010' || substring(p_value from 3 for 2))::numeric, 97) = 1
    else false end
$$;

alter table public.invoices
  add column recipient_name text,
  add column recipient_edrpou text,
  add column supplier_iban text,
  add column supplier_legal_type text,
  add column recipient_legal_type text,
  add constraint invoices_supplier_legal_type_valid check (supplier_legal_type is null or supplier_legal_type in ('fop', 'tov')),
  add constraint invoices_recipient_legal_type_valid check (recipient_legal_type is null or recipient_legal_type in ('fop', 'tov')),
  add constraint invoices_recipient_name_valid check (recipient_name is null or char_length(btrim(recipient_name)) between 1 and 300),
  add constraint invoices_recipient_edrpou_valid check (recipient_edrpou is null or recipient_edrpou ~ '^([0-9]{8}|[0-9]{10})$'),
  add constraint invoices_supplier_iban_valid check (supplier_iban is null or public.is_valid_ua_iban(supplier_iban));

-- Modify the previously verified function body without replacing its permissions or other logic.
do $migration$
declare
  v_oid regprocedure := 'public.confirm_invoice(uuid,jsonb,integer)'::regprocedure;
  v_definition text;
begin
  if (select md5(prosrc) from pg_proc where oid = v_oid) <> '123ba3ed2842a7d8f3b7e5bf243fd77e' then
    raise exception 'Unexpected confirm_invoice source; review the procedure before applying';
  end if;
  v_definition := pg_get_functiondef(v_oid);
  v_definition := replace(v_definition, '  v_number text :=',
$replace$  v_recipient_name text := nullif(btrim(p_data ->> 'recipient_name'), '');
  v_recipient_edrpou text := nullif(btrim(p_data ->> 'recipient_edrpou'), '');
  v_supplier_iban text := nullif(upper(regexp_replace(translate(p_data ->> 'supplier_iban', U&'\00A0\202F', '  '), '[[:space:]]', '', 'g')), '');
  v_number text :=$replace$);
  v_definition := replace(v_definition, '  -- валідація',
$replace$  -- валідація
  if v_recipient_name is not null and char_length(v_recipient_name) > 300 then
    raise exception 'recipient_name_invalid' using errcode = '22023';
  end if;
  if v_recipient_edrpou is not null and v_recipient_edrpou !~ '^([0-9]{8}|[0-9]{10})$' then
    raise exception 'recipient_edrpou_invalid' using errcode = '22023';
  end if;
  if v_supplier_iban is not null and not public.is_valid_ua_iban(v_supplier_iban) then
    raise exception 'supplier_iban_invalid' using errcode = '22023';
  end if;$replace$);
  v_definition := replace(v_definition, '    supplier_id = v_supplier_id,',
$replace$    supplier_id = v_supplier_id,
    recipient_name = case when p_data ? 'recipient_name' then v_recipient_name else recipient_name end,
    recipient_edrpou = case when p_data ? 'recipient_edrpou' then v_recipient_edrpou else recipient_edrpou end,
    supplier_iban = case when p_data ? 'supplier_iban' then v_supplier_iban else supplier_iban end,
    supplier_legal_type = case when p_data ? 'supplier_legal_type' then p_data ->> 'supplier_legal_type' else supplier_legal_type end,
    recipient_legal_type = case when p_data ? 'recipient_legal_type' then p_data ->> 'recipient_legal_type' else recipient_legal_type end,$replace$);
  if position('v_supplier_iban text' in v_definition) = 0
    or position('recipient_name_invalid' in v_definition) = 0
    or position('supplier_iban = case' in v_definition) = 0 then
    raise exception 'Could not add invoice legal details to confirm_invoice';
  end if;
  execute v_definition;
end $migration$;
