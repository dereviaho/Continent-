-- Existing cards remain unassigned; free-text department is retained as entered.
alter table public.hr_employee_cards
  add column restaurant_id uuid references public.restaurants(id) on delete set null,
  add column is_accounting boolean not null default false,
  add constraint hr_workplace_one_kind check (not is_accounting or restaurant_id is null);

-- Prevent selecting a restaurant outside the same organization, including via the Data API.
alter policy hr_owner_insert on public.hr_employee_cards with check (
  owner_id = (select auth.uid()) and organization_id = (select public.auth_org_id())
  and (select public.is_owner())
  and exists (select 1 from public.organizations o where o.id = organization_id and not o.is_demo)
  and (restaurant_id is null or exists (select 1 from public.restaurants r
    where r.id = hr_employee_cards.restaurant_id and r.organization_id = hr_employee_cards.organization_id))
);
alter policy hr_owner_update on public.hr_employee_cards with check (
  owner_id = (select auth.uid()) and organization_id = (select public.auth_org_id())
  and (select public.is_owner())
  and exists (select 1 from public.organizations o where o.id = organization_id and not o.is_demo)
  and (restaurant_id is null or exists (select 1 from public.restaurants r
    where r.id = hr_employee_cards.restaurant_id and r.organization_id = hr_employee_cards.organization_id))
);
notify pgrst, 'reload schema';
