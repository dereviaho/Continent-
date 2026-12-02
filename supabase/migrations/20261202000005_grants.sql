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
