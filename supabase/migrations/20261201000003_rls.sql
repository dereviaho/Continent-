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
