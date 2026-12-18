-- Explicitly share one owner's HR workspace with a second active owner in the
-- same organization. Ordinary HR delegates and other owners are unchanged.
create table public.hr_coowner_access (
  grantee_id uuid primary key references public.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  owner_id uuid not null references public.users(id),
  check (grantee_id <> owner_id)
);
alter table public.hr_coowner_access enable row level security;
revoke all on public.hr_coowner_access from public, anon, authenticated;
grant select on public.hr_coowner_access to authenticated;
create policy hr_coowner_self on public.hr_coowner_access for select to authenticated
using (grantee_id = (select auth.uid())
  and organization_id = (select public.auth_org_id())
  and (select public.is_owner())
  and exists (select 1 from public.users u where u.id = owner_id and u.organization_id = hr_coowner_access.organization_id)
  and exists (select 1 from public.organizations o where o.id = organization_id and not o.is_demo));

do $migration$
declare
  relation text;
  rule text;
  write_rule text;
begin
  foreach relation in array array['hr_employee_cards','hr_document_drafts','hr_employee_photos','hr_document_attachments'] loop
    rule := format('exists (select 1 from public.hr_coowner_access a where a.grantee_id = (select auth.uid()) and a.organization_id = %I.organization_id and a.owner_id = %I.owner_id)', relation, relation);
    write_rule := rule;
    if relation = 'hr_employee_cards' then
      write_rule := write_rule || ' and (restaurant_id is null or exists (select 1 from public.restaurants r where r.id = restaurant_id and r.organization_id = hr_employee_cards.organization_id))';
    end if;
    execute format('create policy hr_coowner_read on public.%I for select to authenticated using (%s)', relation, rule);
    execute format('create policy hr_coowner_insert on public.%I for insert to authenticated with check (%s)', relation, write_rule);
    if relation <> 'hr_document_attachments' then
      execute format('create policy hr_coowner_update on public.%I for update to authenticated using (%s) with check (%s)', relation, rule, write_rule);
    end if;
    if relation in ('hr_employee_cards','hr_employee_photos') then
      execute format('create policy hr_coowner_delete on public.%I for delete to authenticated using (%s)', relation, rule);
    end if;
  end loop;
end
$migration$;

notify pgrst, 'reload schema';
