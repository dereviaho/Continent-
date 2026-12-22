-- Explicit opt-in shared HR workspace, independent of ordinary application permissions.
create table public.hr_restaurant_workspaces (
  organization_id uuid primary key references public.organizations(id),
  owner_id uuid not null references public.users(id)
);
alter table public.hr_restaurant_workspaces enable row level security;
revoke all on public.hr_restaurant_workspaces from public, anon, authenticated;
grant select on public.hr_restaurant_workspaces to authenticated;
create policy hr_restaurant_workspace_read on public.hr_restaurant_workspaces for select to authenticated
using (organization_id = (select public.auth_org_id())
  and (select public.auth_role()) = 'restaurant_admin'
  and exists (select 1 from public.organizations o where o.id = organization_id and not o.is_demo));

-- Explicitly require a mapped workspace and assigned non-accounting restaurant.
do $migration$
declare
  rel text;
  predicate text;
begin
  predicate := 'organization_id = (select public.auth_org_id()) and (select public.auth_role()) = ''restaurant_admin''
    and restaurant_id is not null and not is_accounting and public.can_access_restaurant(restaurant_id)
    and exists (select 1 from public.hr_restaurant_workspaces w
      where w.organization_id = hr_employee_cards.organization_id and w.owner_id = hr_employee_cards.owner_id)';
  execute format('create policy hr_restaurant_read on public.hr_employee_cards for select to authenticated using (%s)', predicate);
  execute format('create policy hr_restaurant_insert on public.hr_employee_cards for insert to authenticated with check (%s)', predicate);
  execute format('create policy hr_restaurant_update on public.hr_employee_cards for update to authenticated using (%s) with check (%s)', predicate, predicate);
  foreach rel in array array['hr_document_drafts','hr_employee_photos','hr_document_attachments'] loop
    predicate := format('organization_id = (select public.auth_org_id()) and (select public.auth_role()) = ''restaurant_admin''
      and exists (select 1 from public.hr_employee_cards c
        join public.hr_restaurant_workspaces w on w.organization_id = c.organization_id and w.owner_id = c.owner_id
        where c.id = %I.card_id and c.owner_id = %I.owner_id and c.organization_id = %I.organization_id
          and c.restaurant_id is not null and not c.is_accounting and public.can_access_restaurant(c.restaurant_id))', rel, rel, rel);
    execute format('create policy hr_restaurant_read on public.%I for select to authenticated using (%s)', rel, predicate);
    execute format('create policy hr_restaurant_insert on public.%I for insert to authenticated with check (%s)', rel, predicate);
    if rel <> 'hr_document_attachments' then
      execute format('create policy hr_restaurant_update on public.%I for update to authenticated using (%s) with check (%s)', rel, predicate, predicate);
    end if;
  end loop;
end
$migration$;
-- No DELETE policies; existing owners and HR-only delegate remain unchanged.
notify pgrst, 'reload schema';
