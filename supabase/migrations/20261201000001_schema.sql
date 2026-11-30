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
