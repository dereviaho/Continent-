-- Dedicated identities with no public.users profile and no restaurant role.
create table public.hr_document_access (
  grantee_id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  owner_id uuid not null references public.users(id),
  display_name text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.hr_activation_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  grantee_id uuid not null unique references public.hr_document_access(grantee_id) on delete cascade,
  expires_at timestamptz not null
);
alter table public.hr_document_access enable row level security;
alter table public.hr_activation_tokens enable row level security;
revoke all on public.hr_document_access, public.hr_activation_tokens from public, anon, authenticated;
grant select on public.hr_document_access to authenticated, service_role;
grant select, delete on public.hr_activation_tokens to service_role;
create policy hr_grantee_self on public.hr_document_access for select to authenticated
using (grantee_id = (select auth.uid()) and enabled);

create schema if not exists hr_internal;
revoke all on schema hr_internal from public;
grant usage on schema hr_internal to authenticated;
create function hr_internal.allowed_workplace(p_org uuid, p_restaurant uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.hr_document_access a
      join public.restaurants r on r.organization_id = a.organization_id
    where a.grantee_id = (select auth.uid()) and a.enabled and a.organization_id = p_org and r.id = p_restaurant
  )
$$;
revoke all on function hr_internal.allowed_workplace(uuid,uuid) from public, anon;
grant execute on function hr_internal.allowed_workplace(uuid,uuid) to authenticated;

do $migration$
declare
  relation text;
  rule text;
  write_rule text;
begin
  foreach relation in array array['hr_employee_cards','hr_document_drafts','hr_employee_photos'] loop
    rule := format('(exists (select 1 from public.hr_document_access g where g.grantee_id = (select auth.uid()) and g.enabled and g.organization_id = %I.organization_id and g.owner_id = %I.owner_id))', relation, relation);
    write_rule := rule;
    if relation = 'hr_employee_cards' then
      write_rule := rule || ' and (restaurant_id is null or hr_internal.allowed_workplace(organization_id,restaurant_id))';
    end if;
    execute format('create policy hr_grantee_read on public.%I for select to authenticated using (%s)', relation, rule);
    execute format('create policy hr_grantee_insert on public.%I for insert to authenticated with check (%s)', relation, write_rule);
    execute format('create policy hr_grantee_update on public.%I for update to authenticated using (%s) with check (%s)', relation, rule, write_rule);
  end loop;
end
$migration$;
-- No delete policies for the delegate; no grants on ordinary application tables.
notify pgrst, 'reload schema';
